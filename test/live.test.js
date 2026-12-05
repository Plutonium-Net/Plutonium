import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeIcyTitle, normalizeRadioParadiseNowPlaying } from '../src/live.js';

const channel = { id: 'fip:rock' };

test('splits an ICY title into artist and track', () => {
  const state = normalizeIcyTitle('Moderat - A New Error', channel);
  assert.equal(state.artist, 'Moderat');
  assert.equal(state.title, 'A New Error');
  assert.equal(state.raw, 'Moderat - A New Error');
  assert.equal(state.channel, 'fip:rock');
});

test('keeps a bare ICY title intact', () => {
  const state = normalizeIcyTitle('  Some Track Name  ', channel);
  assert.equal(state.artist, null);
  assert.equal(state.title, 'Some Track Name');
});

test('collapses whitespace in ICY titles', () => {
  const state = normalizeIcyTitle('Artist   -   Long   Title', channel);
  assert.equal(state.artist, 'Artist');
  assert.equal(state.title, 'Long Title');
});

test('normalises a Radio Paradise payload and prefixes the cover', () => {
  const state = normalizeRadioParadiseNowPlaying({
    time: 159,
    artist: 'Laufey',
    title: 'Snow White',
    album: 'A Matter Of Time',
    year: '2025',
    cover_med: 'img.radioparadise.com/covers/m/24120.jpg'
  }, { id: 'rp:0' });

  assert.equal(state.artist, 'Laufey');
  assert.equal(state.title, 'Snow White');
  assert.equal(state.album, 'A Matter Of Time');
  assert.equal(state.year, '2025');
  assert.equal(state.cover, 'https://img.radioparadise.com/covers/m/24120.jpg');
  assert.equal(state.endsIn, 159);
  assert.equal(state.channel, 'rp:0');
});

test('tolerates an empty Radio Paradise payload', () => {
  const state = normalizeRadioParadiseNowPlaying({}, { id: 'rp:0' });
  assert.equal(state.artist, null);
  assert.equal(state.title, null);
  assert.equal(state.cover, null);
  assert.equal(state.endsIn, null);
});
