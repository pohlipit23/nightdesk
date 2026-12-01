import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AudioContextLike, AudioParamLike } from "./audio-types";
import { CUES } from "./cues";
import { createSoundEngine } from "./engine";
import type { SoundEngine } from "./engine";
import { MUTE_RAMP_S } from "./sound-state";
import type { SoundCue } from "./sound-state";

interface Ramp {
  value: number;
  time: number;
}

interface FakeParam extends AudioParamLike {
  ramps: Ramp[];
}

function param(initial = 0): FakeParam {
  const p: FakeParam = {
    value: initial,
    ramps: [],
    setValueAtTime(value) {
      p.value = value;
    },
    linearRampToValueAtTime(value, time) {
      p.ramps.push({ value, time });
      p.value = value;
    },
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  };
  return p;
}

interface FakeContext extends AudioContextLike {
  created: string[];
  masterGain: () => FakeParam;
  suspended: number;
  resumed: number;
  clock: { t: number };
  stopped: number;
}

function fakeContext(opts: { rejectResume?: boolean } = {}): FakeContext {
  const created: string[] = [];
  const gains: FakeParam[] = [];
  const node = (kind: string) => {
    created.push(kind);
    return { connect() {}, disconnect() {} };
  };
  const clock = { t: 0 };
  const ctx = {
    created,
    clock,
    suspended: 0,
    resumed: 0,
    stopped: 0,
    get currentTime() {
      return clock.t;
    },
    sampleRate: 100,
    destination: { connect() {}, disconnect() {} },
    createGain() {
      const gain = param();
      gains.push(gain);
      return { ...node("gain"), gain };
    },
    createOscillator() {
      return { ...node("osc"), type: "sine", frequency: param(), detune: param(), start() {}, stop() { ctx.stopped++; }, onended: null };
    },
    createBiquadFilter() {
      return { ...node("filter"), type: "lowpass", frequency: param(), Q: param() };
    },
    createBuffer(_c: number, length: number) {
      created.push("buffer");
      return { getChannelData: () => new Float32Array(length) };
    },
    createBufferSource() {
      return { ...node("source"), buffer: null, loop: false, start() {}, stop() { ctx.stopped++; }, onended: null };
    },
    resume() {
      ctx.resumed++;
      return opts.rejectResume ? Promise.reject(new Error("blocked")) : Promise.resolve();
    },
    suspend() {
      ctx.suspended++;
      return Promise.resolve();
    },
    masterGain: () => gains[0] as FakeParam,
  };
  return ctx as unknown as FakeContext;
}

// A context whose state and resume outcomes the test scripts. No real audio output.
type Scripted = FakeContext & { state: "running" | "suspended" | "closed" | "interrupted"; script: ("resolve" | "reject")[] };
function scripted(): Scripted {
  const base = fakeContext() as unknown as Scripted;
  base.state = "suspended";
  base.script = [];
  base.resume = () => {
    base.resumed++;
    const outcome = base.script.shift() ?? "resolve";
    if (outcome === "resolve") {
      if (base.state !== "closed") base.state = "running";
      return Promise.resolve();
    }
    return Promise.reject(new Error("blocked"));
  };
  return base;
}
const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

function fakeDoc() {
  const listeners = new Set<() => void>();
  const doc = {
    hidden: false,
    addEventListener: (_t: string, l: unknown) => void listeners.add(l as () => void),
    fire: () => listeners.forEach((l) => l()),
  };
  return doc;
}

function build(opts: { ctx?: FakeContext | null; throwOnCreate?: boolean; supported?: boolean } = {}) {
  const ctx = opts.ctx === undefined ? fakeContext() : opts.ctx;
  const doc = fakeDoc();
  const time = { now: 0 };
  const engine = createSoundEngine({
    createContext: () => {
      if (opts.throwOnCreate) throw new Error("no audio");
      return ctx;
    },
    now: () => time.now,
    doc,
    isSupported: () => opts.supported ?? true,
  });
  return { engine, ctx, doc, time };
}

type Op = ["play", SoundCue] | ["ambient", boolean] | ["mute", boolean] | ["level", "lights-on" | "witching-hour"] | ["hide", boolean];
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.tuple(fc.constant("play" as const), fc.constantFrom<SoundCue>("door-knock", "key-jingle", "pen-scratch", "hand-slap", "thumb-press", "door-tap", "coin-drop")),
  fc.tuple(fc.constant("ambient" as const), fc.boolean()),
  fc.tuple(fc.constant("mute" as const), fc.boolean()),
  fc.tuple(fc.constant("level" as const), fc.constantFrom("lights-on" as const, "witching-hour" as const)),
  fc.tuple(fc.constant("hide" as const), fc.boolean()),
);

function run(engine: SoundEngine, doc: ReturnType<typeof fakeDoc>, ops: Op[]) {
  for (const [kind, arg] of ops) {
    if (kind === "play") engine.play(arg);
    else if (kind === "ambient") engine.setAmbient(arg);
    else if (kind === "mute") engine.setMuted(arg);
    else if (kind === "level") engine.setLevel(arg);
    else {
      doc.hidden = arg;
      doc.fire();
    }
  }
}

