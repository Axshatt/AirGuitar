export type GuitarChord = { name: string; midi: readonly number[] };

// Four guitar-register voices per chord, low to high, for a short strum.
export const GUITAR_CHORDS: readonly GuitarChord[] = [
  { name: 'Em', midi: [40, 47, 52, 55] },
  { name: 'G', midi: [43, 50, 55, 59] },
  { name: 'C', midi: [48, 55, 60, 64] },
  { name: 'Am', midi: [45, 52, 57, 60] },
  { name: 'F', midi: [41, 48, 53, 57] },
  { name: 'Dm', midi: [50, 57, 62, 65] }
];

export function chordIndexForLength(lengthPixels: number, viewportWidth: number) {
  const ratio = lengthPixels / Math.max(1, viewportWidth);
  const position = Math.min(0.999999, Math.max(0, (ratio - 0.08) / 0.72));
  return Math.floor(position * GUITAR_CHORDS.length);
}

export function chordForLength(lengthPixels: number, viewportWidth: number) {
  return GUITAR_CHORDS[chordIndexForLength(lengthPixels, viewportWidth)];
}
