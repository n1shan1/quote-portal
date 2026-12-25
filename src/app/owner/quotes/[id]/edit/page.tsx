import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DraftForm } from "@/components/draft-form";
import { db } from "@/lib/db";
import { currentVersion, draftOf } from "@/lib/quotes";
import { ownerQuote } from "@/lib/session";
import { addDays, dateOf } from "@/lib/time";

export const metadata: Metadata = { title: "Write a version" };

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const quote = await ownerQuote((await params).id);
  if (!quote) notFound();
  const current = await currentVersion(db(), quote.id), draft = await draftOf(db(), quote.id), from = draft ?? current;
  if (!from || quote.closedAt || current?.state === "accepted") redirect(`/owner/quotes/${quote.id}`);
  const now = new Date(), number = draft?.number ?? from.number + 1, good = new Date(from.endsAt) > now ? from.endsAt : addDays(now, 21);
  return <><p><Link href={`/owner/quotes/${quote.id}`}>Back to {quote.customer.name}</Link></p><h1>Version {number}</h1>
    <DraftForm id={quote.id} version={number} first={dateOf(addDays(now, 1))} start={{
      title: quote.title, scope: from.scope, exclusions: from.exclusions.join("\n"), deposit: from.depositPercent, last: dateOf(good),
      lines: from.lines.map((line) => ({ name: line.name, detail: line.detail, amount: String(line.hundredths / 100), unit: line.unit, price: String(line.unitCents / 100), optional: line.optional })),
    }} /></>;
}
