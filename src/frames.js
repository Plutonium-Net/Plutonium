// Binary wire format for file chunks. No imports, no dependencies.
//
// MIRROR: src/lib/drop/frames.ts. The two must encode identically, and
// test/frames.test.js pins the shared vector that makes drift fail a test.

export const CHUNK_SIZE = 256 * 1024;
// 14 bytes: seq u32, flags u8, reserved u8, length u32, crc u32. The length is
// 32-bit on purpose — a uint16 would silently truncate a 256 KiB chunk to zero.
export const HEADER_BYTES = 14;
export const MAX_FRAME_BYTES = CHUNK_SIZE + HEADER_BYTES;
export const FLAG_FINAL = 0x01;

// CRC32C (Castagnoli), reflected, table built once.
const TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0x82f63b78 : c >>> 1;
  TABLE[i] = c >>> 0;
}

export function crc32c(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ TABLE[(crc ^ bytes[i]) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function view(payload) {
  if (payload instanceof Uint8Array) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  return new Uint8Array(payload);
}

export function encodeFrame(seq, payload, flags = 0) {
  const body = view(payload);
  if (body.byteLength > CHUNK_SIZE) throw new Error('chunk-too-large');
  const out = new Uint8Array(HEADER_BYTES + body.byteLength);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, seq >>> 0);
  dv.setUint8(4, flags & 0xff);
  dv.setUint8(5, 0);
  dv.setUint32(6, body.byteLength);
  dv.setUint32(10, crc32c(body));
  out.set(body, HEADER_BYTES);
  return out;
}

// Returns { seq, flags, payload } or throws one of the reasons below. Callers
// treat every throw as a protocol violation and kill the session: a frame we
// cannot account for is not something to guess about mid-transfer.
export function decodeFrame(bytes) {
  const buf = view(bytes);
  if (buf.byteLength < HEADER_BYTES) throw new Error('frame-too-short');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const seq = dv.getUint32(0);
  const flags = dv.getUint8(4);
  const reserved = dv.getUint8(5);
  const length = dv.getUint32(6);
  const crc = dv.getUint32(10);
  if (reserved !== 0) throw new Error('bad-reserved');
  if (length > CHUNK_SIZE) throw new Error('chunk-too-large');
  if (buf.byteLength !== HEADER_BYTES + length) throw new Error('length-mismatch');
  const payload = buf.subarray(HEADER_BYTES);
  if (crc32c(payload) !== crc) throw new Error('crc-mismatch');
  return { seq, flags, payload };
}

export function expectedChunks(size) {
  return Math.ceil(size / CHUNK_SIZE);
}

// Sender-side window bookkeeping, kept pure so it can be tested without a
// socket. The pump asks canSend() before reading the next slice.
export class SendWindow {
  constructor(size, limit = 16) {
    this.size = size;
    this.limit = limit;
    this.sent = 0; // next seq to read
    this.acked = -1; // highest contiguously acked seq
  }

  get total() {
    return expectedChunks(this.size);
  }

  get remaining() {
    return Math.max(0, this.total - this.sent);
  }

  get inFlight() {
    return this.sent - (this.acked + 1);
  }

  get done() {
    return this.acked >= this.total - 1;
  }

  canSend() {
    return this.remaining > 0 && this.inFlight < this.limit;
  }

  // Returns the seq to send, or -1 when the window is closed.
  take() {
    if (!this.canSend()) return -1;
    return this.sent++;
  }

  ack(seq) {
    if (!Number.isInteger(seq) || seq <= this.acked) return false;
    this.acked = Math.min(seq, this.total - 1);
    return true;
  }

  rewind(from) {
    const next = Math.max(0, Math.min(from, this.total));
    this.sent = next;
    this.acked = next - 1;
  }

  offsetFor(seq) {
    return seq * CHUNK_SIZE;
  }

  endFor(seq) {
    return Math.min(this.size, (seq + 1) * CHUNK_SIZE);
  }
}
