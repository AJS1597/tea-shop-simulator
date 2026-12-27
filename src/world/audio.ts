export type SoundName =
  | 'cut'
  | 'grind'
  | 'squeeze'
  | 'pour'
  | 'bell'
  | 'door'
  | 'pay'
  | 'water'
  | 'harvest'
  | 'level'
  | 'alert'
  | 'good'
  | 'bad'
  | 'click';

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicStarted = false;
  private musicVol = 0.35;
  private sfxVol = 0.7;
  private noiseBuffer: AudioBuffer | null = null;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      return;
    }
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 1;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVol * 0.35;
      this.musicGain.connect(this.master);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol * 0.5;
      this.sfxGain.connect(this.master);
      this.makeNoise();
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    } catch {
      this.ctx = null;
    }
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVol = Math.max(0, Math.min(1, music));
    this.sfxVol = Math.max(0, Math.min(1, sfx));
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(this.musicVol * 0.35, this.ctx.currentTime, 0.05);
    }
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVol * 0.5, this.ctx.currentTime, 0.03);
    }
  }

  private makeNoise(): void {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.5);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    slideTo?: number,
    delay = 0,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain) return;
    try {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo !== undefined) osc.frequency.linearRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch {
      // Audio is optional.
    }
  }

  private noise(dur: number, vol: number, freq: number, q = 0.8, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;
    try {
      const t0 = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq;
      filter.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    } catch {
      // Audio is optional.
    }
  }

  play(name: SoundName): void {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    switch (name) {
      case 'cut':
        this.noise(0.08, 0.7, 2400, 1.2);
        this.tone(620, 0.07, 'triangle', 0.35, 380);
        break;
      case 'grind':
        this.noise(0.12, 0.35, 380, 1.4);
        this.tone(110, 0.09, 'square', 0.12, 90);
        break;
      case 'squeeze':
        this.tone(280, 0.16, 'sine', 0.3, 500);
        break;
      case 'pour':
        this.noise(0.35, 0.35, 900, 0.7);
        this.tone(440, 0.3, 'sine', 0.12, 560);
        break;
      case 'bell':
        this.tone(880, 0.28, 'sine', 0.35);
        this.tone(1320, 0.32, 'sine', 0.22, undefined, 0.06);
        break;
      case 'door':
        this.tone(330, 0.2, 'triangle', 0.35, 440);
        break;
      case 'pay':
        this.tone(660, 0.1, 'square', 0.18);
        this.tone(990, 0.2, 'square', 0.16, undefined, 0.09);
        break;
      case 'water':
        this.noise(0.3, 0.3, 1500, 0.6);
        break;
      case 'harvest':
        this.tone(440, 0.12, 'triangle', 0.3, 660);
        this.tone(660, 0.16, 'triangle', 0.26, 880, 0.07);
        break;
      case 'level':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.tone(f, 0.24, 'triangle', 0.32, undefined, i * 0.1),
        );
        break;
      case 'alert':
        this.tone(520, 0.12, 'square', 0.14);
        this.tone(620, 0.12, 'square', 0.14, undefined, 0.16);
        break;
      case 'good':
        this.tone(660, 0.16, 'sine', 0.3, 880);
        break;
      case 'bad':
        this.tone(300, 0.22, 'triangle', 0.3, 180);
        break;
      case 'click':
        this.tone(260, 0.04, 'sine', 0.12, 220);
        break;
    }
  }

  startMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || this.musicStarted) return;
    this.musicStarted = true;
    try {
      const pad = ctx.createGain();
      pad.gain.value = 0.8;
      pad.connect(this.musicGain);
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.065;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.16;
      lfo.connect(lfoGain);
      lfoGain.connect(pad.gain);
      lfo.start();
      const notes: { f: number; type: OscillatorType; vol: number }[] = [
        { f: 130.81, type: 'sine', vol: 0.34 },
        { f: 196.0, type: 'sine', vol: 0.2 },
        { f: 261.63, type: 'triangle', vol: 0.2 },
        { f: 329.63, type: 'sine', vol: 0.13 },
        { f: 392.0, type: 'sine', vol: 0.07 },
      ];
      for (const n of notes) {
        const osc = ctx.createOscillator();
        osc.type = n.type;
        osc.frequency.value = n.f;
        const g = ctx.createGain();
        g.gain.value = n.vol;
        osc.connect(g);
        g.connect(pad);
        osc.start();
      }
    } catch {
      // Audio is optional.
    }
  }
}
