import { db } from "@/lib/db";
import { quoteFile } from "@/lib/files";
import { ownerQuote } from "@/lib/session";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const quote = await ownerQuote((await params).id);
  return quote ? await quoteFile(db(), quote.id) : new Response("Not found.", { status: 404 });
}
