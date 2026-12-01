import { DEFAULT_FRIGHT_LEVEL } from "../theme/tokens";
import type { FrightLevel } from "../theme/tokens";
import { profileOf } from "../theme/fright";
import type { AudioContextLike, GainNodeLike, SourceNodeLike } from "./audio-types";
import { CUES, noiseBuffer } from "./cues";
import { BED_FADE_IN_S, CUE_MIN_GAP_MS, MUTE_RAMP_S, createCueGate, effectiveGains } from "./sound-state";
import type { SoundCue } from "./sound-state";

export type EngineStatus = "locked" | "ready" | "unavailable";

export interface SoundEngine {
  unlock(): void;
  play(cue: SoundCue): void;
  setAmbient(on: boolean): void;
  setMuted(muted: boolean): void;
  setLevel(level: FrightLevel): void;
  getStatus(): EngineStatus;
  /** True while the context is built but not running, so the next gesture should call unlock() again to resume it. */
  needsGesture(): boolean;
  subscribe(listener: () => void): () => void;
}

export interface EngineDeps {
  createContext: () => AudioContextLike | null;
  now: () => number;
  doc: Pick<Document, "hidden" | "addEventListener">;
  isSupported?: () => boolean;
}

interface Graph {
  ctx: AudioContextLike;
  master: GainNodeLike;
  cueBus: GainNodeLike;
  bedBus: GainNodeLike;
  bed: SourceNodeLike[] | null;
}

