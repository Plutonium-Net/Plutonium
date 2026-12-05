import { HEADER_BYTES, decodeFrame } from './frames.js';

// The room owns the slot, the two sockets and the pump. It knows nothing about
// passwords, and the queue knows nothing about sockets.

const WS_OPEN = 1;
// A socket that dies can reattach with the same session token inside this
// window, which is what makes resume possible after a blip. Past it, the
// session is over: nothing is stored, so there is nothing to come back to.
const GRACE_MS = 15_000;
const CONTROL_TYPES = new Set(['confirm', 'deny', 'ack', 'done', 'cancel', 'resume']);

export class Room {
  #queueBroadcastAt = 0;
  #queueTimer = null;

  constructor({ store, queue, log = () => {} }) {
    this.store = store;
    this.queue = queue;
    this.log = log;
    store.onDestroy((session, reason) => this.#onDestroyed(session, reason));
  }

  // ---- socket lifecycle -------------------------------------------------

  attach(session, role, ws) {
    if (session.goneTimer) {
      clearTimeout(session.goneTimer);
      session.goneTimer = null;
      session.goneRole = null;
    }
    const existing = session.sockets[role];
    if (existing && existing !== ws) {
      try {
        existing.close(4001, 'replaced');
      } catch {
        // The old socket is allowed to be already gone.
      }
    }
    session.sockets[role] = ws;
    ws.dropSession = session.id;
    ws.dropRole = role;
    this.store.touch(session.id);

    this.#send(ws, { type: 'hello', role, id: session.id, state: session.state });

    if (role === 'download') {
      // Only a caller who proved the password ever gets here, so the metadata is
      // no longer a secret at this point.
      this.#send(ws, { type: 'meta', meta: session.meta });
    }

    if (session.state === 'waiting') {
      this.#send(ws, { type: 'waiting' });
    } else if (session.state === 'claimed') {
      this.#send(ws, { type: 'awaiting-host' });
      if (role === 'upload') this.#send(ws, { type: 'claim' });
    } else if (session.state === 'joined') {
      this.#send(ws, { type: 'joined', meta: session.meta });
    } else if (session.state === 'confirmed') {
      this.sendQueueState(session, { force: true });
    } else if (session.state === 'active') {
      this.#send(ws, { type: 'ready', resumeFrom: Math.max(0, session.acked + 1) });
    }
  }

  // Called from the HTTP layer once a claim succeeds, so an uploader already
  // sitting on a socket learns about it without polling.
  notifyClaim(session) {
    this.store.touch(session.id);
    this.#send(session.sockets.upload, { type: 'claim' });
  }

  detach(session, role, ws) {
    // A replacement socket may already be in place; the loser's close event is
    // not news.
    if (session.sockets[role] !== ws) return;
    session.sockets[role] = null;

    if (session.state === 'done' || session.state === 'dead') return;

    if (session.goneTimer) clearTimeout(session.goneTimer);
    session.goneRole = role;
    session.goneTimer = setTimeout(() => {
      session.goneTimer = null;
      if (session.sockets[role]) return;
      this.#onGone(session, role);
    }, GRACE_MS);
    session.goneTimer.unref?.();
  }

  #onGone(session, role) {
    if (session.state === 'done' || session.state === 'dead') return;

    if (role === 'upload') {
      // The uploader's tab is the session's existence.
      this.store.destroy(session.id, 'uploader-left');
      return;
    }

    if (session.state === 'active') {
      this.#abort(session, 'receiver-left');
      return;
    }

    this.queue.remove(session.id);
    if (session.state === 'claimed' || session.state === 'joined' || session.state === 'confirmed') {
      session.state = 'waiting';
      session.downloadToken = null;
      session.attempts = 0;
      this.#send(session.sockets.upload, { type: 'waiting' });
      this.broadcastQueue({ force: true });
    }
  }

  // ---- inbound ---------------------------------------------------------

  receive(session, role, ws, data, isBinary) {
    if (session.state === 'dead' || session.state === 'done') return;

    if (isBinary) {
      this.#onChunk(session, role, data);
      return;
    }

    const text = String(data);
    if (text.length > 4096) return this.#abort(session, 'bad-message');

    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return this.#abort(session, 'bad-message');
    }
    if (!msg || typeof msg.type !== 'string' || !CONTROL_TYPES.has(msg.type)) {
      return this.#abort(session, 'bad-message');
    }

