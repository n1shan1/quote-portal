import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemoBar } from "@/components/demo-bar";
import { LinkProblem } from "@/components/link-problem";
import { Sheet } from "@/components/sheet";
import { acceptanceOf } from "@/lib/accept";
import { db } from "@/lib/db";
import { customerPulse, factsOf } from "@/lib/owner";
import { paymentsOf, usesStripe } from "@/lib/pay";
import { currentVersion, findQuote, messagesOf, openLink } from "@/lib/quotes";
import { inFrame, visitorWorkspace } from "@/lib/session";

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ from?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const link = openLink(db(), (await params).token, new Date());
  const quote = link.ok && findQuote(db(), link.quoteId);
  // The preview in a messaging app shows this title, so it names nobody.
  return { title: quote ? `Your quote: ${quote.title}` : "Quote", robots: { index: false, follow: false } };
}

export default async function QuotePage({ params, searchParams }: Props) {
  const { token } = await params, { from } = await searchParams, now = new Date(), link = openLink(db(), token, now);
  if (!link.ok) {
    if (link.reason !== "ended") notFound();
    return <LinkProblem ended />;
  }
  const quote = findQuote(db(), link.quoteId)!, version = currentVersion(db(), quote.id)!, facts = factsOf(db(), quote.id);
  const accepted = acceptanceOf(db(), quote.id), last = paymentsOf(db(), quote.id).find((payment) => !payment.extra);
  const workspace = await visitorWorkspace();
  return <>
    {workspace?.id === quote.workspaceId && !(await inFrame()) && <DemoBar side="customer" quoteId={quote.id} />}
    <Sheet
      key={version.id} token={token} pulse={`${version.id}/${customerPulse(db(), quote.id)}`}
      quote={{ number: quote.number, title: quote.title, customer: quote.customer.name, address: quote.customer.address }}
      version={{ id: version.id, number: version.number, scope: version.scope, exclusions: version.exclusions, depositPercent: version.depositPercent, endsAt: version.endsAt, lines: version.lines, chosen: version.chosen }}
      state={accepted ? "accepted" : quote.closedAt ? "closed" : new Date(version.endsAt) <= now ? "ended" : "open"}
      accepted={accepted ? { name: accepted.name, at: accepted.acceptedAt, total: accepted.totalCents, deposit: accepted.depositCents, fingerprint: accepted.fingerprint } : null}
      payment={{
        status: facts.paidAt ? "paid" : last?.status === "processing" ? "processing" : from === "paid" && last?.status === "open" && !last.failure ? "waiting" : "none",
        failure: last?.failure ?? null, refunded: facts.refundedCents, back: from === "back",
      }}
      startsOn={facts.job === "scheduled" ? facts.startsOn : null} jobCancelled={facts.job === "cancelled"}
      messages={messagesOf(db(), quote.id)} simulated={!usesStripe()}
    />
  </>;
}
