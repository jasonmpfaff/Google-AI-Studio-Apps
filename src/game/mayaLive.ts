export type MayaLiveConnectionState = 'disconnected' | 'connecting' | 'live' | 'error';

export interface MayaLiveState {
  connection: MayaLiveConnectionState;
  micActive: boolean;
  micPermissionError: string | null;
  mayaSpeaking: boolean;
  mayaLevel: number; // 0..1 live output amplitude
  userLevel: number; // 0..1 live mic input amplitude
  liveCaption: string; // current spoken subtitle line (cleared on new turn)
  error: string | null;
}

export interface MayaLiveContext {
  phase: string;
  aircraftName: string;
  wantedLevel: number;
  weather: string;
  bond: number;
  cash: number;
}

export interface MayaToolEvent {
  name: string;
  args: Record<string, unknown>;
}

function float32ToBase64Pcm16(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(len / 2);
  const float32 = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export class MayaLiveClient {
  private ws: WebSocket | null = null;
  private outCtx: AudioContext | null = null;
  private outAnalyser: AnalyserNode | null = null;
  private outGain: GainNode | null = null;
  private outMeterData: Uint8Array<ArrayBuffer> | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;

  private inCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  private meterRaf = 0;
  private muted = false;
  private radioMode = false;
  private state: MayaLiveState = {
    connection: 'disconnected',
    micActive: false,
    micPermissionError: null,
    mayaSpeaking: false,
    mayaLevel: 0,
    userLevel: 0,
    liveCaption: '',
    error: null,
  };
  private turnCompleteFlag = false;

  private onState: (state: MayaLiveState) => void;
  private onTool: (tool: MayaToolEvent) => void;
  private onSpeakingChange?: (speaking: boolean, radioMode: boolean) => void;

  constructor(
    onState: (state: MayaLiveState) => void,
    onTool: (tool: MayaToolEvent) => void,
    onSpeakingChange?: (speaking: boolean, radioMode: boolean) => void,
  ) {
    this.onState = onState;
    this.onTool = onTool;
    this.onSpeakingChange = onSpeakingChange;
  }

  private emit(patch: Partial<MayaLiveState>): void {
    const prevSpeaking = this.state.mayaSpeaking;
    this.state = { ...this.state, ...patch };
    if (prevSpeaking !== this.state.mayaSpeaking) {
      this.onSpeakingChange?.(this.state.mayaSpeaking, this.radioMode);
    }
    this.onState(this.state);
  }

  /** Call synchronously inside a click/key gesture so browser audio output is never blocked */
  public unlockAudio(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.outCtx) {
      try {
        // Dedicated 24kHz AudioContext matches Gemini Live native output sample rate
        const ctx = new AudioCtx({ sampleRate: 24000 });
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const gain = ctx.createGain();
        gain.gain.value = this.muted ? 0 : 1.0;

        analyser.connect(gain);
        gain.connect(ctx.destination);

        this.outCtx = ctx;
        this.outAnalyser = analyser;
        this.outGain = gain;
        this.outMeterData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      } catch {
        // fallback if sampleRate option rejected
        const ctx = new AudioCtx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const gain = ctx.createGain();
        gain.gain.value = this.muted ? 0 : 1.0;
        analyser.connect(gain);
        gain.connect(ctx.destination);
        this.outCtx = ctx;
        this.outAnalyser = analyser;
        this.outGain = gain;
        this.outMeterData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      }
    }

    if (this.outCtx && this.outCtx.state === 'suspended') {
      void this.outCtx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.outGain && this.outCtx) {
      this.outGain.gain.setTargetAtTime(muted ? 0 : 1.0, this.outCtx.currentTime, 0.03);
    }
  }

  public isConnected(): boolean {
    return this.ws !== null && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING);
  }

  public async connect(opts: {
    context: MayaLiveContext;
    openingPrompt: string;
    radioMode: boolean;
    autoStartMic?: boolean;
  }): Promise<void> {
    this.disconnect();
    this.unlockAudio();
    this.radioMode = opts.radioMode;
    this.turnCompleteFlag = false;

    this.emit({
      connection: 'connecting',
      error: null,
      micPermissionError: null,
      liveCaption: '',
      mayaSpeaking: false,
      mayaLevel: 0,
      userLevel: 0,
    });

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/maya-live`);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      ws.send(
        JSON.stringify({
          type: 'init',
          context: opts.context,
          text: opts.openingPrompt,
        }),
      );
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        message?: string;
        name?: string;
        args?: Record<string, unknown>;
      };
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }

      if (msg.type === 'ready') {
        this.emit({ connection: 'live', error: null });
        this.startMeterLoop();
        if (opts.autoStartMic !== false) {
          void this.enableMic();
        }
      } else if (msg.type === 'audio' && msg.data) {
        this.enqueuePcm24k(msg.data);
      } else if (msg.type === 'output_transcript' && msg.text) {
        const nextCaption = this.turnCompleteFlag
          ? msg.text
          : `${this.state.liveCaption}${msg.text}`;
        this.turnCompleteFlag = false;
        this.emit({ liveCaption: nextCaption.trimStart() });
      } else if (msg.type === 'turn_complete') {
        this.turnCompleteFlag = true;
      } else if (msg.type === 'interrupted') {
        this.flushAudioQueue();
        this.turnCompleteFlag = true;
      } else if (msg.type === 'tool' && msg.name) {
        this.onTool({ name: msg.name, args: msg.args ?? {} });
      } else if (msg.type === 'error') {
        this.emit({
          connection: 'error',
          error: msg.message ?? 'Live voice channel unavailable.',
        });
      } else if (msg.type === 'closed') {
        if (this.ws === ws) {
          this.stopMic();
          this.emit({ connection: 'disconnected', mayaSpeaking: false, mayaLevel: 0 });
        }
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      this.emit({
        connection: 'error',
        error: 'Could not connect to Maya live voice channel.',
      });
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopMic();
      this.flushAudioQueue();
      if (this.state.connection !== 'error') {
        this.emit({ connection: 'disconnected', mayaSpeaking: false, mayaLevel: 0 });
      }
    };
  }

  public sendCue(text: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.flushAudioQueue();
    this.turnCompleteFlag = true;
    this.ws.send(JSON.stringify({ type: 'prompt', text }));
  }

  public async enableMic(): Promise<boolean> {
    if (this.state.micActive) return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.emit({
        micActive: false,
        micPermissionError: 'Microphone unavailable in this browser.',
      });
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      let inCtx: AudioContext;
      try {
        inCtx = new AudioCtx({ sampleRate: 16000 });
      } catch {
        inCtx = new AudioCtx();
      }
      if (inCtx.state === 'suspended') {
        await inCtx.resume();
      }

      const source = inCtx.createMediaStreamSource(stream);
      const processor = inCtx.createScriptProcessor(4096, 1, 1);

      // Mute local monitor sink so user doesn't hear echo
      const silentGain = inCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inCtx.destination);

      const targetRate = 16000;
      const actualRate = inCtx.sampleRate;

      processor.onaudioprocess = (e) => {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.state.micActive) return;
        const input = e.inputBuffer.getChannelData(0);

        // Compute RMS amplitude for live user mic visualizer
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) {
          sumSq += input[i] * input[i];
        }
        const rms = Math.sqrt(sumSq / input.length);
        const userLevel = Math.min(1, rms * 6.0);
        if (Math.abs(userLevel - this.state.userLevel) > 0.03) {
          this.state = { ...this.state, userLevel };
          this.onState(this.state);
        }

        // Resample to 16kHz if browser forced 44.1/48kHz
        let pcmFloat = input;
        if (Math.abs(actualRate - targetRate) > 100) {
          const ratio = actualRate / targetRate;
          const outLen = Math.floor(input.length / ratio);
          const down = new Float32Array(outLen);
          for (let i = 0; i < outLen; i++) {
            down[i] = input[Math.floor(i * ratio)];
          }
          pcmFloat = down;
        }

        const base64 = float32ToBase64Pcm16(pcmFloat);
        this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
      };

      this.mediaStream = stream;
      this.inCtx = inCtx;
      this.micSource = source;
      this.processor = processor;

      this.emit({ micActive: true, micPermissionError: null });
      return true;
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone access blocked — allow mic in browser or use quick triggers below.'
          : 'Could not access microphone.';
      this.emit({ micActive: false, micPermissionError: msg });
      return false;
    }
  }

  public stopMic(): void {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.inCtx) {
      void this.inCtx.close();
      this.inCtx = null;
    }
    if (this.state.micActive || this.state.userLevel > 0) {
      this.emit({ micActive: false, userLevel: 0 });
    }
  }

  public async toggleMic(): Promise<void> {
    if (this.state.micActive) {
      this.stopMic();
    } else {
      await this.enableMic();
    }
  }

  private enqueuePcm24k(base64Pcm: string): void {
    this.unlockAudio();
    const ctx = this.outCtx;
    const analyser = this.outAnalyser;
    if (!ctx || !analyser) return;

    const float32 = base64Pcm16ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(analyser);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    if (!this.state.mayaSpeaking) {
      this.emit({ mayaSpeaking: true });
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.emit({ mayaSpeaking: false, mayaLevel: 0 });
      }
    };

    source.start(startAt);
  }

  private flushAudioQueue(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.outCtx) {
      this.nextStartTime = this.outCtx.currentTime;
    } else {
      this.nextStartTime = 0;
    }
    if (this.state.mayaSpeaking) {
      this.emit({ mayaSpeaking: false, mayaLevel: 0 });
    }
  }

  private startMeterLoop(): void {
    if (this.meterRaf) cancelAnimationFrame(this.meterRaf);
    const loop = () => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        this.meterRaf = 0;
        return;
      }
      if (this.state.mayaSpeaking && this.outAnalyser && this.outMeterData) {
        this.outAnalyser.getByteTimeDomainData(this.outMeterData);
        let sumSq = 0;
        for (let i = 0; i < this.outMeterData.length; i++) {
          const v = (this.outMeterData[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / this.outMeterData.length);
        const level = Math.min(1, rms * 4.5);
        if (Math.abs(level - this.state.mayaLevel) > 0.025) {
          this.state = { ...this.state, mayaLevel: level };
          this.onState(this.state);
        }
      }
      this.meterRaf = requestAnimationFrame(loop);
    };
    this.meterRaf = requestAnimationFrame(loop);
  }

  public disconnect(): void {
    if (this.meterRaf) {
      cancelAnimationFrame(this.meterRaf);
      this.meterRaf = 0;
    }
    this.stopMic();
    this.flushAudioQueue();
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    if (this.state.connection !== 'disconnected') {
      this.emit({
        connection: 'disconnected',
        mayaSpeaking: false,
        mayaLevel: 0,
        userLevel: 0,
        liveCaption: '',
      });
    }
  }

  public dispose(): void {
    this.disconnect();
    if (this.outCtx) {
      void this.outCtx.close();
      this.outCtx = null;
    }
  }
}