export function createSoundEngine(deps: EngineDeps): SoundEngine {
  const gate = createCueGate(CUE_MIN_GAP_MS);
  const listeners = new Set<() => void>();
  let status: EngineStatus = deps.isSupported && !deps.isSupported() ? "unavailable" : "locked";
  let graph: Graph | null = null;
  let muted = true;
  let level: FrightLevel = DEFAULT_FRIGHT_LEVEL;
  let ambient = false;
  let hidden = false;

  const emit = () => {
    for (const listener of [...listeners]) listener();
  };

  const fail = () => {
    status = "unavailable";
    graph = null;
    emit();
  };

  const guard = (fn: () => void) => {
    try {
      fn();
    } catch {
      fail();
    }
  };

  // A resume can be refused (iOS after the app was in the background, a missing gesture). That never ends sound for the
  // session: the status stays as it was and the next gesture or return to the page tries again. Only a context that
  // cannot be built, or no Web Audio at all, is unavailable.
  const tryResume = () => {
    const current = graph;
    if (!current || status !== "ready" || current.ctx.state === "running") return;
    void Promise.resolve(current.ctx.resume()).then(
      () => {
        if (graph !== current) return;
        guard(() => syncBed());
        emit();
      },
      () => {
        if (graph === current) emit();
      },
    );
  };
  const bedTarget = () => {
    const g = effectiveGains(level, !muted);
    return g.master > 0 ? profileOf(level).bedGain : 0;
  };

  const applyGains = (rampSec: number) => {
    if (!graph) return;
    const { ctx, master, cueBus, bedBus } = graph;
    const g = effectiveGains(level, !muted);
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(g.master, now + (g.master === 0 ? MUTE_RAMP_S : rampSec));
    cueBus.gain.setValueAtTime(profileOf(level).cueGain, now);
    bedBus.gain.cancelScheduledValues(now);
    bedBus.gain.setValueAtTime(bedBus.gain.value, now);
    bedBus.gain.linearRampToValueAtTime(hidden || !ambient ? 0 : bedTarget(), now + rampSec);
  };

  const startBed = () => {
    if (!graph || graph.bed) return;
    const { ctx, bedBus } = graph;
    const low = ctx.createOscillator();
    const detuned = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const pad = ctx.createGain();
    const noise = ctx.createBufferSource();
    const lowpass = ctx.createBiquadFilter();
    low.type = "sine";
    detuned.type = "sine";
    lfo.type = "sine";
    low.frequency.value = 55;
    detuned.frequency.value = 55.7;
    lfo.frequency.value = 0.1;
    lfoGain.gain.value = 0.15;
    pad.gain.value = 0.6;
    noise.buffer = noiseBuffer(ctx, 2);
    noise.loop = true;
    lowpass.type = "lowpass";
    lowpass.frequency.value = 280;
    low.connect(pad);
    detuned.connect(pad);
    noise.connect(lowpass);
    lowpass.connect(pad);
    lfo.connect(lfoGain);
    lfoGain.connect(pad.gain);
    pad.connect(bedBus);
    for (const source of [low, detuned, lfo, noise]) source.start();
    graph.bed = [low, detuned, lfo, noise];
  };

  const stopBed = () => {
    if (!graph?.bed) return;
    const now = graph.ctx.currentTime;
    for (const source of graph.bed) source.stop(now + 0.1);
    graph.bed = null;
  };

  const syncBed = () => {
    if (!graph) return;
    // Gain alone leaves the four sources running: muted, Lights On and ambient off stop them.
    const silent = !ambient || muted || level === "lights-on";
    if (!silent && !hidden) startBed();
    if (silent) stopBed();
    const now = graph.ctx.currentTime;
    graph.bedBus.gain.cancelScheduledValues(now);
    graph.bedBus.gain.setValueAtTime(graph.bedBus.gain.value, now);
    graph.bedBus.gain.linearRampToValueAtTime(hidden || !ambient ? 0 : bedTarget(), now + BED_FADE_IN_S);
  };

  const onVisibility = () => {
    hidden = deps.doc.hidden;
    if (status !== "ready" || !graph) return;
    guard(() => {
      const current = graph;
      if (!current) return;
      if (hidden) {
        const now = current.ctx.currentTime;
        current.bedBus.gain.cancelScheduledValues(now);
        current.bedBus.gain.setValueAtTime(current.bedBus.gain.value, now);
        current.bedBus.gain.linearRampToValueAtTime(0, now + MUTE_RAMP_S);
        void current.ctx.suspend().catch(() => {});
      } else {
        current.bedBus.gain.setValueAtTime(0, current.ctx.currentTime);
        tryResume();
      }
    });
  };
  deps.doc.addEventListener("visibilitychange", onVisibility);

  return {
    unlock() {
      if (status === "ready") return tryResume();
      if (status !== "locked") return;
      try {
        const ctx = deps.createContext();
        if (!ctx) return fail();
        const master = ctx.createGain();
        const cueBus = ctx.createGain();
        const bedBus = ctx.createGain();
        master.gain.value = 0;
        cueBus.gain.value = 0;
        bedBus.gain.value = 0;
        cueBus.connect(master);
        bedBus.connect(master);
        master.connect(ctx.destination);
        graph = { ctx, master, cueBus, bedBus, bed: null };
        status = "ready";
        hidden = deps.doc.hidden;
        applyGains(0);
        syncBed();
        emit();
        tryResume();
      } catch {
        fail();
      }
    },
    play(cue) {
      if (status !== "ready" || !graph || muted || hidden) return;
      if (!gate.allow(cue, deps.now())) return;
      guard(() => {
        const current = graph;
        if (!current) return;
        CUES[cue].start(current.ctx, current.cueBus, current.ctx.currentTime);
      });
    },
    setAmbient(on) {
      ambient = on;
      if (status === "ready") guard(syncBed);
    },
    setMuted(next) {
      muted = next;
      if (status === "ready") guard(() => (applyGains(0.05), syncBed()));
    },
    setLevel(next) {
      level = next;
      if (status === "ready") guard(() => (applyGains(0.05), syncBed()));
    },
    getStatus: () => status,
    needsGesture: () => status === "ready" && graph !== null && graph.ctx.state !== undefined && graph.ctx.state !== "running",
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

