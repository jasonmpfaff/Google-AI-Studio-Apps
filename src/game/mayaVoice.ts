export type MayaVoiceStatus = 'idle' | 'loading' | 'speaking' | 'error';

export interface MayaVoiceState {
  status: MayaVoiceStatus;
  level: number; // 0..1 live audio meter amplitude
  error: string | null;
}

export class MayaVoiceController {
  private ctx: AudioContext | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private meterData: Uint8Array<ArrayBuffer> | null = null;
  private meterRaf = 0;
  private abortCtrl: AbortController | null = null;
  private cache = new Map<string, AudioBuffer>();
  private muted = false;
  private speakSeq = 0;
  private onStateChange: (state: MayaVoiceState) => void;
  private onSpeakingBoundary?: (speaking: boolean, radioFilter: boolean) => void;

  constructor(
    onStateChange: (state: MayaVoiceState) => void,
    onSpeakingBoundary?: (speaking: boolean, radioFilter: boolean) => void,
  ) {
    this.onStateChange = onStateChange;
    this.onSpeakingBoundary = onSpeakingBoundary;
  }

  /** Call synchronously inside click/key gestures to guarantee browser audio playback */
  public unlock(): void {
    this.ensureContext();
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stop();
    }
  }

  public stop(): void {
    this.speakSeq++;
    if (this.abortCtrl) {
      this.abortCtrl.abort();
      this.abortCtrl = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // already stopped
      }
      this.activeSource = null;
    }
    if (this.meterRaf) {
      cancelAnimationFrame(this.meterRaf);
      this.meterRaf = 0;
    }
    this.onSpeakingBoundary?.(false, false);
    this.onStateChange({ status: 'idle', level: 0, error: null });
  }

  public async speak(
    text: string,
    opts?: { mood?: string; radioFilter?: boolean },
  ): Promise<void> {
    const cleanText = text.trim();
    if (!cleanText || this.muted) return;

    const mood = opts?.mood ?? '';
    const radioFilter = opts?.radioFilter ?? false;

    this.stop();
    const mySeq = this.speakSeq;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const cacheKey = `${mood.toLowerCase()}|${cleanText}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      this.playBuffer(cached, radioFilter, mySeq);
      return;
    }

    const ctrl = new AbortController();
    this.abortCtrl = ctrl;
    this.onStateChange({ status: 'loading', level: 0, error: null });

    try {
      const resp = await fetch('/api/maya/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleanText, mood }),
        signal: ctrl.signal,
      });

      if (mySeq !== this.speakSeq || this.muted) return;

      if (!resp.ok) {
        let msg = 'Voice audio unavailable.';
        try {
          const data = (await resp.json()) as { error?: string };
          if (data.error) msg = data.error;
        } catch {
          // ignore
        }
        this.onStateChange({ status: 'error', level: 0, error: msg });
        return;
      }

      const arrayBuf = await resp.arrayBuffer();
      if (mySeq !== this.speakSeq || this.muted) return;

      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      if (mySeq !== this.speakSeq || this.muted) return;

      if (this.cache.size >= 40) {
        const firstKey = this.cache.keys().next().value;
        if (firstKey !== undefined) this.cache.delete(firstKey);
      }
      this.cache.set(cacheKey, decoded);

      this.playBuffer(decoded, radioFilter, mySeq);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (mySeq !== this.speakSeq) return;
      const msg = err instanceof Error ? err.message : 'Voice playback error.';
      this.onStateChange({ status: 'error', level: 0, error: msg });
    }
  }

  private playBuffer(buffer: AudioBuffer, radioFilter: boolean, seq: number): void {
    const ctx = this.ensureContext();
    if (!ctx || seq !== this.speakSeq || this.muted) return;

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    this.analyser = analyser;
    this.meterData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    const outGain = ctx.createGain();
    outGain.gain.value = radioFilter ? 0.96 : 1.0;

    if (radioFilter) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 260;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 4600;

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1850;
      mid.Q.value = 1.1;
      mid.gain.value = 2.8;

      source.connect(hp);
      hp.connect(lp);
      lp.connect(mid);
      mid.connect(analyser);
    } else {
      source.connect(analyser);
    }

    analyser.connect(outGain);
    outGain.connect(ctx.destination);

    this.activeSource = source;
    this.onSpeakingBoundary?.(true, radioFilter);
    this.onStateChange({ status: 'speaking', level: 0.25, error: null });

    const pumpMeter = () => {
      if (seq !== this.speakSeq || !this.analyser || !this.meterData) return;
      this.analyser.getByteTimeDomainData(this.meterData);
      let sumSq = 0;
      for (let i = 0; i < this.meterData.length; i++) {
        const v = (this.meterData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / this.meterData.length);
      const level = Math.min(1, rms * 4.2);
      this.onStateChange({ status: 'speaking', level, error: null });
      this.meterRaf = requestAnimationFrame(pumpMeter);
    };
    this.meterRaf = requestAnimationFrame(pumpMeter);

    source.onended = () => {
      if (seq !== this.speakSeq) return;
      this.activeSource = null;
      if (this.meterRaf) {
        cancelAnimationFrame(this.meterRaf);
        this.meterRaf = 0;
      }
      this.onSpeakingBoundary?.(false, radioFilter);
      this.onStateChange({ status: 'idle', level: 0, error: null });
    };

    source.start();
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
