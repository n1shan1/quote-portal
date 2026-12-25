import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startDemo, workspaceOf } from "@/lib/demo";
import { usesStripe } from "@/lib/pay";
import { acceptanceOf } from "@/lib/accept";
import { makeLink } from "@/lib/quotes";
import { BACK, cookie, OWNER, visitorAddress } from "@/lib/session";

const go = (path: string) => new NextResponse(null, { status: 303, headers: { location: path } });

/** Starts a visitor's own office, or returns to it. `as` says on which side they want to stand. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => new FormData());
  const side = String(form.get("as")), again = form.get("again") === "1", now = new Date();
  const cookies = request.headers.get("cookie") ?? "", mine = new RegExp(`${OWNER}=([\\w-]{43})`).exec(cookies)?.[1];
  let workspace = again ? undefined : (await workspaceOf(db(), mine, now))?.id, owner = mine ?? "";
  const star = async () => (await db().one<{ id: string }>("SELECT id FROM quote WHERE workspace_id = ? AND star = 1", workspace!))?.id;
  let quote = workspace && await star();
  // Whoever wants to be the customer again gets a quote that isn't accepted yet.
  if (!quote || (side !== "owner" && await acceptanceOf(db(), quote))) {
    const demo = await startDemo(db(), await visitorAddress(), now);
    if (!demo) return go("/?busy=1#try");
    ({ workspaceId: workspace, owner, quoteId: quote } = demo);
  }
  let answer: NextResponse;
  if (side === "owner") answer = go("/owner");
  else {
    const token = await makeLink(db(), quote, now);
    // Side by side needs the link once more. Stripe's own page can't be shown inside another one.
    answer = go(side === "both" && !usesStripe() ? "/try" : `/q/${token}`);
    answer.cookies.set(BACK, token, cookie(86_400));
  }
  answer.cookies.set(OWNER, owner, cookie(86_400));
  return answer;
}