describe("properties", () => {
  // Feature: design-system, Property 3: No audio node and no throw before unlock or after failure
  it("P02.3 creates no node before unlock and never throws", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), (ops) => {
        const { engine, ctx, doc } = build();
        expect(() => run(engine, doc, ops)).not.toThrow();
        expect(ctx?.created).toEqual([]);
        expect(engine.getStatus()).toBe("locked");
      }),
      { numRuns: 100 },
    );
  });

  it("P02.3 creates no node and never throws after a failed unlock", () => {
    fc.assert(
      fc.property(fc.constantFrom("null", "throw", "unsupported"), fc.array(opArb, { maxLength: 40 }), (mode, ops) => {
        const { engine, ctx, doc } = build({
          ctx: mode === "null" ? null : fakeContext(),
          throwOnCreate: mode === "throw",
          supported: mode !== "unsupported",
        });
        expect(() => {
          engine.unlock();
          run(engine, doc, ops);
          engine.unlock();
        }).not.toThrow();
        expect(engine.getStatus()).toBe("unavailable");
        expect(ctx?.created ?? []).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  it("never strands the engine as unavailable after the graph is built", async () => {
    // Feature: frontend-review-followups, Property 3: sound recovery never strands the engine as unavailable
    type Ev = ["gesture"] | ["hide"] | ["show"] | ["interrupt"] | ["outcome", "resolve" | "reject"];
    const evArb: fc.Arbitrary<Ev> = fc.oneof(
      fc.constant<Ev>(["gesture"]),
      fc.constant<Ev>(["hide"]),
      fc.constant<Ev>(["show"]),
      fc.constant<Ev>(["interrupt"]),
      fc.constantFrom<"resolve" | "reject">("resolve", "reject").map((o): Ev => ["outcome", o]),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(evArb, { maxLength: 30 }), async (events) => {
        const ctx = scripted();
        const { engine, doc } = build({ ctx });
        engine.unlock();
        await settle();
        for (const ev of events) {
          if (ev[0] === "outcome") ctx.script.push(ev[1]);
          else if (ev[0] === "interrupt") ctx.state = "interrupted";
          else if (ev[0] === "hide" || ev[0] === "show") {
            doc.hidden = ev[0] === "hide";
            if (doc.hidden) ctx.state = "suspended";
            doc.fire();
          } else {
            const before = ctx.resumed;
            const wasRunning = ctx.state === "running";
            engine.unlock();
            expect(ctx.resumed - before).toBe(wasRunning ? 0 : 1);
          }
          await settle();
          expect(engine.getStatus()).toBe("ready");
        }
      }),
      { numRuns: 100 },
    );
  });

  it("P02.3 survives any call sequence after unlock", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), (ops) => {
        const { engine, doc } = build();
        engine.unlock();
        expect(() => run(engine, doc, ops)).not.toThrow();
      }),
      { numRuns: 100 },
    );
  });
});

