export interface TestClock {
  now(): number;
  advance(ms: number): void;
  set(ms: number): void;
}

export function createClock(start = Date.UTC(2026, 10, 20)): TestClock {
  let t = start;
  return {
    now: () => t,
    advance(ms) {
      t += ms;
    },
    set(ms) {
      t = ms;
    },
  };
}

export interface TestSleep {
  (ms: number): Promise<void>;
  calls: number[];
}

// Resolves immediately, advances the clock when given one, and records each requested delay.
export function createSleep(clock?: TestClock): TestSleep {
  const calls: number[] = [];
  const sleep = ((ms: number) => {
    calls.push(ms);
    clock?.advance(ms);
    return Promise.resolve();
  }) as TestSleep;
  sleep.calls = calls;
  return sleep;
}

export function createIdGenerator(prefix = "test-id"): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

export interface FakeTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
  advance(ms: number): void;
  pending(): number;
}

// Manual timers on a test clock. advance() runs due callbacks in order and moves the clock to each due time.
export function createFakeTimers(clock: TestClock): FakeTimers {
  let nextId = 1;
  const tasks = new Map<number, { at: number; fn: () => void }>();
  return {
    set(fn, ms) {
      const id = nextId++;
      tasks.set(id, { at: clock.now() + ms, fn });
      return id;
    },
    clear(handle) {
      tasks.delete(handle as number);
    },
    advance(ms) {
      const target = clock.now() + ms;
      for (;;) {
        let dueId: number | undefined;
        let dueAt = Infinity;
        for (const [id, t] of tasks) {
          if (t.at <= target && t.at < dueAt) {
            dueAt = t.at;
            dueId = id;
          }
        }
        if (dueId === undefined) break;
        const task = tasks.get(dueId);
        tasks.delete(dueId);
        if (dueAt > clock.now()) clock.set(dueAt);
        task?.fn();
      }
      clock.set(target);
    },
    pending: () => tasks.size,
  };
}

export async function flushMicrotasks(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}
