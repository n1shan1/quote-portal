import { db } from "@/lib/db";
import { customerPulse } from "@/lib/owner";
import { currentVersion, openLink } from "@/lib/quotes";

/** "<version>/<last thing that happened>" */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const link = await openLink(db(), (await params).token, new Date());
  if (!link.ok) return new Response(null, { status: 404 });
  return new Response(`${(await currentVersion(db(), link.quoteId))?.id}/${await customerPulse(db(), link.quoteId)}`, { headers: { "cache-control": "no-store" } });
}
