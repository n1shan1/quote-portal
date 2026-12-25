import { db } from "@/lib/db";
import { receiptFile } from "@/lib/files";
import { openLink } from "@/lib/quotes";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const link = openLink(db(), (await params).token, new Date());
  return link.ok ? receiptFile(db(), link.quoteId) : new Response(link.message, { status: 404 });
}