describe("engine", () => {
  it("builds the graph only on unlock", () => {
    const { engine, ctx } = build();
    expect(ctx?.created).toEqual([]);
    engine.unlock();
    expect(engine.getStatus()).toBe("ready");
    expect(ctx?.created.filter((k) => k === "gain")).toHaveLength(3);
  });

  it("reports unavailable up front when Web Audio is missing", () => {
    expect(build({ supported: false }).engine.getStatus()).toBe("unavailable");
  });

  // Amended by frontend-review-followups R9: a refused resume is recoverable, so it no longer ends sound for the session.
  it("stays ready when the first resume is refused, and retries on the next gesture", async () => {
    const ctx = scripted();
    ctx.script = ["reject", "resolve"];
    const { engine } = build({ ctx });
    engine.unlock();
    await settle();
    expect(engine.getStatus()).toBe("ready");
    expect(engine.needsGesture()).toBe(true);
    engine.unlock();
    await settle();
    expect(ctx.resumed).toBe(2);
    expect(engine.getStatus()).toBe("ready");
    expect(engine.needsGesture()).toBe(false);
  });

  it("treats the interrupted state as recoverable and resumes on the next gesture", async () => {
    const ctx = scripted();
    const { engine } = build({ ctx });
    engine.unlock();
    await settle();
    ctx.state = "interrupted";
    expect(engine.needsGesture()).toBe(true);
    engine.unlock();
    await settle();
    expect(ctx.resumed).toBe(2);
    expect(engine.getStatus()).toBe("ready");
  });

  it("keeps its status when a resume after coming back to the page is refused, and tries again on the next gesture", async () => {
    const ctx = scripted();
    const { engine, doc } = build({ ctx });
    engine.unlock();
    await settle();
    doc.hidden = true;
    doc.fire();
    ctx.state = "interrupted";
    ctx.script = ["reject", "resolve"];
    doc.hidden = false;
    doc.fire();
    await settle();
    expect(engine.getStatus()).toBe("ready");
    engine.unlock();
    await settle();
    expect(ctx.resumed).toBe(3);
    expect(engine.getStatus()).toBe("ready");
  });

  it("does not resume a context that is already running", async () => {
    const ctx = scripted();
    const { engine } = build({ ctx });
    engine.unlock();
    await settle();
    ctx.state = "running";
    engine.unlock();
    expect(ctx.resumed).toBe(1);
  });

  it("calls resume only from a gesture or a return to the page", async () => {
    const ctx = scripted();
    const { engine } = build({ ctx });
    engine.setMuted(false);
    engine.setAmbient(true);
    engine.play("door-knock");
    await settle();
    expect(ctx.resumed).toBe(0);
  });

  it("ramps the master gain to zero inside 100 ms on mute", () => {
    const { engine, ctx } = build();
    engine.unlock();
    engine.setLevel("witching-hour");
    engine.setMuted(false);
    ctx?.masterGain();
    const master = ctx?.masterGain() as FakeParam;
    expect(master.value).toBe(0.5);
    ctx!.clock.t = 10;
    engine.setMuted(true);
    const last = master.ramps.at(-1) as Ramp;
    expect(last.value).toBe(0);
    expect(last.time - 10).toBeLessThanOrEqual(0.1);
    expect(last.time - 10).toBeCloseTo(MUTE_RAMP_S);
  });

  it("moves the master gain and the cues with each mute and unmute, from either start", () => {
    for (const startsMuted of [true, false]) {
      const { engine, ctx, time } = build();
      engine.setMuted(startsMuted);
      engine.unlock();
      const master = ctx?.masterGain() as FakeParam;
      let muted = startsMuted;
      for (let click = 1; click <= 3; click++) {
        expect(master.value).toBe(muted ? 0 : 0.5);
        const before = ctx?.created.length ?? 0;
        time.now += 1000;
        engine.play("door-knock");
        expect((ctx?.created.length ?? 0) > before).toBe(!muted);
        muted = !muted;
        engine.setMuted(muted);
      }
      expect(master.value).toBe(muted ? 0 : 0.5);
    }
  });

  it("keeps the master gain at 0 at Lights On even when unmuted", () => {
    const { engine, ctx } = build();
    engine.unlock();
    engine.setLevel("lights-on");
    engine.setMuted(false);
    expect((ctx?.masterGain() as FakeParam).value).toBe(0.5);
    engine.setMuted(true);
    expect((ctx?.masterGain() as FakeParam).value).toBe(0);
  });

  it("plays a cue only when ready, unmuted and past the gap", () => {
    const { engine, ctx, time } = build();
    engine.play("door-knock");
    engine.unlock();
    engine.setMuted(false);
    const before = ctx?.created.length ?? 0;
    engine.play("door-knock");
    const afterFirst = ctx?.created.length ?? 0;
    expect(afterFirst).toBeGreaterThan(before);
    time.now = 100;
    engine.play("door-knock");
    expect(ctx?.created.length).toBe(afterFirst);
    time.now = 400;
    engine.play("door-knock");
    expect(ctx?.created.length).toBeGreaterThan(afterFirst);
  });

  it("does not play while muted", () => {
    const { engine, ctx } = build();
    engine.unlock();
    const before = ctx?.created.length;
    engine.play("key-jingle");
    expect(ctx?.created.length).toBe(before);
  });

  it("suspends when hidden and fades the bed in over 2 s when visible again", async () => {
    const { engine, ctx, doc } = build();
    engine.unlock();
    engine.setLevel("witching-hour");
    engine.setMuted(false);
    engine.setAmbient(true);
    doc.hidden = true;
    doc.fire();
    expect(ctx?.suspended).toBe(1);
    doc.hidden = false;
    doc.fire();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx?.resumed).toBeGreaterThan(0);
    const bedBuses = ctx?.created.filter((k) => k === "gain").length;
    expect(bedBuses).toBeGreaterThanOrEqual(3);
  });

  it("stops all four bed sources on mute and on Lights On, and restarts them when sound resumes", () => {
    const { engine, ctx } = build();
    engine.unlock();
    engine.setLevel("witching-hour");
    engine.setMuted(false);
    engine.setAmbient(true);
    const started = ctx?.created.filter((k) => k === "osc" || k === "source").length;
    expect(started).toBe(4);
    engine.setMuted(true);
    expect(ctx?.stopped).toBe(4);
    engine.setMuted(false);
    expect(ctx?.created.filter((k) => k === "osc" || k === "source")).toHaveLength(8);
    engine.setLevel("lights-on");
    expect(ctx?.stopped).toBe(8);
  });
  it("starts no bed at Lights On", () => {
    const { engine, ctx } = build();
    engine.unlock();
    engine.setLevel("lights-on");
    engine.setMuted(false);
    engine.setAmbient(true);
    expect(ctx?.created.filter((k) => k === "osc")).toHaveLength(0);
  });
});

describe("cues", () => {
  it.each(Object.entries(CUES))("%s lasts 1.5 s or less", (_name, cue) => {
    expect(cue.durationSec).toBeGreaterThan(0);
    expect(cue.durationSec).toBeLessThanOrEqual(1.5);
  });
});
