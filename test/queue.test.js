import test from 'node:test';
import assert from 'node:assert/strict';
import { TransferQueue } from '../src/queue.js';

const job = (id, size) => ({ id, size });

test('only one job runs, and the next starts only after a finish', () => {
  const queue = new TransferQueue();
  queue.enqueue(job('a', 1000));
  queue.enqueue(job('b', 2000));
  queue.enqueue(job('c', 3000));

  assert.equal(queue.active, null);
  queue.begin('a');
  assert.equal(queue.active.id, 'a');
  assert.equal(queue.positionOf('b'), 1);
  assert.equal(queue.positionOf('c'), 2);

  // The invariant that matters: no second begin while one is live.
  assert.throws(() => queue.begin('b'), /slot already busy/);

  const next = queue.finish('a');
  assert.equal(next.id, 'b');
  assert.equal(queue.active, null);
  queue.begin('b');
  assert.equal(queue.active.id, 'b');
  assert.equal(queue.positionOf('c'), 1);
});

test('fifo order survives interleaved arrival', () => {
  const queue = new TransferQueue();
  queue.enqueue(job('first', 10), 100);
  queue.enqueue(job('second', 10), 101);
  queue.enqueue(job('third', 10), 99); // earlier timestamp, later arrival
  assert.deepEqual(
    queue.snapshot().pending.map((entry) => entry.id),
    ['first', 'second', 'third'],
  );
});

test('duplicates do not buy a second place in line', () => {
  const queue = new TransferQueue();
  queue.enqueue(job('a', 10));
  assert.equal(queue.enqueue(job('a', 10)), 1);
  assert.equal(queue.depth, 1);
});

test('removing a queued job closes the gap and frees the slot if active', () => {
  const queue = new TransferQueue();
  queue.enqueue(job('a', 10));
  queue.enqueue(job('b', 10));
  queue.begin('a');
  queue.enqueue(job('c', 10));

  assert.equal(queue.positionOf('c'), 2);
  queue.remove('b');
  assert.equal(queue.positionOf('c'), 1);

  queue.remove('a');
  assert.equal(queue.active, null);
  assert.equal(queue.depth, 1);
});

test('the estimate counts the running transfer and everything ahead', () => {
  const queue = new TransferQueue();
  queue.enqueue(job('a', 10_000_000));
  queue.enqueue(job('b', 5_000_000));
  queue.enqueue(job('c', 1_000_000));
  queue.begin('a');
  queue.recordProgress(2_000_000, 1000); // 2 MB/s

  const forB = queue.estimate('b', 6_000_000);
  assert.equal(forB.bytesAhead, 6_000_000);
  assert.ok(Math.abs(forB.etaSeconds - 3) < 0.01);
  assert.ok(forB.etaHigh > forB.etaLow);

  const forC = queue.estimate('c', 6_000_000);
  assert.equal(forC.bytesAhead, 11_000_000);
  assert.ok(forC.etaSeconds > forB.etaSeconds);
});

test('throughput smoothing ignores nonsense samples', () => {
  const queue = new TransferQueue();
  queue.enqueue(job('a', 10));
  queue.begin('a');
  queue.recordProgress(0, 1000);
  queue.recordProgress(-5, 1000);
  queue.recordProgress(1000, 0);
  // No usable sample yet, so estimates fall back to the 2 MB/s prior instead of
  // dividing by a number that never existed.
  assert.equal(queue.snapshot().throughput, 2 * 1024 * 1024);
});
