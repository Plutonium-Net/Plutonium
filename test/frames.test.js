import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHUNK_SIZE,
  FLAG_FINAL,
  HEADER_BYTES,
  SendWindow,
  crc32c,
  decodeFrame,
  encodeFrame,
} from '../src/frames.js';

test('crc32c matches the standard check value', () => {
  assert.equal(crc32c(new TextEncoder().encode('123456789')), 0xe3069283);
});

test('header layout is seq, flags, reserved, length, crc', () => {
  const payload = Uint8Array.from([1, 2, 3, 4]);
  const frame = encodeFrame(0x01020304, payload, FLAG_FINAL);
  const dv = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);

  assert.equal(frame.byteLength, HEADER_BYTES + 4);
  assert.equal(dv.getUint32(0), 0x01020304);
  assert.equal(dv.getUint8(4), FLAG_FINAL);
  assert.equal(dv.getUint8(5), 0);
  assert.equal(dv.getUint32(6), 4);
  assert.equal(dv.getUint32(10), crc32c(payload));
  assert.deepEqual([...frame.subarray(HEADER_BYTES)], [1, 2, 3, 4]);
});

test('a frame reconstructs its payload and sequence number', () => {
  const payload = new Uint8Array(1024).fill(7);
  const decoded = decodeFrame(encodeFrame(42, payload));
  assert.equal(decoded.seq, 42);
  assert.equal(decoded.flags, 0);
  assert.deepEqual([...decoded.payload], [...payload]);
});

test('a full-size chunk is accepted and an oversized one is not', () => {
  const chunk = new Uint8Array(CHUNK_SIZE).fill(3);
  assert.equal(decodeFrame(encodeFrame(0, chunk)).payload.byteLength, CHUNK_SIZE);
  assert.throws(() => encodeFrame(0, new Uint8Array(CHUNK_SIZE + 1)), /chunk-too-large/);
});

test('corrupt frames are rejected rather than guessed at', () => {
  const good = encodeFrame(7, Uint8Array.from([9, 9, 9]));

  const badCrc = good.slice();
  badCrc[HEADER_BYTES] ^= 0xff;
  assert.throws(() => decodeFrame(badCrc), /crc-mismatch/);

  const badLength = good.slice();
  new DataView(badLength.buffer).setUint32(6, 2);
  assert.throws(() => decodeFrame(badLength), /length-mismatch/);

  const badReserved = good.slice();
  badReserved[5] = 1;
  assert.throws(() => decodeFrame(badReserved), /bad-reserved/);

  assert.throws(() => decodeFrame(new Uint8Array(4)), /frame-too-short/);
});

test('the send window closes at 16 in flight and reopens on ack', () => {
  const window = new SendWindow(CHUNK_SIZE * 40, 16);
  assert.equal(window.total, 40);

  for (let i = 0; i < 16; i++) assert.equal(window.take(), i);
  assert.equal(window.canSend(), false);
  assert.equal(window.take(), -1);
  assert.equal(window.inFlight, 16);

  assert.equal(window.ack(7), true);
  assert.equal(window.canSend(), true);
  assert.equal(window.take(), 16);

  // Stale and duplicate acks do not rewind progress: 17 sent, acked through 7.
  assert.equal(window.ack(3), false);
  assert.equal(window.inFlight, 9);
});

test('rewind restores the window for a resume', () => {
  const window = new SendWindow(CHUNK_SIZE * 40);
  for (let i = 0; i < 20; i++) window.take();
  window.ack(19);
  window.rewind(5);
  assert.equal(window.sent, 5);
  assert.equal(window.acked, 4);
  assert.equal(window.inFlight, 0);
  assert.equal(window.take(), 5);
});

test('offsets never run past the end of the file', () => {
  const size = CHUNK_SIZE * 2 + 10;
  const window = new SendWindow(size);
  assert.equal(window.total, 3);
  assert.equal(window.offsetFor(2), CHUNK_SIZE * 2);
  assert.equal(window.endFor(2), size);
  assert.equal(window.endFor(0), CHUNK_SIZE);
});
