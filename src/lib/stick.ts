/**
 * The tally stick: an amount as notches. The widest stands for $10,000, then $1,000, $100 and $10.
 * It is a picture beside the price, never instead of it.
 */
export const SIZES = [{ cents: 1_000_000, width: 44 }, { cents: 100_000, width: 25 }, { cents: 10_000, width: 13 }, { cents: 1_000, width: 6 }] as const;
export type Notch = { key: string; x: number; width: number; size: number };

/** Lays the notches out from the left. When they need more than `room`, they all get narrower together. */
export function notches(cents: number, room: number): Notch[] {
  const found: { size: number; index: number }[] = [];
  let rest = Math.max(0, Math.min(cents, 9_999_999));
  SIZES.forEach((size, at) => {
    for (let index = 0; index < Math.floor(rest / size.cents); index++) found.push({ size: at, index });
    rest %= size.cents;
  });
  const gap = (size: number, next: number | undefined) => (next === undefined ? 0 : next === size ? [16, 12, 10, 8][size] : 24);
  const need = found.reduce((sum, { size }, at) => sum + SIZES[size].width + gap(size, found[at + 1]?.size), 0);
  const scale = Math.min(1, room / Math.max(need, 1));
  let x = 0;
  return found.map(({ size, index }, at) => {
    const notch = { key: `${size}-${index}`, x: x * scale, width: SIZES[size].width * scale, size };
    x += SIZES[size].width + gap(size, found[at + 1]?.size);
    return notch;
  });
}

/** The words for people who don't see the picture. */
export function notchWords(cents: number): string {
  const names = ["ten thousand", "thousand", "hundred", "ten"];
  return SIZES.map((size, at) => [Math.floor((at ? cents % SIZES[at - 1].cents : cents) / size.cents), names[at]] as const).filter(([count]) => count).map(([count, name]) => `${count} × ${name}`).join(", ");
}

/** Grain lines that belong to one agreement: the fingerprint draws them, so both halves have the same ones. */
export function grain(seed: string, length: number, height: number, lines = 7): string[] {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  const next = () => { state = (Math.imul(state ^ (state >>> 15), 2246822507) + 0x9e3779b9) | 0; return ((state ^ (state >>> 13)) >>> 0) / 4294967296; };
  return Array.from({ length: lines }, (_, at) => {
    const y = ((at + 0.35 + next() * 0.4) / lines) * height, steps = 5;
    let path = `M${Math.round(next() * 40)} ${y.toFixed(1)}`, from = 0;
    for (let step = 1; step <= steps; step++) {
      const to = (length * step) / steps, bend = (next() - 0.5) * (height / lines) * 0.9;
      path += `C${(from + length / steps / 3).toFixed(0)} ${(y + bend).toFixed(1)} ${(to - length / steps / 3).toFixed(0)} ${(y + bend).toFixed(1)} ${to.toFixed(0)} ${(y + (next() - 0.5) * 3).toFixed(1)}`;
      from = to;
    }
    return path;
  });
}
