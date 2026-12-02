/**
 * 确定性种子 RNG（xmur3 字符串哈希 + mulberry32）
 * 全程不使用 Math.random()
 */
export function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

export function mulberry32Next(state: number): { value: number; nextState: number } {
  const nextState = (state + 0x6d2b79f5) >>> 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

export class SeededRng {
  private state: number;

  constructor(initialState: number) {
    this.state = initialState >>> 0;
  }

  rng(): number {
    const res = mulberry32Next(this.state);
    this.state = res.nextState;
    return res.value;
  }

  chance(p: number): boolean {
    return this.rng() < p;
  }

  getState(): number {
    return this.state >>> 0;
  }

  /** Fisher–Yates（原地打乱并返回） */
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}

export function generateRandomSeedString(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return String((buf[0] % 900000) + 100000);
  }
  return String((Date.now() % 900000) + 100000);
}
