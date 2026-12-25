import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Do, LinkMaker, Refund, Reply, Schedule } from "@/components/owner-forms";
import { Stick } from "@/components/stick";
import { Timeline } from "@/components/timeline";
import { acceptanceOf } from "@/lib/accept";
import { db } from "@/lib/db";
import { lineCents, money, shortMoney, totals } from "@/lib/money";
import { nextAction, STAGES, stageOf } from "@/lib/next-action";
import { factsOf, outboxOf, timeline } from "@/lib/owner";
import { paymentsOf } from "@/lib/pay";
import { refundAskedCents, refundedCents } from "@/lib/pay/events";
import { draftOf, openLinks, versionsOf } from "@/lib/quotes";
import { ownerQuote } from "@/lib/session";
import { tell } from "@/lib/story";
import { addDays, dateOf, showDay, showMoment } from "@/lib/time";

type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const quote = await ownerQuote((await params).id);
  return { title: quote ? `Quote ${quote.number}, ${quote.customer.name}` : "Quote" };
}

export default async function OwnerQuotePage({ params }: Props) {
  const quote = await ownerQuote((await params).id);
  if (!quote) notFound();
  const { id } = quote, now = new Date(), facts = await factsOf(db(), id), stage = stageOf(facts, now), next = nextAction(facts, now);
  const versions = await versionsOf(db(), id), shown = versions.find(({ state }) => state === "accepted" || state === "sent") ?? versions[0], draft = await draftOf(db(), id);
  const sum = shown && totals(shown.lines, shown.chosen, shown.depositPercent), accepted = await acceptanceOf(db(), id), payments = (await paymentsOf(db(), id)).filter(({ status }) => status === "paid");
  const links = await openLinks(db(), id, now);
  const paid = await Promise.all(payments.map(async (payment) => ({ payment, back: await refundedCents(db(), payment.id), left: payment.amountCents - await refundAskedCents(db(), payment.id) })));
  const edit = `/owner/quotes/${id}/edit`, tomorrow = dateOf(addDays(now, 1));
  return <article className="case">
    <header className="case-head">
      <p><Link href="/owner">All quotes</Link></p>
      <h1>{quote.customer.name}</h1>
      <p>Quote {quote.number}, {quote.title.toLowerCase()}. <span className="stage" data-stage={stage}>{STAGES[stage]}</span></p>
    </header>

    <section className="next" data-urgent={next.urgent} aria-labelledby="next">
      <p>Next</p>
      <h2 id="next">{next.title}</h2>
      <p>{next.why}</p>
      {(next.todo === "answer") && <Reply id={id} />}
      {next.todo === "revise" && <><Link className="button small" href={edit}>Change the quote</Link><details><summary>Answer instead</summary><Reply id={id} /></details></>}
      {next.todo === "renew" && <div className="pair"><Link className="button small" href={edit}>Write a fresh version</Link><Do what="close" id={id} look="quiet">Close it</Do></div>}
      {next.todo === "send" && <div className="pair"><Do what="send" id={id}>Send it now</Do><Link href={edit}>Read it again</Link></div>}
      {(next.todo === "remind" || next.todo === "remind_deposit") && <Do what="remind" id={id}>Send a reminder</Do>}
      {next.todo === "schedule" && <Schedule id={id} first={tomorrow} />}
    </section>

    <div className="case-main">
      <h2>What happened</h2>
      <Timeline events={(await timeline(db(), id)).map((event) => ({ ...tell(event, quote.customer.name), seq: event.seq, actor: event.actor, at: event.at, when: showMoment(event.at) }))} />
    </div>

    <aside className="case-side">
      {shown && sum && <section>
        <Stick cents={sum.total} seed={shown.id} split={!!accepted} length={700} script={accepted ? `${accepted.name}, ${showDay(accepted.acceptedAt)}` : `Quote ${quote.number}`} className="case-stick" />
        <p className="case-total display">{shortMoney(sum.total)}</p>
        <ul className="case-lines">{shown.lines.filter((line) => !line.optional || shown.chosen.includes(line.id)).map((line) => <li key={line.id}><span>{line.name}{line.optional && <em>Option</em>}</span><span>{shortMoney(lineCents(line))}</span></li>)}</ul>
        <p>Deposit {money(sum.deposit)}. {stage === "sent" && `Good through ${showDay(shown.endsAt)}.`}</p>
        <p className="pair"><a href={`/owner/quotes/${id}/quote.pdf`} target="_blank">{accepted ? "Signed copy (PDF)" : "PDF"}</a>{!accepted && !quote.closedAt && <Link href={edit}>{draft ? `Go on with version ${draft.number}` : "Write a new version"}</Link>}</p>
        {accepted && <p className="print" title={accepted.fingerprint}>Fingerprint {accepted.fingerprint.slice(0, 16)}. Version {shown.number} is locked.</p>}
      </section>}

      {paid.map(({ payment, back, left }) => <section key={payment.id}><h2>{payment.extra ? "Second payment" : "Deposit"}</h2>
          <p><strong>{money(payment.amountCents)}</strong> paid on {showDay(payment.paidAt!)}.{back > 0 && ` ${money(back)} sent back.`}{payment.amountCents - left - back > 0 && ` ${money(payment.amountCents - left - back)} is on its way back.`}</p>
          {payment.failure && <p>{payment.failure}</p>}
          {left > 0 && <Refund id={id} paymentId={payment.id} left={(left / 100).toFixed(2)} />}</section>)}
      {facts.job === "scheduled" && <section><h2>Start day</h2><Schedule id={id} first={tomorrow} value={facts.startsOn ?? undefined} /></section>}

      {shown && shown.state !== "draft" && !quote.closedAt && <section><h2>Private link</h2>
        <p>{links === 1 ? "1 link works" : `${links} links work`} now.</p>
        <LinkMaker id={id} />{links > 0 && <Do what="endLinks" id={id} look="quiet">Turn all links off</Do>}</section>}

      <section><h2>Messages to {quote.customer.name.split(" ")[0]}</h2><p>The demo sends nothing. This is what would go to {quote.customer.phone}.</p>
        <ul className="outbox">{(await outboxOf(db(), id)).map((message) => <li key={message.id}><p>{message.body}</p><time dateTime={message.at}>{showMoment(message.at)}</time></li>)}</ul></section>
    </aside>
  </article>;
}
