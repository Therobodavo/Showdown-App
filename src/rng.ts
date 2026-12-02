// The only source of randomness in the app. A box is a pure function of its seed,
// which is what makes the URL reproducible on someone else's device.

export interface Rng {
  /** [0, 1) */
  next(): number;
  /** 1..n inclusive, like Lua's math.random(n). */
  int(n: number): number;
}

export function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed: string): Rng {
  const next = mulberry32(hashSeed(seed));
  return {
    next,
    int(n: number) {
      return Math.floor(next() * n) + 1;
    },
  };
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Short human-typeable seed, e.g. "k7f2x9". */
export function randomSeed(length = 6): string {
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[values[i] % ALPHABET.length];
  return out;
}
