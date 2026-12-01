export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike | AudioParamLike): unknown;
  disconnect(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface SourceNodeLike extends AudioNodeLike {
  start(when?: number): void;
  stop(when?: number): void;
  onended: (() => void) | null;
}

export interface OscillatorNodeLike extends SourceNodeLike {
  type: string;
  frequency: AudioParamLike;
  detune: AudioParamLike;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface BufferSourceNodeLike extends SourceNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly destination: AudioNodeLike;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): BufferSourceNodeLike;
  /** iOS also reports "interrupted" (a call, Siri, the app in the background); like "suspended", it is recoverable. */
  readonly state?: "running" | "suspended" | "closed" | "interrupted";
  resume(): Promise<void>;
  suspend(): Promise<void>;
}
