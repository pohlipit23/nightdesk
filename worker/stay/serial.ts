// A promise-chain lock. Durable Object input gates do not hold across an outgoing fetch, so this is what keeps one
// partner call at a time per stay (R06.1.5): each run starts only after the previous one settled, success or failure.
export interface Serial {
  run<T>(fn: () => T | Promise<T>): Promise<T>;
}

export function createSerial(): Serial {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    run<T>(fn: () => T | Promise<T>): Promise<T> {
      const next = tail.then(() => fn());
      // A failed run must not block the queue, and its rejection belongs to its caller only.
      tail = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
  };
}
