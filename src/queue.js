// One slot, one line. Pure: no sockets, no timers, no I/O.
//
// The invariant is that at most one job is active at any moment, and that the
// active job stays active until it is explicitly finished. begin() is the only
// way to set it, and it throws rather than silently replacing a live transfer.

const PRIOR_BYTES_PER_SEC = 2 * 1024 * 1024;

export class TransferQueue {
  #active = null;
  #pending = [];
  #throughput = 0;

  get active() {
    return this.#active;
  }

  get depth() {
    return this.#pending.length;
  }

  get size() {
    return this.#pending.length + (this.#active ? 1 : 0);
  }

  get throughput() {
    return this.#throughput || PRIOR_BYTES_PER_SEC;
  }

  has(id) {
    return this.#active?.id === id || this.#pending.some((job) => job.id === id);
  }

  enqueue(job, at = Date.now()) {
    if (this.has(job.id)) return this.positionOf(job.id);
    this.#pending.push({
      id: job.id,
      size: Number(job.size) || 0,
      queuedAt: at,
    });
    return this.positionOf(job.id);
  }

  remove(id) {
    const before = this.#pending.length;
    this.#pending = this.#pending.filter((job) => job.id !== id);
    if (this.#active?.id === id) this.#active = null;
    return this.#pending.length !== before;
  }

  peek() {
    return this.#pending[0] || null;
  }

  // 1-based place in line, counted from the front, not counting the running
  // transfer. Null when the job is not queued.
  positionOf(id) {
    const index = this.#pending.findIndex((job) => job.id === id);
    return index === -1 ? null : index + 1;
  }

  begin(id) {
    if (this.#active) throw new Error(`slot already busy with ${this.#active.id}`);
    const index = this.#pending.findIndex((job) => job.id === id);
    if (index === -1) throw new Error(`no such job ${id}`);
    const [job] = this.#pending.splice(index, 1);
    this.#active = job;
    return job;
  }

  // Release the slot and hand back whatever is next, if anything.
  finish(id) {
    if (this.#active?.id !== id) return null;
    this.#active = null;
    return this.peek();
  }

  recordProgress(bytesDelta, msDelta) {
    if (bytesDelta <= 0 || msDelta <= 0) return;
    const sample = (bytesDelta / msDelta) * 1000;
    // Exponential smoothing, heavily weighted to the sample: a transfer either
    // goes at roughly link speed or it does not, and stale averages lie.
    this.#throughput = this.#throughput ? this.#throughput * 0.6 + sample * 0.4 : sample;
  }

  // Bytes ahead of this job, counting the running transfer's remainder.
  bytesAhead(id, activeRemaining = 0) {
    let total = this.#active ? Math.max(0, activeRemaining) : 0;
    for (const job of this.#pending) {
      if (job.id === id) return total;
      total += job.size;
    }
    return total;
  }

  estimate(id, activeRemaining = 0) {
    const bytes = this.bytesAhead(id, activeRemaining);
    const seconds = bytes / this.throughput;
    return {
      bytesAhead: bytes,
      etaSeconds: seconds,
      // A range, because a single number on a network link is a lie.
      etaLow: Math.round(seconds * 0.6),
      etaHigh: Math.round(seconds * 1.8 + 2),
    };
  }

  snapshot() {
    return {
      active: this.#active ? { id: this.#active.id, size: this.#active.size } : null,
      pending: this.#pending.map((job) => ({ id: job.id, size: job.size })),
      throughput: Math.round(this.throughput),
    };
  }
}
