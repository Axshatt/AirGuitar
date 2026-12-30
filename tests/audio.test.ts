import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUITAR_CHORDS } from '../lib/chords';
import { PIANO_ROOTS, pianoSampleForMidi } from '../lib/audio';

test('each piano chord note has a local recorded sample within one semitone', () => {
  for (const chord of GUITAR_CHORDS) for (const note of chord.midi) {
    const target = note + 12;
    const root = pianoSampleForMidi(target);
    assert.ok(Math.abs(root - target) <= 1);
    const sample = readFileSync(`public/piano-samples/${root}.wav`);
    assert.ok(sample.length > 10000);
    assert.equal(sample.toString('ascii', 0, 4), 'RIFF');
    assert.equal(sample.toString('ascii', 8, 12), 'WAVE');
  }
  assert.equal(PIANO_ROOTS.length, 10);
});
