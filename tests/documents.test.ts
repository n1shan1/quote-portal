import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { accept, acceptanceOf } from "@/lib/accept";
import { quotePdf, receiptPdf } from "@/lib/documents";
import type { Payment } from "@/lib/pay/events";
import { printable, width, wrap } from "@/lib/pdf";
import { currentVersion, findQuote } from "@/lib/quotes";
import { grain, notches, notchWords } from "@/lib/stick";
import { NOW, sentQuote } from "./kit";

/** Reads the text back out of our own files. */
const read = (pdf: Uint8Array) => [...Buffer.from(pdf).toString("latin1").matchAll(/<([0-9a-f]+)> Tj/g)].map(([, hex]) => Buffer.from(hex, "hex").toString("latin1")).join("\n");
const keep = (name: string, pdf: Uint8Array) => { if (process.env.KEEP_PDF) { mkdirSync(process.env.KEEP_PDF, { recursive: true }); writeFileSync(`${process.env.KEEP_PDF}/${name}.pdf`, pdf); } };

describe("the signed copy", async () => {
  const quote = await sentQuote();
  await accept(quote.db, { token: quote.token, versionId: quote.version.id, chosen: [quote.guards], shownTotal: quote.price(quote.guards), name: "Zoë O’Brien (Whitfield)", agreed: true }, NOW);
  const found = (await findQuote(quote.db, quote.quoteId))!, version = (await currentVersion(quote.db, quote.quoteId))!, acceptance = (await acceptanceOf(quote.db, quote.quoteId))!;
  const file = quotePdf(found, version, acceptance), text = read(file);
  test("holds the price, the options, the name, the time and the fingerprint", () => {
    keep("accepted", file);
    for (const part of ["Accepted quote", "$10,484.50", "$3,145.35", "Gutter guards", "Options not chosen", "Skylight", "Not included", "Typed on December 25, 2026 at 10:00:00 AM EST", acceptance.fingerprint, "Page 1 of"]) expect(text, part).toContain(part);
    expect(text).toContain("Zo\u00eb O\u0092Brien (Whitfield)");
    expect(text.replaceAll("\n", " ")).toContain(acceptance.consent);
  });
  test("is the same file every time", () => expect(Buffer.from(quotePdf(found, version, acceptance)).equals(Buffer.from(file))).toBe(true));
  test("has a table of contents that points at its objects", () => {
    const raw = Buffer.from(file).toString("latin1"), table = Number(/startxref\n(\d+)/.exec(raw)![1]);
    expect(raw.slice(table, table + 4)).toBe("xref");
    const starts = [...raw.slice(table).matchAll(/^(\d{10}) 00000 n /gm)].map(([, at]) => Number(at));
    starts.forEach((at, index) => expect(raw.slice(at).startsWith(`${index + 1} 0 obj`)).toBe(true));
  });
  test("before the acceptance it is an offer without a signature", () => {
    const offer = read(quotePdf(found, { ...version, state: "sent" }));
    expect(offer).toContain("Good through January 8, 2027");
    expect(offer).not.toContain("Accepted");
  });
  test("the receipt shows what was paid and what is left", () => {
    const payment: Payment = { id: "p", quoteId: found.id, amountCents: 314535, currency: "usd", status: "paid", extra: 0, provider: "simulated", sessionId: "s", sessionUrl: null, sessionEndsAt: null, chargeRef: "pi_1", failure: null, createdAt: NOW.toISOString(), paidAt: NOW.toISOString() };
    const receipt = receiptPdf(found, acceptance, payment, 0);
    keep("receipt", receipt);
    expect(read(receipt)).toContain("$7,339.15");
    expect(read(receiptPdf(found, acceptance, payment, 100000))).toContain("$1,000.00");
  });
});

describe("setting text", () => {
  test("lines never get wider than their room", () => {
    const text = `Ice and water shield at the edges, ${"x".repeat(200)} underlayment everywhere else`;
    for (const line of wrap(text, 10, 180)) expect(width(line, 10)).toBeLessThanOrEqual(180);
    expect(wrap(text, 10, 180).join("").replaceAll(" ", "")).toBe(text.replaceAll(" ", ""));
  });
  test("letters outside the font are noticed", () => {
    expect(printable("Zoë O’Brien")).toBe(true);
    expect(printable("Нина")).toBe(false);
  });
});

describe("the stick", () => {
  test("has one notch for each ten thousand, thousand, hundred and ten", () => {
    expect(notches(1486000, 900).map(({ size }) => size).join("")).toBe("0" + "1111" + "22222222" + "333333");
    expect(notchWords(1486000)).toBe("1 × ten thousand, 4 × thousand, 8 × hundred, 6 × ten");
    expect(notches(0, 900)).toEqual([]);
  });
  test("always fits, and notches never touch", () => {
    for (const cents of [100, 445800, 1486000, 1999999, 9999999, 50000000]) {
      const all = notches(cents, 700);
      all.forEach((notch, at) => { const next = all[at + 1]; if (next) expect(next.x).toBeGreaterThan(notch.x + notch.width); else expect(notch.x + notch.width).toBeLessThanOrEqual(700.01); });
    }
  });
  test("the same agreement has the same grain, another one doesn't", () => {
    expect(grain("abc", 900, 90)).toEqual(grain("abc", 900, 90));
    expect(grain("abc", 900, 90)).not.toEqual(grain("abd", 900, 90));
  });
});
