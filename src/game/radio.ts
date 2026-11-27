export type RadioStationId = 'vice_wave' | 'solara_bounce' | 'palm_sunset' | 'heist_pulse' | 'off';

export interface RadioStationInfo {
  id: RadioStationId;
  freq: string;
  name: string;
  track: string;
  genre: string;
  accentHex: string;
}

export const RADIO_STATIONS: RadioStationInfo[] = [
  {
    id: 'vice_wave',
    freq: '84.5 FM',
    name: 'VICE RAVE',
    track: 'Skyline Drop (Festival EDM)',
    genre: 'Big Room EDM',
    accentHex: '#ff2e84',
  },
  {
    id: 'solara_bounce',
    freq: '102.5 FM',
    name: 'BASSLINE 102',
    track: 'Runway Dirt (Bass House)',
    genre: 'Bass House',
    accentHex: '#22c55e',
  },
  {
    id: 'palm_sunset',
    freq: '96.3 FM',
    name: 'AFTERHOURS 96',
    track: 'Neon Horizon (Melodic Techno)',
    genre: 'Melodic Techno',
    accentHex: '#facc15',
  },
  {
    id: 'heist_pulse',
    freq: '99.1 FM',
    name: 'OVERDRIVE 99',
    track: 'Five-Star Neuro (DnB)',
    genre: 'Drum & Bass',
    accentHex: '#38bdf8',
  },
  {
    id: 'off',
    freq: 'OFF',
    name: 'RADIO OFF',
    track: 'Engine & Comms Only',
    genre: 'Muted',
    accentHex: '#71717a',
  },
];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createSoftClipCurve(drive = 2.6): Float32Array<ArrayBuffer> {
  const samples = 256;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive);
  }
  return curve;
}

/**
 * Multi-station procedural EDM cockpit FM radio built on Web Audio API.
 * Features true kick-triggered sidechain pumping, detuned supersaw chord stacks,
 * gritty saturated basslines, snare-roll risers, and automatic speech ducking.
 */
