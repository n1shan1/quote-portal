import type { Acceptance } from "./accept";
import { COMPANY } from "./company";
import { lineCents, money, quantity, totals } from "./money";
import { PAGE, Pdf, printable, width, wrap } from "./pdf";
import type { Payment } from "./pay/events";
import type { Quote, Version } from "./quotes";
import { notches } from "./stick";
import { showDay, showExact } from "./time";

const LEFT = PAGE.margin, RIGHT = PAGE.width - PAGE.margin, ROOM = RIGHT - LEFT, SOFT = "#44625c";

/** One half of the stick across the top of the page. */
function half(pdf: Pdf, cents: number, y: number) {
  pdf.shape([[LEFT, y], [RIGHT, y], [RIGHT, y + 20], [LEFT, y + 20]], "#f6dfae");
  pdf.shape([[LEFT, y + 20], [RIGHT, y + 20], [RIGHT, y + 27], [LEFT, y + 27]], "#d9a65c");
  for (const { x, width: wide } of notches(cents, ROOM - 40)) {
    const from = LEFT + 20 + x, middle = from + wide / 2, to = from + wide, deep = Math.min(6, wide * 0.4);
    pdf.shape([[from, y], [middle, y + deep], [middle, y + 20 + deep], [from, y + 20]], "#a51f10");
    pdf.shape([[to, y], [middle, y + deep], [middle, y + 20 + deep], [to, y + 20]], "#e23a1e");
    pdf.shape([[from, y - 0.5], [middle, y + deep], [to, y - 0.5]], "#ffffff");
  }
}

function start(title: string, heading: string, under: string, cents: number) {
  const pdf = new Pdf(title);
  half(pdf, cents, 48);
  pdf.text(COMPANY.name, LEFT, 104, { size: 11, font: "bold" });
  pdf.text(`${COMPANY.city}   ${COMPANY.phone.text}`, RIGHT, 104, { color: SOFT, right: true });
  pdf.text(heading, LEFT, 140, { size: 24, font: "bold" });
  pdf.text(under, LEFT, 158, { color: SOFT });
  return pdf;
}
const finish = (pdf: Pdf, label: string) => {
  pdf.footer((page, pages) => {
    pdf.text(`${label}   Concept project with an invented company. Not a real offer.`, LEFT, PAGE.height - 30, { size: 8, color: SOFT });
    pdf.text(`Page ${page} of ${pages}`, RIGHT, PAGE.height - 30, { size: 8, color: SOFT, right: true });
  });
  return pdf.bytes();
};

