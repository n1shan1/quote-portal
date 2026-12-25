import type { Db } from "./db";
import { acceptanceOf } from "./accept";
import { quotePdf, receiptPdf } from "./documents";
import { depositOf } from "./pay";
import { refundedCents } from "./pay/events";
import { currentVersion, findQuote } from "./quotes";

export function pdfAnswer(file: Uint8Array<ArrayBuffer> | null, name: string) {
  if (!file) return new Response("Not found.", { status: 404 });
  return new Response(file, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}.pdf"`, "cache-control": "private, no-store" } });
}
export async function quoteFile(db: Db, quoteId: string) {
  const quote = await findQuote(db, quoteId), version = await currentVersion(db, quoteId);
  return pdfAnswer(quote && version ? quotePdf(quote, version, await acceptanceOf(db, quoteId)) : null, `quote-${quote?.number}`);
}
export async function receiptFile(db: Db, quoteId: string) {
  const quote = await findQuote(db, quoteId), acceptance = await acceptanceOf(db, quoteId), deposit = await depositOf(db, quoteId);
  return pdfAnswer(quote && acceptance && deposit ? receiptPdf(quote, acceptance, deposit, await refundedCents(db, deposit.id)) : null, `receipt-${quote?.number}`);
}
