/** Small seeded random generator. The state stores one integer and advances it. */
export function nextRandom(holder: { rng: number }): number {
  holder.rng = (holder.rng + 0x6d2b79f5) | 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randomInt(holder: { rng: number }, maxExclusive: number): number {
  return Math.floor(nextRandom(holder) * maxExclusive);
}

export function randomPick<T>(holder: { rng: number }, list: readonly T[]): T {
  return list[randomInt(holder, list.length)];
}
