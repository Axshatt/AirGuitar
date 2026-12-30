import { GUITAR_CHORDS, type GuitarChord } from './chords';

export type Instrument = 'guitar' | 'piano';
const GUITAR_NOTES = [...new Set(GUITAR_CHORDS.flatMap(chord => chord.midi))];
export const PIANO_ROOTS = [51, 54, 57, 60, 63, 66, 69, 72, 75, 78] as const;

export function pianoSampleForMidi(midi: number) {
  return Math.min(78, Math.max(51, 51 + 3 * Math.round((midi - 51) / 3)));
}

export class PluckAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private instrument: Instrument = 'guitar';
  private samples: Record<Instrument, Map<number, AudioBuffer>> = { guitar: new Map(), piano: new Map() };
  private loading: Partial<Record<Instrument, Promise<void>>> = {};
  private voices = new Set<AudioBufferSourceNode>();

  async start() {
    if (!this.context) {
      const context = new AudioContext();
      const master = context.createGain();
      master.gain.value = 0.68;
      master.connect(context.destination);
      const reverb = context.createConvolver();
      const impulse = context.createBuffer(2, context.sampleRate * 0.9, context.sampleRate);
      for (let channel = 0; channel < 2; channel++) {
        const data = impulse.getChannelData(channel);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3) * 0.18;
      }
      reverb.buffer = impulse;
      const wet = context.createGain();
      wet.gain.value = 0.08;
      reverb.connect(wet).connect(master);
      this.context = context;
      this.master = master;
      this.reverb = reverb;
    }
    await this.context.resume();
    await this.load('guitar');
  }

  private load(instrument: Instrument) {
    const context = this.context;
    if (!context) return Promise.reject(new Error('Audio has not started.'));
    if (this.loading[instrument]) return this.loading[instrument];
    const notes = instrument === 'guitar' ? GUITAR_NOTES : PIANO_ROOTS;
    this.loading[instrument] = Promise.all(notes.map(async midi => {
      const response = await fetch(`/${instrument}-samples/${midi}.wav`);
      if (!response.ok) throw new Error(`Could not load ${instrument} recording ${midi}.`);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      this.samples[instrument].set(midi, buffer);
    })).then(() => {}).catch(error => {
      this.loading[instrument] = undefined;
      throw error;
    });
    return this.loading[instrument];
  }

  async selectInstrument(instrument: Instrument) {
    await this.load(instrument);
    this.instrument = instrument;
  }

  setMuted(value: boolean) {
    if (this.context && this.master) this.master.gain.setTargetAtTime(value ? 0 : 0.68, this.context.currentTime, 0.02);
  }

  pluck(chord: GuitarChord, speed: number) {
    const context = this.context, master = this.master;
    if (!context || !master) return;
    const instrument = this.instrument;
    const velocity = Math.min(1, Math.max(0.25, speed / 1200));
    chord.midi.forEach((note, index) => {
      const target = instrument === 'piano' ? note + 12 : note;
      const root = instrument === 'piano' ? pianoSampleForMidi(target) : target;
      const buffer = this.samples[instrument].get(root);
      if (!buffer) return;
      if (this.voices.size >= 24) {
        const oldest = this.voices.values().next().value;
        if (oldest) { try { oldest.stop(); } catch {} this.voices.delete(oldest); }
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = Math.pow(2, (target - root) / 12);
      const gain = context.createGain();
      const pan = context.createStereoPanner();
      pan.pan.value = -0.18 + index * 0.12;
      const when = context.currentTime + index * (instrument === 'piano' ? 0.012 : 0.025);
      const level = instrument === 'piano'
        ? 0.13 + 0.12 * velocity
        : (0.16 + 0.13 * velocity) * (index === 0 ? 1.12 : 1);
      const duration = buffer.duration / source.playbackRate.value;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.linearRampToValueAtTime(level, when + 0.004);
      gain.gain.setValueAtTime(level, when + Math.max(0.01, duration - 0.12));
      gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
      source.connect(gain).connect(pan).connect(master);
      if (this.reverb) pan.connect(this.reverb);
      this.voices.add(source);
      source.start(when);
      source.onended = () => { this.voices.delete(source); source.disconnect(); gain.disconnect(); pan.disconnect(); };
    });
  }

  close() {
    for (const source of this.voices) { try { source.stop(); } catch {} }
    this.voices.clear();
    this.context?.close();
    this.context = null;
    this.master = null;
    this.reverb = null;
    this.loading = {};
    this.samples.guitar.clear();
    this.samples.piano.clear();
  }
}
