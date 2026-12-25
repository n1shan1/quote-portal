import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { openLink } from "@/lib/quotes";
import { BACK, ownerQuote } from "@/lib/session";
import "@/components/try.css";

export const metadata: Metadata = { title: "Both sides at once", robots: { index: false, follow: false } };

/** The customer's phone and the owner's page next to each other, both of them the real pages. */
export default async function TryPage() {
  const token = (await cookies()).get(BACK)?.value ?? "", link = await openLink(db(), token, new Date());
  if (!link.ok || !(await ownerQuote(link.quoteId))) redirect("/?ended=1#try");
  return <main className="try">
    <header><Link href="/"><strong>Counterfoil</strong></Link><p>Do something on the phone, and watch the owner’s page.</p>
      <form action="/demo" method="post"><input type="hidden" name="again" value="1" /><button name="as" value="both">Start again</button></form></header>
    <div className="try-phone"><h1>Your customer</h1><iframe src={`/q/${token}`} title="The customer’s phone" /></div>
    <div className="try-office"><h2>You</h2><iframe src={`/owner/quotes/${link.quoteId}`} title="The owner’s page" /></div>
  </main>;
}