export class GtaRadio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private drumBus: GainNode | null = null;
  private sidechainBus: GainNode | null = null;
  private bassDrive: WaveShaperNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private stationId: RadioStationId = 'vice_wave';
  private playing = false;
  private muted = false;
  private ducked = false;

  private stepIndex = 0;
  private barCycle = 0;
  private nextNoteTime = 0;
  private timerId = 0;

  public getStation(): RadioStationInfo {
    return RADIO_STATIONS.find((s) => s.id === this.stationId) ?? RADIO_STATIONS[0];
  }

  public getStationId(): RadioStationId {
    return this.stationId;
  }

  private ensureContext(): boolean {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return true;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Club master bus limiter/compressor
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 14;
      comp.ratio.value = 6;
      comp.attack.value = 0.005;
      comp.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = this.targetVolume();

      const drumBus = ctx.createGain();
      drumBus.gain.value = 0.92;

      // Sidechain-pumped synth/bass bus (ducks sharply on every kick for festival EDM bounce!)
      const sidechainBus = ctx.createGain();
      sidechainBus.gain.value = 0.9;

      // Gritty EDM bass saturation stage routed into sidechainBus
      const bassDrive = ctx.createWaveShaper();
      bassDrive.curve = createSoftClipCurve(2.8);
      bassDrive.oversample = '2x';
      bassDrive.connect(sidechainBus);

      drumBus.connect(comp);
      sidechainBus.connect(comp);
      comp.connect(master);
      master.connect(ctx.destination);

      this.masterGain = master;
      this.drumBus = drumBus;
      this.sidechainBus = sidechainBus;
      this.bassDrive = bassDrive;

      // Shared white noise buffer for claps, hats, risers, and FM tuning static
      const bufSize = ctx.sampleRate * 1.2;
      const noise = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noise;
      return true;
    } catch {
      return false;
    }
  }

  private targetVolume(): number {
    if (this.muted || this.stationId === 'off' || !this.playing) return 0;
    return this.ducked ? 0.075 : 0.3;
  }

  private applyGain(): void {
    if (!this.ctx || !this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(this.targetVolume(), this.ctx.currentTime, 0.1);
  }

  public start(): void {
    if (!this.ensureContext()) return;
    this.playing = true;
    this.applyGain();
    if (!this.timerId && this.ctx) {
      this.nextNoteTime = this.ctx.currentTime + 0.05;
      this.timerId = window.setInterval(this.scheduler, 25);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  public setSpeechDucking(ducked: boolean): void {
    this.ducked = ducked;
    this.applyGain();
  }

  public cycleStation(): RadioStationInfo {
    const idx = RADIO_STATIONS.findIndex((s) => s.id === this.stationId);
    const next = RADIO_STATIONS[(idx + 1) % RADIO_STATIONS.length];
    this.setStation(next.id);
    return next;
  }

  public setStation(id: RadioStationId): void {
    this.stationId = id;
    if (this.ensureContext()) {
      this.playTuningStatic();
      if (id !== 'off') {
        this.start();
      } else {
        this.applyGain();
      }
    }
  }

  private playTuningStatic(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(3600, now + 0.09);
    bp.Q.value = 1.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.14);
  }

  private getBpm(): number {
    switch (this.stationId) {
      case 'vice_wave':
        return 128; // Big Room / Festival EDM
      case 'solara_bounce':
        return 126; // Dirty Bass House
      case 'palm_sunset':
        return 128; // Melodic Techno
      case 'heist_pulse':
        return 172; // High-octane Drum & Bass
      default:
        return 128;
    }
  }

  private scheduler = () => {
    if (!this.ctx || !this.playing || this.stationId === 'off' || this.muted) return;
    if (this.ctx.state === 'suspended') return;

    const lookahead = 0.12;
    const stepDur = 60 / this.getBpm() / 4; // 16th note

    if (this.nextNoteTime < this.ctx.currentTime - 0.35) {
      this.nextNoteTime = this.ctx.currentTime + 0.04;
    }

    while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
      this.scheduleStep(this.stepIndex, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 64;
      if (this.stepIndex === 0) {
        this.barCycle = (this.barCycle + 1) % 4;
      }
    }
  };

  private scheduleStep(step: number, t: number, stepDur: number): void {
    if (this.stationId === 'vice_wave') {
      this.playViceRave(step, t, stepDur);
    } else if (this.stationId === 'solara_bounce') {
      this.playBassline102(step, t, stepDur);
    } else if (this.stationId === 'palm_sunset') {
      this.playAfterhours96(step, t, stepDur);
    } else if (this.stationId === 'heist_pulse') {
      this.playOverdriveDnB(step, t, stepDur);
    }
  }

  // ---- STATION 1: VICE RAVE 84.5 (128 BPM Festival Big-Room / Progressive EDM) ----
  private playViceRave(step: number, t: number, dur: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    // Euphoric festival progression: Fm -> Db -> Ab -> Eb
    const roots = [41, 37, 44, 39];
    const chords = [
      [53, 56, 60, 65], // Fm
      [49, 53, 56, 61], // Db
      [56, 60, 63, 68], // Ab
      [55, 58, 63, 67], // Eb
    ];
    const root = roots[bar];

    // Heavy 909 four-on-the-floor kick + sidechain pump
    if (s === 0 || s === 4 || s === 8 || s === 12) {
      this.trigKick(t, 165, 44, 0.56);
      this.triggerSidechain(t, dur * 3.4, 0.22);
    }

    // Crisp EDM clap on 2 & 4 + snare buildup fill on last half of bar 4
    if (s === 4 || s === 12) this.trigClap(t, 0.28);
    if (bar === 3 && s >= 12) {
      this.trigSnare(t, 0.16 + (s - 12) * 0.04, 0.09);
    }
    // White-noise sweep riser into the bar-1 drop
    if (step === 56) {
      this.trigRiser(t, dur * 8, 0.12);
    }
    // Classic off-beat 909 open hi-hat + crisp 16th ticks
    if (s % 4 === 2) this.trigHat(t, 0.11, 0.09);
    else if (s % 2 === 1) this.trigHat(t, 0.035, 0.025);

    // Pumping EDM sub + saturated off-beat octave bass
    if (s === 2 || s === 6 || s === 10 || s === 14) {
      this.trigDirtyBass(t, midiToHz(root), dur * 1.9, 1350, 0.28);
    } else if (s === 3 || s === 11) {
      this.trigDirtyBass(t, midiToHz(root + 12), dur * 0.9, 1850, 0.2);
    }

    // Massive sidechained festival supersaw chord stack
    if (s === 0 || s === 6 || s === 12) {
      this.trigSupersawChord(t, chords[bar], dur * 4.5, 3400, 0.045);
    }

    // Anthemic festival supersaw lead hook
    const lead: Record<number, number> = {
      0: 77,
      3: 75,
      6: 72,
      8: 75,
      10: 77,
      12: 80,
      14: 77,
      16: 73,
      19: 72,
      22: 68,
      24: 72,
      26: 73,
      28: 77,
      30: 75,
      32: 75,
      35: 77,
      38: 80,
      40: 84,
      43: 80,
      46: 77,
      48: 75,
      51: 72,
      54: 75,
      56: 77,
      58: 79,
      60: 80,
      62: 79,
    };
    if (lead[step] !== undefined) {
      this.trigSupersawLead(t, midiToHz(lead[step]), dur * 2.2, 4200, 0.085);
    }
  }

  // ---- STATION 2: BASSLINE 102 (126 BPM Dirty Bass House / Electro) ----
  private playBassline102(step: number, t: number, dur: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    // Gritty dark Gm -> Gm -> Eb -> D7 Bass House riff
    const bassSeq = [
      [43, 0, 43, 46, 0, 43, 55, 0, 43, 0, 46, 0, 50, 46, 43, 0],
      [43, 0, 43, 46, 0, 50, 48, 46, 43, 0, 41, 0, 43, 0, 55, 0],
      [39, 0, 39, 43, 0, 39, 51, 0, 39, 0, 43, 0, 46, 43, 39, 0],
      [38, 0, 38, 41, 0, 45, 43, 41, 38, 0, 50, 0, 45, 43, 41, 38],
    ];
    const stabChords = [
      [58, 62, 67],
      [58, 62, 67],
      [55, 58, 63],
      [54, 57, 62],
    ];

    if (s === 0 || s === 4 || s === 8 || s === 12) {
      this.trigKick(t, 155, 42, 0.58);
      this.triggerSidechain(t, dur * 3.1, 0.18);
    }
    if (s === 4 || s === 12) this.trigClap(t, 0.3);
    if (s % 4 === 2) this.trigHat(t, 0.12, 0.085);
    else if (s === 7 || s === 15) this.trigHat(t, 0.06, 0.035);

    const bn = bassSeq[bar][s];
    if (bn > 0) {
      const wobbleCutoff = s % 4 === 2 || s % 4 === 3 ? 2100 : 1200;
      this.trigWobbleBass(t, midiToHz(bn), dur * 1.45, wobbleCutoff, 0.31);
    }

    // Sharp UK/Miami house syncopated rave stabs
    if (s === 2 || s === 5 || s === 10 || (bar === 3 && s === 14)) {
      this.trigSupersawChord(t, stabChords[bar], dur * 1.2, 2900, 0.055);
    }

    // Dirty high electro laser chirp accent every 2 bars
    if (s === 14 && bar % 2 === 1) {
      this.trigAcidChirp(t, midiToHz(79), midiToHz(67), dur * 2.0, 0.09);
    }
  }

  // ---- STATION 3: AFTERHOURS 96 (128 BPM Melodic Techno / Club Trance) ----
  private playAfterhours96(step: number, t: number, dur: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    // Dark hypnotic club progression: Am -> F -> Dm -> E
    const roots = [45, 41, 38, 40];
    const arpNotes = [
      [57, 60, 64, 69, 64, 60, 72, 69],
      [53, 57, 60, 65, 60, 57, 69, 65],
      [50, 53, 57, 62, 57, 53, 65, 62],
      [52, 56, 59, 64, 59, 56, 68, 64],
    ];
    const pads = [
      [57, 60, 64, 67],
      [53, 57, 60, 64],
      [50, 53, 57, 60],
      [52, 56, 59, 64],
    ];
    const root = roots[bar];

    if (s === 0 || s === 4 || s === 8 || s === 12) {
      this.trigKick(t, 152, 43, 0.54);
      this.triggerSidechain(t, dur * 3.5, 0.24);
    }
    if (s === 4 || s === 12) this.trigClap(t, 0.22);
    if (s % 4 === 2) this.trigHat(t, 0.1, 0.08);
    else this.trigHat(t, 0.032, 0.022);

    // Driving 16th-note rolling trance/techno bassline
    if (s % 4 !== 0) {
      const note = s % 4 === 2 ? root + 12 : root;
      const cutoff = 720 + ((step % 16) * 65);
      this.trigDirtyBass(t, midiToHz(note), dur * 0.88, cutoff, 0.23);
    }

    // Evolving resonant melodic techno pluck arpeggio (opens filter across 4 bars!)
    const arpMidi = arpNotes[bar][s % 8] + (s >= 8 ? 12 : 0);
    const filterSweep = 1100 + (step / 64) * 3200;
    if (s % 2 === 0 || s === 7 || s === 15) {
      this.trigAcidPluck(t, midiToHz(arpMidi), dur * 1.35, filterSweep, 0.085);
    }

    // Wide atmospheric supersaw pad swell on bar start
    if (s === 0) {
      this.trigSupersawChord(t, pads[bar], dur * 15, 2200, 0.038);
    }
  }

  // ---- STATION 4: OVERDRIVE 99 (172 BPM Neuro / Liquid Drum & Bass) ----
  private playOverdriveDnB(step: number, t: number, dur: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    // High-octane dark Cm -> Ab -> Fm -> G7 DnB chase
    const roots = [36, 32, 29, 31];
    const stabs = [
      [60, 63, 67, 70],
      [56, 60, 63, 68],
      [53, 56, 60, 65],
      [55, 59, 62, 67],
    ];
    const root = roots[bar];

    // Iconic blistering DnB two-step breakbeat
    if (s === 0 || s === 10 || (bar === 3 && s === 14)) {
      this.trigKick(t, 175, 48, 0.55);
      this.triggerSidechain(t, dur * 2.2, 0.35);
    }
    if (s === 4 || s === 12) {
      this.trigSnare(t, 0.34, 0.14);
    }
    // Ghost snares for authentic breakbeat shuffle
    if (s === 7 || s === 9 || s === 15) {
      this.trigSnare(t, 0.11, 0.06);
    }
    if (s % 2 === 0) {
      this.trigHat(t, s % 4 === 2 ? 0.085 : 0.045, 0.03);
    }

    // Snarling detuned Reese bassline
    if (s === 0 || s === 6 || s === 10) {
      const bassNote = s === 10 ? root + 3 : root;
      this.trigReeseBass(t, midiToHz(bassNote), dur * 5.2, 1150, 0.24);
    }

    // Razor-sharp neuro/rave chord stabs
    if (s === 0 || s === 3 || s === 6 || (bar === 3 && s === 12)) {
      this.trigSupersawLead(t, midiToHz(stabs[bar][s % 4] + 12), dur * 1.4, 3800, 0.075);
    }
  }

  // -------------------- EDM Synth & Percussion Voices --------------------

  private triggerSidechain(t: number, releaseDur: number, dipLevel: number): void {
    if (!this.ctx || !this.sidechainBus) return;
    const g = this.sidechainBus.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(dipLevel, t);
    g.exponentialRampToValueAtTime(0.92, t + releaseDur);
  }

  private trigKick(t: number, startHz: number, endHz: number, level: number): void {
    if (!this.ctx || !this.drumBus) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(endHz, t + 0.085);

    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

    osc.connect(g);
    g.connect(this.drumBus);
    osc.start(t);
    osc.stop(t + 0.26);

    // Punchy EDM top click transient
    const click = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1400, t);
    click.frequency.exponentialRampToValueAtTime(180, t + 0.018);
    cg.gain.setValueAtTime(level * 0.35, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
    click.connect(cg);
    cg.connect(this.drumBus);
    click.start(t);
    click.stop(t + 0.024);
  }

  private trigClap(t: number, level: number): void {
    if (!this.ctx || !this.drumBus || !this.noiseBuffer) return;
    // Layered 3-burst club clap
    const offsets = [0, 0.011, 0.023];
    for (let i = 0; i < offsets.length; i++) {
      const start = t + offsets[i];
      const decay = i === 2 ? 0.14 : 0.035;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1450;
      bp.Q.value = 1.1;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(level * (i === 2 ? 1.0 : 0.65), start);
      g.gain.exponentialRampToValueAtTime(0.001, start + decay);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.drumBus);
      src.start(start);
      src.stop(start + decay + 0.015);
    }
  }

  private trigSnare(t: number, level: number, decay: number): void {
    if (!this.ctx || !this.drumBus || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'highpass';
    bp.frequency.value = 1600;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.drumBus);
    src.start(t);
    src.stop(t + decay + 0.02);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(235, t);
    osc.frequency.exponentialRampToValueAtTime(125, t + 0.055);
    og.gain.setValueAtTime(level * 0.65, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    osc.connect(og);
    og.connect(this.drumBus);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  private trigHat(t: number, level: number, decay: number): void {
    if (!this.ctx || !this.drumBus || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 8200;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.drumBus);
    src.start(t);
    src.stop(t + decay + 0.01);
  }

  private trigRiser(t: number, dur: number, level: number): void {
    if (!this.ctx || !this.drumBus || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.exponentialRampToValueAtTime(6400, t + dur);
    bp.Q.value = 2.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(level, t + dur * 0.94);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.drumBus);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private trigDirtyBass(t: number, hz: number, dur: number, cutoff: number, level: number): void {
    if (!this.ctx || !this.bassDrive) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(hz, t);

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(hz, t);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff * 1.45, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(160, cutoff * 0.35), t + dur);
    lp.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(lp);
    sub.connect(g);
    lp.connect(g);
    g.connect(this.bassDrive);

    osc.start(t);
    sub.start(t);
    osc.stop(t + dur + 0.02);
    sub.stop(t + dur + 0.02);
  }

  private trigWobbleBass(t: number, hz: number, dur: number, peakCutoff: number, level: number): void {
    if (!this.ctx || !this.bassDrive) return;
    // FM-style growling bass-house voice
    const carrier = this.ctx.createOscillator();
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(hz, t);

    const mod = this.ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(hz * 2, t);
    const modGain = this.ctx.createGain();
    modGain.gain.setValueAtTime(hz * 1.8, t);
    modGain.gain.exponentialRampToValueAtTime(10, t + dur);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(280, t);
    lp.frequency.exponentialRampToValueAtTime(peakCutoff, t + dur * 0.32);
    lp.frequency.exponentialRampToValueAtTime(220, t + dur);
    lp.Q.value = 5.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    carrier.connect(lp);
    lp.connect(g);
    g.connect(this.bassDrive);

    carrier.start(t);
    mod.start(t);
    carrier.stop(t + dur + 0.02);
    mod.stop(t + dur + 0.02);
  }

  private trigReeseBass(t: number, hz: number, dur: number, cutoff: number, level: number): void {
    if (!this.ctx || !this.bassDrive) return;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, t);
    lp.frequency.exponentialRampToValueAtTime(340, t + dur);
    lp.Q.value = 3.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    lp.connect(g);
    g.connect(this.bassDrive);

    for (const detune of [-14, 14]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz, t);
      osc.detune.value = detune;
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    }
  }

  private trigSupersawChord(
    t: number,
    midis: number[],
    dur: number,
    cutoff: number,
    levelPerVoice: number,
  ): void {
    if (!this.ctx || !this.sidechainBus) return;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(520, cutoff * 0.45), t + dur);
    lp.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(levelPerVoice * midis.length, t + 0.018);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    lp.connect(g);
    g.connect(this.sidechainBus);

    // 2 detuned saws per chord tone for lush festival EDM supersaw width
    for (let i = 0; i < midis.length; i++) {
      const freq = midiToHz(midis[i]);
      for (const detune of [-9, 9]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);
        osc.detune.value = detune;
        osc.connect(lp);
        osc.start(t);
        osc.stop(t + dur + 0.03);
      }
    }
  }

  private trigSupersawLead(t: number, hz: number, dur: number, cutoff: number, level: number): void {
    if (!this.ctx || !this.sidechainBus) return;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, t);
    lp.frequency.exponentialRampToValueAtTime(1100, t + dur);
    lp.Q.value = 1.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.009);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    lp.connect(g);
    g.connect(this.sidechainBus);

    for (const detune of [-11, 0, 11]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz, t);
      osc.detune.value = detune;
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 0.025);
    }
  }

  private trigAcidPluck(t: number, hz: number, dur: number, cutoff: number, level: number): void {
    if (!this.ctx || !this.sidechainBus) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(hz, t);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, t);
    lp.frequency.exponentialRampToValueAtTime(360, t + dur);
    lp.Q.value = 6.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.sidechainBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private trigAcidChirp(t: number, fromHz: number, toHz: number, dur: number, level: number): void {
    if (!this.ctx || !this.sidechainBus) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(fromHz, t);
    osc.frequency.exponentialRampToValueAtTime(toHz, t + dur);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, t);
    bp.frequency.exponentialRampToValueAtTime(900, t + dur);
    bp.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.sidechainBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  public dispose(): void {
    if (this.timerId) {
      window.clearInterval(this.timerId);
      this.timerId = 0;
    }
    this.playing = false;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
