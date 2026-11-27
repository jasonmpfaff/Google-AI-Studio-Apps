export class FlightAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private unlocked = false;
  private speechDucking = false;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.32;
      master.connect(ctx.destination);
      this.masterGain = master;

      // White noise buffer for explosions & afterburner rush
      const bufferSize = ctx.sampleRate * 1.5;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuffer;

      // Engine continuous synthesizer
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      this.engineFilter = filter;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;
      engineGain.connect(master);
      filter.connect(engineGain);
      this.engineGain = engineGain;

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 68;
      osc.connect(filter);
      osc.start();
      this.engineOsc = osc;

      const subOsc = ctx.createOscillator();
      subOsc.type = 'triangle';
      subOsc.frequency.value = 34;
      subOsc.connect(filter);
      subOsc.start();
      this.engineSubOsc = subOsc;

      // Subtle distant police siren oscillator
      const sirenGain = ctx.createGain();
      sirenGain.gain.value = 0;
      sirenGain.connect(master);
      this.sirenGain = sirenGain;

      const sirenOsc = ctx.createOscillator();
      sirenOsc.type = 'sine';
      sirenOsc.frequency.value = 620;
      sirenOsc.connect(sirenGain);
      sirenOsc.start();
      this.sirenOsc = sirenOsc;

      // Soft ambient rain wash loop
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1450;
      rainFilter.Q.value = 0.65;

      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      this.rainGain = rainGain;

      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuffer;
      rainSrc.loop = true;
      rainSrc.connect(rainFilter);
      rainSrc.start();

      this.unlocked = true;
    } catch {
      // Audio unavailable
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.32, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setSpeechDucking(active: boolean): void {
    this.speechDucking = active;
  }

  public playRadioSquelch(kind: 'in' | 'out'): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // Short VHF static burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = kind === 'in' ? 2100 : 1650;
    filter.Q.value = 2.8;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.08, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.05);

    // Classic GTA cockpit radio chirp blip
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(kind === 'in' ? 1240 : 880, now);
    osc.frequency.setValueAtTime(kind === 'in' ? 1520 : 640, now + 0.022);
    oGain.gain.setValueAtTime(0.09, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(oGain);
    oGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public updateContinuous(
    active: boolean,
    speedRatio: number,
    boosting: boolean,
    engineType: 'prop' | 'jet' | 'heavy_prop',
    sirenIntensity: number,
    elapsed: number,
    rainIntensity = 0,
  ): void {
    if (!this.unlocked || !this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.engineFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (this.rainGain) {
      const clampedRain = Math.max(0, Math.min(1, rainIntensity));
      this.rainGain.gain.setTargetAtTime(active ? clampedRain * 0.14 : clampedRain * 0.05, now, 0.25);
    }
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.12);
      if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(0, now, 0.12);
      return;
    }

    const clampedSpeed = Math.max(0, Math.min(1.5, speedRatio));
    let baseFreq = 62;
    let filterFreq = 260;

    if (engineType === 'jet') {
      baseFreq = 115 + clampedSpeed * 110 + (boosting ? 55 : 0);
      filterFreq = 520 + clampedSpeed * 650 + (boosting ? 600 : 0);
      this.engineOsc.type = 'sawtooth';
    } else if (engineType === 'heavy_prop') {
      baseFreq = 42 + clampedSpeed * 32 + (boosting ? 14 : 0);
      filterFreq = 190 + clampedSpeed * 180 + (boosting ? 150 : 0);
      this.engineOsc.type = 'sawtooth';
    } else {
      baseFreq = 58 + clampedSpeed * 48 + (boosting ? 22 : 0);
      filterFreq = 240 + clampedSpeed * 240 + (boosting ? 220 : 0);
      this.engineOsc.type = 'sawtooth';
    }

    const duck = this.speechDucking ? 0.36 : 1.0;
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(filterFreq, now, 0.08);
    this.engineGain.gain.setTargetAtTime((boosting ? 0.22 : 0.13) * duck, now, 0.08);

    if (this.sirenOsc && this.sirenGain) {
      const clampedSiren = Math.max(0, Math.min(1, sirenIntensity));
      const wail = 640 + Math.sin(elapsed * 5.2) * 210;
      this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.04);
      this.sirenGain.gain.setTargetAtTime(clampedSiren * 0.075 * duck, now, 0.12);
    }
  }

  public playCannon(isJet: boolean): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isJet ? 'square' : 'sawtooth';
    osc.frequency.setValueAtTime(isJet ? 310 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.08);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playMissile(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.42);
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.46);
  }

  public playExplosion(large = false): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = large ? 0.95 : 0.55;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(large ? 640 : 480, now);
    filter.frequency.exponentialRampToValueAtTime(60, now + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(large ? 0.65 : 0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.02);

    // Sub punch
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.35);
    subGain.gain.setValueAtTime(large ? 0.55 : 0.32, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.4);
  }

  public playChime(type: 'ring' | 'mission' | 'wanted' | 'wasted'): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const notes =
      type === 'ring'
        ? [523.25, 659.25, 783.99]
        : type === 'mission'
          ? [392.0, 493.88, 587.33, 783.99]
          : type === 'wanted'
            ? [440, 311.13]
            : [220, 185, 146.83];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type === 'wasted' ? 'sawtooth' : 'triangle';
      const start = now + idx * (type === 'wasted' ? 0.16 : 0.075);
      const length = type === 'mission' ? 0.38 : type === 'wasted' ? 0.52 : 0.2;

      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.22, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + length);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + length + 0.02);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
