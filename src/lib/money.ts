export type PricedLine = { id: string; hundredths: number; unitCents: number; optional: boolean };

/** Quantities are whole hundredths and prices whole cents, so nothing is ever added up in fractions. */
export const lineCents = (line: Pick<PricedLine, "hundredths" | "unitCents">) => Math.round((line.hundredths * line.unitCents) / 100);

export type Totals = { base: number; options: number; total: number; deposit: number; rest: number };

/** The only place where a price is worked out. Unknown and required lines in `chosen` change nothing. */
export function totals(lines: PricedLine[], chosen: Iterable<string>, depositPercent: number): Totals {
  const ids = new Set(chosen);
  let base = 0, options = 0;
  for (const line of lines) {
    if (!line.optional) base += lineCents(line);
    else if (ids.has(line.id)) options += lineCents(line);
  }
  const total = base + options;
  const deposit = Math.round((total * depositPercent) / 100);
  return { base, options, total, deposit, rest: total - deposit };
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
/** $14,860.00 */
export const money = (cents: number) => usd.format(cents / 100);
/** $14,860, and $14,860.50 when there are cents to show. */
export const shortMoney = (cents: number) => (cents % 100 ? money(cents) : money(cents).slice(0, -3));

/** 24.5, without zeros that say nothing. */
export const quantity = (hundredths: number) => (hundredths / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Reads "1,250.5" as whole hundredths. Returns null for anything that isn't a plain number with up to two decimals. */
export function hundredths(text: string): number | null {
  const match = /^\$?(\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim());
  return match ? Number(match[1].replaceAll(",", "")) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}
