import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Stick } from "@/components/stick";
import { COMPANY } from "@/lib/company";
import { BACK } from "@/lib/session";
import { looksLikeToken } from "@/lib/tokens";
import "@/components/notice.css";

export const metadata: Metadata = { title: "Back from the payment page" };

/**
 * The payment company sends the customer here. It never learns the private link: the browser kept it in a cookie.
 * Arriving here proves nothing about the payment. Only the webhook does.
 */
export default async function Paid({ searchParams }: { searchParams: Promise<{ way?: string }> }) {
  const token = (await cookies()).get(BACK)?.value ?? "", back = (await searchParams).way === "back";
  if (looksLikeToken(token)) redirect(`/q/${token}?from=${back ? "back" : "paid"}`);
  return <main className="notice">
    <Stick cents={0} seed="nothing" length={700} />
    <h1>Open your link again</h1>
    <p>Your quote page shows whether the deposit has arrived. Open it with the private link from your message.</p>
    <p>Lost it? Call {COMPANY.name}: <a href={COMPANY.phone.href}>{COMPANY.phone.text}</a></p>
  </main>;
}
