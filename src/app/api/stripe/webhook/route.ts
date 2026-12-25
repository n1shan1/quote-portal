import { db } from "@/lib/db";
import { webhookSecrets } from "@/lib/pay";
import { applyEvent } from "@/lib/pay/events";
import { signed } from "@/lib/pay/signature";

/** The payment company calls this. An error answer makes it try again later, so only a real failure gets one. */
export async function POST(request: Request) {
  const body = await request.text();
  if (!signed(body, request.headers.get("stripe-signature"), await webhookSecrets(), new Date())) return new Response("Bad signature.", { status: 400 });
  try {
    const outcome = await applyEvent(db(), JSON.parse(body), new Date());
    return Response.json({ outcome });
  } catch (error) {
    console.error("A payment event failed", error);
    return new Response("Not processed.", { status: 500 });
  }
}
