import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGestureState, updateGestures } from '../lib/gestures';
import { createPluckState, findPlucks, addString } from '../lib/strings';
import { chordForLength, GUITAR_CHORDS } from '../lib/chords';
import { readFileSync } from 'node:fs';
import type { Hand, Point, StringData } from '../lib/types';

function hand(id: 0 | 1, x: number, pinch: boolean): Hand {
  const landmarks: Point[] = Array.from({ length: 21 }, () => ({ x, y: 0.5 }));
  landmarks[0] = { x, y: 0.6 };
  landmarks[9] = { x, y: 0.5 };
  landmarks[4] = { x: x - (pinch ? 0.004 : 0.05), y: 0.45 };
  landmarks[8] = { x: x + (pinch ? 0.004 : 0.05), y: 0.45 };
  return { id, landmarks, pinchPoint: landmarks[8], pinching: false };
}

test('two stable pinches preview a string, and release fixes its last position', () => {
  const gesture = createGestureState(), strings: StringData[] = [];
  let hands: [Hand, Hand] = [hand(0, 0.2, true), hand(1, 0.8, true)];
  assert.equal(updateGestures(hands, gesture, strings, 1000, 1000, 0), null);
  hands = [hand(0, 0.2, true), hand(1, 0.8, true)];
  assert.ok(updateGestures(hands, gesture, strings, 1000, 1000, 16));
  hands = [hand(0, 0.25, true), hand(1, 0.75, true)];
  updateGestures(hands, gesture, strings, 1000, 1000, 32);
  hands = [hand(0, 0.35, false), hand(1, 0.75, true)];
  updateGestures(hands, gesture, strings, 1000, 1000, 48);
  hands = [hand(0, 0.35, false), hand(1, 0.75, true)];
  updateGestures(hands, gesture, strings, 1000, 1000, 64);
  assert.equal(strings.length, 1);
  assert.equal(gesture.preview, null);
  assert.ok(Math.abs(strings[0].a.x - 0.25) < 0.01);
  assert.ok(Math.abs(strings[0].b.x - 0.75) < 0.01);
});

test('fast fingertip crossings pluck once and respect cooldown', () => {
  const strings: StringData[] = [];
  addString(strings, { x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 1000, 1000);
  const state = createPluckState();
  const first = hand(0, 0.5, false);
  first.landmarks[12] = { x: 0.5, y: 0.4 };
  findPlucks([first, null], strings, state, 1000, 1000, 200);
  const second = hand(0, 0.5, false);
  second.landmarks[12] = { x: 0.5, y: 0.6 };
  const hits = findPlucks([second, null], strings, state, 1000, 1000, 216);
  assert.ok(hits.some(hit => hit.point.x === 0.5 && hit.point.y === 0.5));
  const third = hand(0, 0.5, false);
  third.landmarks[12] = { x: 0.5, y: 0.4 };
  assert.equal(findPlucks([third, null], strings, state, 1000, 1000, 232).length, 0);
});

test('strings are capped at twelve', () => {
  const strings: StringData[] = [];
  for (let i = 0; i < 15; i++) addString(strings, { x: 0, y: 0 }, { x: 0.5, y: 0.5 }, i, 1000, 1000);
  assert.equal(strings.length, 12);
  assert.equal(strings[0].id, strings[3].id - 3);
});

test('resizing selects distinct guitar chords and stores the chosen chord', () => {
  assert.notEqual(chordForLength(100, 1000).name, chordForLength(700, 1000).name);
  const strings: StringData[] = [];
  addString(strings, { x: 0.1, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 1000, 1000);
  assert.equal(GUITAR_CHORDS[strings[0].chordIndex].name, chordForLength(700, 1000).name);
  assert.equal(GUITAR_CHORDS[strings[0].chordIndex].midi.length, 4);
});

test('pinching fixed endpoints grabs, resizes, and releases the same string', () => {
  const strings: StringData[] = [];
  addString(strings, { x: 0.2, y: 0.45 }, { x: 0.8, y: 0.45 }, 0, 1000, 1000);
  const originalChord = strings[0].chordIndex;
  const gesture = createGestureState();
  for (const now of [100, 116]) {
    updateGestures([hand(0, 0.2, true), hand(1, 0.8, true)], gesture, strings, 1000, 1000, now);
  }
  assert.equal(gesture.preview, null);
  assert.equal(gesture.grabs[0]?.end, 'a');
  assert.equal(gesture.grabs[1]?.end, 'b');
  updateGestures([hand(0, 0.3, true), hand(1, 0.7, true)], gesture, strings, 1000, 1000, 132);
  assert.ok(strings[0].a.x > 0.27);
  assert.ok(strings[0].b.x < 0.73);
  assert.notEqual(strings[0].chordIndex, originalChord);
  const settledA = strings[0].a.x, settledB = strings[0].b.x;
  for (const now of [148, 164]) {
    updateGestures([hand(0, 0.42, false), hand(1, 0.58, false)], gesture, strings, 1000, 1000, now);
  }
  assert.equal(gesture.grabs[0], null);
  assert.equal(gesture.grabs[1], null);
  assert.equal(strings[0].a.x, settledA);
  assert.equal(strings[0].b.x, settledB);
  assert.equal(strings.length, 1);
});

test('every guitar chord voice has a local recorded WAV sample', () => {
  for (const midi of new Set(GUITAR_CHORDS.flatMap(chord => chord.midi))) {
    const sample = readFileSync(`public/guitar-samples/${midi}.wav`);
    assert.ok(sample.length > 10000);
    assert.equal(sample.toString('ascii', 0, 4), 'RIFF');
    assert.equal(sample.toString('ascii', 8, 12), 'WAVE');
  }
});