/** The quote before the acceptance, and the signed copy after it. */
export function quotePdf(quote: Quote, version: Version, acceptance?: Acceptance): Uint8Array<ArrayBuffer> {
  const sum = totals(version.lines, version.chosen, version.depositPercent), name = `Quote ${quote.number}, version ${version.number}`;
  const pdf = start(`${name}: ${quote.title}`, acceptance ? "Accepted quote" : "Quote", `${name}. ${acceptance ? `Accepted ${showDay(acceptance.acceptedAt)}` : `Good through ${showDay(version.endsAt)}`}`, sum.total);
  let y = 190;
  const need = (height: number) => { if (y + height > PAGE.height - 60) { pdf.page(); y = 60; } };
  const paragraph = (text: string, options: { size?: number; color?: string; x?: number; room?: number } = {}) => {
    const { size = 10, color, x = LEFT, room = ROOM } = options;
    for (const line of wrap(text, size, room)) { need(size + 4); pdf.text(line, x, y, { size, color }); y += size + 4; }
  };
  const heading = (text: string) => { need(50); y += 12; pdf.text(text, LEFT, y, { size: 12, font: "bold" }); y += 17; };

  pdf.text(quote.customer.name, LEFT, y, { font: "bold" }); y += 14;
  paragraph(quote.customer.address);
  heading(quote.title);
  paragraph(version.scope);
  y += 6;
  const row = (title: string, detail: string, amount: string, right: string) => {
    const lines = wrap(detail, 9, 300);
    need(20 + lines.length * 12);
    pdf.rule(LEFT, y, RIGHT); y += 15;
    pdf.text(title, LEFT, y, { font: "bold" });
    pdf.text(amount, 440, y, { color: SOFT, right: true });
    pdf.text(right, RIGHT, y, { right: true });
    for (const line of lines) { y += 12; pdf.text(line, LEFT, y, { size: 9, color: SOFT }); }
    y += 9;
  };
  const show = (line: Version["lines"][number]) => row(line.name, line.detail, `${quantity(line.hundredths)} ${line.unit} at ${money(line.unitCents)}`, money(lineCents(line)));
  version.lines.filter((line) => !line.optional).forEach(show);
  const extras = version.lines.filter((line) => line.optional && version.chosen.includes(line.id)), open = version.lines.filter((line) => line.optional && !version.chosen.includes(line.id));
  if (extras.length) { heading("Options you chose"); extras.forEach(show); }
  need(80);
  pdf.rule(LEFT, y, RIGHT, "#0c2f2a", 1.5); y += 20;
  pdf.text("Total", LEFT, y, { size: 14, font: "bold" }); pdf.text(money(sum.total), RIGHT, y, { size: 14, font: "bold", right: true }); y += 18;
  pdf.text(`Deposit, ${version.depositPercent}% when you accept`, LEFT, y); pdf.text(money(sum.deposit), RIGHT, y, { right: true }); y += 15;
  pdf.text("Rest, when the work is done", LEFT, y); pdf.text(money(sum.rest), RIGHT, y, { right: true }); y += 14;
  if (open.length) { heading(acceptance ? "Options not chosen" : "Options you can add"); open.forEach(show); }
  if (version.exclusions.length) { heading("Not included"); for (const text of version.exclusions) { need(14); pdf.text("•", LEFT, y); paragraph(text, { x: LEFT + 12, room: ROOM - 12 }); } }
  if (acceptance) {
    heading("Accepted");
    paragraph(acceptance.consent);
    y += 6;
    need(80);
    pdf.text(acceptance.name, LEFT, y + 10, { size: 16, font: "bold" }); y += 18;
    pdf.rule(LEFT, y, LEFT + Math.max(200, width(acceptance.name, 16, "bold") + 20), "#0c2f2a"); y += 14;
    paragraph(`Typed on ${showExact(acceptance.acceptedAt)}`, { color: SOFT });
    if (!printable(acceptance.name)) paragraph("This file can't show every letter of the name. The quote page shows it as it was typed.", { color: SOFT, size: 9 });
    y += 6;
    paragraph("Fingerprint of this agreement. Both copies carry the same one:", { size: 9, color: SOFT });
    paragraph(acceptance.fingerprint, { size: 9 });
  }
  return finish(pdf, name);
}

export function receiptPdf(quote: Quote, acceptance: Acceptance, payment: Payment, refunded: number): Uint8Array<ArrayBuffer> {
  const pdf = start(`Receipt for quote ${quote.number}`, "Receipt", `Deposit for quote ${quote.number}: ${quote.title}`, payment.amountCents);
  const rows: [string, string][] = [
    ["Received from", quote.customer.name], ["Date", showExact(payment.paidAt!)], ["Total of the quote", money(acceptance.totalCents)],
    ["Paid by card", payment.provider === "simulated" ? "Simulated payment, no real money" : "Stripe test payment, no real money"], ["Payment number", payment.chargeRef!],
    ...(refunded ? [["Sent back to the card", money(refunded)] as [string, string]] : []),
    ["Still to pay when the work is done", money(acceptance.totalCents - payment.amountCents + refunded)],
  ];
  let y = 196;
  pdf.rule(LEFT, y, RIGHT, "#0c2f2a", 1.5); y += 24;
  pdf.text("Deposit paid", LEFT, y, { size: 16, font: "bold" }); pdf.text(money(payment.amountCents), RIGHT, y, { size: 16, font: "bold", right: true }); y += 16;
  for (const [label, value] of rows) { pdf.rule(LEFT, y, RIGHT); y += 17; pdf.text(label, LEFT, y, { color: SOFT }); pdf.text(value, RIGHT, y, { right: true }); y += 9; }
  return finish(pdf, `Receipt for quote ${quote.number}`);
}
