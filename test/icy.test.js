import test from 'node:test';
import assert from 'node:assert/strict';
import { createIcyParser } from '../src/icy.js';

/** Builds one metaint block of audio followed by a padded metadata block. */
function block(metaint, title) {
  const payload = title ? Buffer.from(`StreamTitle='${title}';`, 'utf8') : Buffer.alloc(0);
  const units = Math.ceil(payload.length / 16);
  const padded = Buffer.alloc(units * 16);
  payload.copy(padded);
  return Buffer.concat([Buffer.alloc(metaint, 0x61), Buffer.from([units]), padded]);
}

test('extracts a title after every metaint bytes of audio', () => {
  const parser = createIcyParser(16);
  const stream = Buffer.concat([block(16, 'Boards of Canada - Roygbiv'), block(16, 'Laufey - Snow White')]);
  assert.deepEqual(parser.push(stream), ['Boards of Canada - Roygbiv', 'Laufey - Snow White']);
});

test('survives one-byte chunk boundaries', () => {
  const parser = createIcyParser(8);
  const stream = block(8, 'Nick Cave & The Bad Seeds - The Ship Song');
  const titles = [];
  for (const byte of stream) titles.push(...parser.push(Buffer.from([byte])));
  assert.deepEqual(titles, ['Nick Cave & The Bad Seeds - The Ship Song']);
});

test('handles zero-length metadata blocks between titles', () => {
  const parser = createIcyParser(4);
  const empty = Buffer.concat([Buffer.alloc(4, 0x62), Buffer.from([0])]);
  const stream = Buffer.concat([empty, empty, block(4, 'X - Y')]);
  assert.deepEqual(parser.push(stream), ['X - Y']);
});

test('returns no titles for a stream without metadata', () => {
  const parser = createIcyParser(0);
  assert.deepEqual(parser.push(Buffer.from('nothing to see here')), []);
});
