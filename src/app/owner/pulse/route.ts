import { db } from "@/lib/db";
import { pulse } from "@/lib/owner";
import { visitorWorkspace } from "@/lib/session";

export async function GET() {
  const workspace = await visitorWorkspace();
  return workspace ? new Response(String(await pulse(db(), workspace.id)), { headers: { "cache-control": "no-store" } }) : new Response(null, { status: 401 });
}