    this.store.touch(session.id);
    switch (msg.type) {
      case 'confirm':
        return this.#onConfirm(session, role);
      case 'deny':
        return this.#onDeny(session, role);
      case 'ack':
        return this.#onAck(session, role, msg);
      case 'done':
        return this.#onDone(session, role, msg);
      case 'resume':
        return this.#onResume(session, role, msg);
      case 'cancel':
        return this.#abort(session, 'cancelled');
      default:
        return undefined;
    }
  }

  #onConfirm(session, role) {
    if (role === 'upload') {
      if (session.state !== 'claimed') return;
      session.state = 'joined';
      this.#send(session.sockets.upload, { type: 'awaiting-receiver' });
      this.#send(session.sockets.download, { type: 'joined', meta: session.meta });
      return;
    }

    if (session.state !== 'joined') return;
    session.state = 'confirmed';
    session.acked = -1;
    session.received = 0;
    this.queue.enqueue({ id: session.id, size: session.meta.size });
    this.broadcastQueue({ force: true });
    this.pump();
  }

  #onDeny(session, role) {
    if (role === 'upload') {
      if (session.state !== 'claimed') return;
      session.state = 'waiting';
      session.downloadToken = null;
      session.attempts = 0;
      const downloader = session.sockets.download;
      session.sockets.download = null;
      this.#send(downloader, { type: 'declined' });
      try {
        downloader?.close(4002, 'declined');
      } catch {
        // ignore
      }
      this.#send(session.sockets.upload, { type: 'waiting' });
      return;
    }

    if (session.state !== 'joined') return;
    session.state = 'claimed';
    this.#send(session.sockets.upload, { type: 'receiver-cancelled' });
  }

  #onAck(session, role, msg) {
    if (role !== 'download' || session.state !== 'active') return;
    const seq = Number(msg.seq);
    if (!Number.isInteger(seq) || seq < 0) return;

    const previous = session.acked;
    if (seq <= previous) return;

    const now = this.store.now();
    const bytesDelta = (seq - previous) * 256 * 1024;
    if (session.lastProgressAt) this.queue.recordProgress(bytesDelta, now - session.lastProgressAt);
    session.lastProgressAt = now;
    session.acked = seq;
    session.received = Math.min(session.meta.size, (seq + 1) * 256 * 1024);

    this.#send(session.sockets.upload, { type: 'ack', seq, received: session.received });
    this.broadcastQueue();
  }

  #onResume(session, role, msg) {
    if (role !== 'download') return;
    const from = Number(msg.from);
    if (!Number.isInteger(from) || from < 0) return;
    session.acked = from - 1;
    session.received = Math.min(session.meta.size, from * 256 * 1024);
    this.#send(session.sockets.upload, { type: 'resume', from });
  }

  #onDone(session, role, msg) {
    if (role !== 'upload' || session.state !== 'active') return;
    const bytes = Number(msg.bytes);
    if (!Number.isInteger(bytes) || bytes !== session.meta.size) {
      return this.#abort(session, 'incomplete');
    }
    session.state = 'done';
    this.#send(session.sockets.download, { type: 'done', bytes });
    this.#send(session.sockets.upload, { type: 'done', bytes });
    this.#release(session);
    this.store.destroy(session.id, 'done');
  }

  // ---- the pump --------------------------------------------------------

  #onChunk(session, role, data) {
    if (role !== 'upload') return this.#abort(session, 'bad-frame');
    if (session.state !== 'active') return this.#abort(session, 'not-active');

    const dst = session.sockets.download;
    if (!dst || dst.readyState !== WS_OPEN) return this.#abort(session, 'receiver-left');

    let frame;
    try {
      frame = decodeFrame(data);
    } catch {
      return this.#abort(session, 'bad-frame');
    }
    if (frame.seq < 0) return this.#abort(session, 'bad-frame');

    this.forward(session, new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength));
    session.touchedAt = this.store.now();
    return undefined;
  }

  // Exactly one chunk in flight. The destination's send callback is the only
  // signal that means anything: when it stalls, the sender's socket stalls, TCP
  // pushes back, and the client stops calling slice(). No server-side queue.
  forward(session, frame) {
    const dst = session.sockets.download;
    if (!dst || dst.readyState !== WS_OPEN) return this.#abort(session, 'receiver-left');

    if (session.forwarding) {
      // At most one waiting frame: anything more would be a queue, and a queue
      // is exactly what this design refuses to keep.
      session.queuedFrame = frame;
      return;
    }

    const src = session.sockets.upload;
    const pause = () => {
      try {
        src?._socket?.pause?.();
      } catch {
        // pausing is best effort; the one-slot buffer is the real guarantee
      }
    };
    const resume = () => {
      try {
        src?._socket?.resume?.();
      } catch {
        // ignore
      }
    };

    pause();
    session.forwarding = true;
    dst.send(frame, { binary: true }, (error) => {
      session.forwarding = false;
      resume();
      if (error) {
        this.#abort(session, 'send-failed');
        return;
      }
      const next = session.queuedFrame;
      session.queuedFrame = null;
      if (next) this.forward(session, next);
    });
  }

  pump() {
    if (this.queue.active) return;
    const head = this.queue.peek();
    if (!head) return;

    const session = this.store.get(head.id);
    if (!session) {
      this.queue.remove(head.id);
      return this.pump();
    }

    try {
      this.queue.begin(head.id);
    } catch (error) {
      this.log('queue-begin-failed', error?.message);
      return;
    }

    session.state = 'active';
    session.acked = -1;
    session.received = 0;
    session.startedAt = this.store.now();
    session.lastProgressAt = session.startedAt;
    session.forwarding = false;
    session.queuedFrame = null;

    this.#send(session.sockets.upload, { type: 'ready', resumeFrom: 0 });
    this.#send(session.sockets.download, { type: 'ready', resumeFrom: 0 });
    this.broadcastQueue({ force: true });
  }

  #release(session) {
    const next = this.queue.finish(session.id);
    this.broadcastQueue({ force: true });
    if (next && next.id !== session.id) this.pump();
  }

  #abort(session, reason) {
    this.store.destroy(session.id, reason);
  }

  // ---- outbound --------------------------------------------------------

  sendQueueState(session, { force = false } = {}) {
    const position = this.queue.positionOf(session.id);
    if (position === null) return;
    const active = this.queue.active ? this.store.get(this.queue.active.id) : null;
    const remaining = active ? Math.max(0, active.meta.size - active.received) : 0;
    const estimate = this.queue.estimate(session.id, remaining);
    const message = { type: 'queued', position, ...estimate };
    this.#send(session.sockets.upload, message);
    this.#send(session.sockets.download, message);
  }

  broadcastQueue({ force = false } = {}) {
    const now = this.store.now();
    const since = now - this.#queueBroadcastAt;
    if (!force && since < 900) {
      if (!this.#queueTimer) {
        this.#queueTimer = setTimeout(() => {
          this.#queueTimer = null;
          this.broadcastQueue({ force: true });
        }, 900 - since);
        this.#queueTimer.unref?.();
      }
      return;
    }
    this.#queueBroadcastAt = now;
    for (const session of this.store.all()) {
      if (session.state === 'confirmed' || session.state === 'active') {
        this.sendQueueState(session, { force: true });
      }
    }
  }

  status() {
    return {
      active: this.queue.active ? 1 : 0,
      queueDepth: this.queue.depth,
      bytesPerSec: Math.round(this.queue.throughput),
      sessions: this.store.size,
    };
  }

  #onDestroyed(session, reason) {
    if (session.goneTimer) {
      clearTimeout(session.goneTimer);
      session.goneTimer = null;
    }
    this.queue.remove(session.id);
    for (const role of ['upload', 'download']) {
      const socket = session.sockets[role];
      session.sockets[role] = null;
      if (!socket) continue;
      if (reason !== 'done') {
        this.#send(socket, { type: 'error', code: reason });
      }
      try {
        socket.close(reason === 'done' ? 1000 : 4000, reason);
      } catch {
        // already closed
      }
    }
    this.broadcastQueue({ force: true });
  }

  #send(socket, message) {
    if (!socket || socket.readyState !== WS_OPEN) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // A socket that cannot take a control message is about to close anyway.
    }
  }
}

export { HEADER_BYTES };
