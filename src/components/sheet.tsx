"use client";
import { type CSSProperties, useActionState, useEffect, useRef, useState, useTransition } from "react";
import { type AcceptState, acceptQuote, type AskState, payDeposit, saveOptions, sendMessage, visit } from "@/app/q/[token]/actions";
import { COMPANY } from "@/lib/company";
import { lineCents, money, quantity, shortMoney, totals } from "@/lib/money";
import { consentText, type Line, type Message } from "@/lib/words";
import { showDay, showMoment, showShortDay } from "@/lib/time";
import { LiveOffer, Live } from "./live";
import { Stick } from "./stick";
import "./sheet.css";

export type SheetData = {
  token: string; pulse: string;
  quote: { number: number; title: string; customer: string; address: string };
  version: { id: string; number: number; scope: string; exclusions: string[]; depositPercent: number; endsAt: string; lines: Line[]; chosen: string[] };
  /** Can it still be accepted? */
  state: "open" | "ended" | "closed" | "accepted";
  accepted: { name: string; at: string; total: number; deposit: number; fingerprint: string } | null;
  payment: { status: "none" | "waiting" | "processing" | "paid"; failure: string | null; refunded: number; back: boolean };
  startsOn: string | null; jobCancelled: boolean;
  messages: Message[]; simulated: boolean;
};

/** Counts from the old amount to the new one. Screen readers get the end result only. */
function Amount({ cents }: { cents: number }) {
  const [shown, setShown] = useState(cents), from = useRef(cents);
  useEffect(() => {
    const start = from.current, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (start === cents) return;
    let frame = 0;
    const began = performance.now();
    const step = (now: number) => {
      const t = still ? 1 : Math.min(1, (now - began) / 480), eased = 1 - (1 - t) ** 4;
      from.current = t === 1 ? cents : Math.round((start + (cents - start) * eased) / 100) * 100;
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [cents]);
  return <span className="amount display"><span aria-hidden="true">{shortMoney(shown)}</span><span className="hidden" aria-live="polite">{shortMoney(cents)}</span></span>;
}

export function Sheet(data: SheetData) {
  const { token, quote, version, state, accepted } = data;
  const [chosen, setChosen] = useState(version.chosen), [refused, setRefused] = useState("");
  const sum = totals(version.lines, chosen, version.depositPercent), total = accepted?.total ?? sum.total;
  const required = version.lines.filter((line) => !line.optional), optional = version.lines.filter((line) => line.optional);
  const extras = optional.filter((line) => chosen.includes(line.id));
  const top = useRef<HTMLElement>(null), was = useRef(state), timer = useRef(0), [, start] = useTransition();

  useEffect(() => {
    // Only a page that somebody looks at counts as opened. Messaging apps load links too, but don't run this.
    const count = () => { if (!document.hidden) { void visit(token); removeEventListener("visibilitychange", count); } };
    if (document.hidden) addEventListener("visibilitychange", count); else count();
    return () => removeEventListener("visibilitychange", count);
  }, [token]);

  useEffect(() => {
    if (was.current === "open" && state === "accepted") {
      top.current?.scrollIntoView({ block: "start", behavior: "instant" });
      top.current?.querySelector<HTMLElement>("[data-status]")?.focus({ preventScroll: true });
    }
    was.current = state;
  }, [state]);

  const tick = (id: string, on: boolean) => {
    const next = on ? [...chosen, id] : chosen.filter((one) => one !== id);
    setChosen(next);
    setRefused("");
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => start(async () => {
      const saved = await saveOptions(token, version.id, next).catch(() => null);
      if (saved && !saved.ok) setRefused(saved.message);
    }), 350);
  };

  return <main className="sheet" data-state={state}>
    {state === "open" ? <LiveOffer address={`/q/${token}/pulse`} known={data.pulse} /> : <Live address={`/q/${token}/pulse`} known={data.pulse} />}
    <header className="sheet-top" ref={top}>
      <div className="sheet-from"><strong>{COMPANY.name}</strong><a href={COMPANY.phone.href}>{COMPANY.phone.text}</a></div>
      <div>
        <h1>{quote.title}</h1>
        <p className="sheet-for">Quote {quote.number}{version.number > 1 ? `, version ${version.number}` : ""}, for {quote.customer}<br />{quote.address}</p>
      </div>
      <div className="sheet-stick" data-split={accepted ? "" : undefined}>
        {accepted && <p>{COMPANY.name} keeps this half.</p>}
        <Stick cents={total} seed={version.id} split={!!accepted} length={700} script={accepted ? `${accepted.name}, ${showDay(accepted.at)}` : `Quote ${quote.number}`} />
        {accepted && <p>This half is yours. The cuts match.</p>}
      </div>
      <div className="sheet-sum">
        <Amount cents={total} />
        {state === "open" && <p>Good through <strong>{showDay(version.endsAt)}</strong></p>}
      </div>
      {state === "open" && <a className="button sheet-jump" href="#accept">Accept this quote</a>}
      {state === "ended" && <div className="sheet-status"><h2>This quote has ended</h2><p>It was good through {showDay(version.endsAt)}. Prices may have changed since. <a href="#ask">Ask for a fresh one</a>, or call.</p></div>}
      {state === "closed" && <div className="sheet-status"><h2>This quote is closed</h2><p>Call {COMPANY.phone.text} if you still want the work done.</p></div>}
      {accepted && <Status {...data} accepted={accepted} />}
    </header>

    <div className="sheet-body">
      <section>
        <h2>What we do</h2>
        <p>{version.scope}</p>
        <ul className="lines">{required.map((line) => <Row key={line.id} line={line} />)}
          {accepted && extras.map((line) => <Row key={line.id} line={line} mark="Your option" />)}</ul>
      </section>

      {state === "open" && optional.length > 0 && <section>
        <h2>Add what you like</h2>
        <p>Tick an option and the price changes at once. {COMPANY.name} can see what you tick.</p>
        <ul className="options">{optional.map((line) => <li key={line.id}><label>
          <input type="checkbox" name="option" value={line.id} form="accept-form" defaultChecked={version.chosen.includes(line.id)} onChange={(event) => tick(line.id, event.target.checked)} />
          <span className="tick" aria-hidden="true"><svg viewBox="0 0 28 28"><path d="M3 0L14 22L25 0Z" fill="var(--dye)" /><path d="M3 0L14 22V0Z" fill="var(--dye-dark)" /></svg></span>
          <span className="option-name"><strong>{line.name}</strong><small>{line.detail}</small></span>
          <span className="option-price">+ {shortMoney(lineCents(line))}</span>
        </label></li>)}</ul>
        <p className="problem" role="alert">{refused}</p>
      </section>}

      {version.exclusions.length > 0 && <section>
        <h2>Not included</h2>
        <ul className="not">{version.exclusions.map((text) => <li key={text}>{text}</li>)}</ul>
      </section>}

      <section>
        <h2>How you pay</h2>
        <dl className="pay-plan" style={{ "--part": `${version.depositPercent}%` } as CSSProperties}>
          <div><dt>Deposit, when you accept</dt><dd>{shortMoney(accepted?.deposit ?? sum.deposit)}</dd></div>
          <div><dt>The rest, when the work is done</dt><dd>{shortMoney(total - (accepted?.deposit ?? sum.deposit))}</dd></div>
        </dl>
        <p className="sheet-file"><a href={`/q/${token}/quote.pdf`} target="_blank">{accepted ? "Your signed copy (PDF)" : "This quote as a PDF"}</a></p>
      </section>

      {state === "open" && <AcceptForm token={token} versionId={version.id} total={sum.total} sentence={consentText(quote.number, version.number, sum.total, sum.deposit)} />}
      <Ask token={token} messages={data.messages} accepted={!!accepted} customer={quote.customer} />
    </div>
    {state === "open" && <Bar total={sum.total} />}
  </main>;
}

const Row = ({ line, mark }: { line: Line; mark?: string }) => <li>
  <span><strong>{line.name}</strong>{mark && <em>{mark}</em>}<small>{line.detail}{line.detail && ". "}{quantity(line.hundredths)} {line.unit} at {money(line.unitCents)}</small></span>
  <span>{shortMoney(lineCents(line))}</span>
</li>;

function AcceptForm({ token, versionId, total, sentence }: { token: string; versionId: string; total: number; sentence: string }) {
  const [state, action, busy] = useActionState<AcceptState, FormData>(acceptQuote, null);
  return <section id="accept" className="accept">
    <h2>Accept the quote</h2>
    <form action={action} id="accept-form">
      <input type="hidden" name="token" value={token} /><input type="hidden" name="version" value={versionId} /><input type="hidden" name="shown" value={total} />
      <label className="field">Your full name<input name="name" autoComplete="name" maxLength={80} required defaultValue={state?.name} key={state?.name} aria-invalid={state?.reason === "name" || undefined} /></label>
      <label className="agree"><input type="checkbox" name="agree" value="yes" required /><span className="tick" aria-hidden="true"><svg viewBox="0 0 28 28"><path d="M3 0L14 22L25 0Z" fill="var(--dye)" /><path d="M3 0L14 22V0Z" fill="var(--dye-dark)" /></svg></span><span>{sentence}</span></label>
      <p className="problem" role="alert">{state?.message}</p>
      <button className="button wood" disabled={busy}>{busy ? "One moment" : `Accept for ${shortMoney(total)}`}</button>
      <p className="small">Nothing is charged yet. The deposit comes on the next step.</p>
    </form>
  </section>;
}

function Status({ token, accepted, payment, startsOn, jobCancelled, simulated }: SheetData & { accepted: NonNullable<SheetData["accepted"]> }) {
  const [problem, pay, busy] = useActionState(payDeposit, null);
  const signed = `Accepted by ${accepted.name} on ${showDay(accepted.at)}.`;
  if (payment.status === "paid") return <div className="sheet-status" data-status tabIndex={-1}>
    <h2>{jobCancelled ? "Your deposit went back" : startsOn ? `We start on ${showShortDay(`${startsOn}T12:00:00Z`)}` : "Deposit paid"}</h2>
    <p>{jobCancelled ? `We sent ${shortMoney(payment.refunded)} back to your card. Banks usually need a few days to show it. The job is cancelled.`
      : startsOn ? "We call you the day before. Please keep the driveway free." : `We received ${shortMoney(accepted.deposit)}. ${COMPANY.name} will call you to agree on a start day.`}
      {!jobCancelled && payment.refunded > 0 && ` ${shortMoney(payment.refunded)} of it was sent back to your card.`}</p>
    <a className="button" href={`/q/${token}/receipt.pdf`} target="_blank">Your receipt (PDF)</a>
    <p className="small">{signed}</p>
  </div>;
  if (payment.status === "processing" || payment.status === "waiting") return <div className="sheet-status" data-status tabIndex={-1} role="status">
    <h2>Waiting for the bank</h2>
    <p>{payment.status === "waiting" ? "The payment company is confirming your deposit. This page changes by itself, and you don't need to pay again." : "Your payment is on its way. With this method it takes a few days."}</p>
    <span className="wait" aria-hidden="true"><i /><i /><i /></span>
    <p className="small">{signed}</p>
  </div>;
  return <div className="sheet-status" data-status tabIndex={-1}>
    <h2>{payment.failure ? "The deposit didn’t go through" : "Accepted. One step left"}</h2>
    <p>{payment.failure ? `${payment.failure} Nothing was charged. You can try another card.` : payment.back ? "You left the payment page. Nothing was charged." : "Pay the deposit, and your job can be planned."}</p>
    <form action={pay}><input type="hidden" name="token" value={token} /><button className="button red" disabled={busy}>{busy ? "Opening the payment page" : `Pay the ${shortMoney(accepted.deposit)} deposit`}</button></form>
    <p className="problem" role="alert">{problem}</p>
    <p className="small">{simulated ? "A simulated payment page follows. No real money moves." : "Stripe’s payment page follows, in test mode."} {signed}</p>
  </div>;
}

function Ask({ token, messages, accepted, customer }: { token: string; messages: Message[]; accepted: boolean; customer: string }) {
  const [state, action, busy] = useActionState<AskState, FormData>(sendMessage, null);
  return <section id="ask">
    <h2>Ask us anything</h2>
    {messages.length > 0 && <ol className="thread">{messages.map((message) => <li key={message.id} data-from={message.sender}>
      <span>{message.sender === "customer" ? customer.split(" ")[0] : COMPANY.name}, <time dateTime={message.at}>{showMoment(message.at)}</time></span><p>{message.body}</p>
    </li>)}</ol>}
    <form action={action} className="ask">
      <input type="hidden" name="token" value={token} />
      <fieldset><legend className="hidden">What is it about?</legend>
        <label><input type="radio" name="kind" value="question" defaultChecked /><span>A question</span></label>
        <label><input type="radio" name="kind" value="change" /><span>{accepted ? "Something changed" : "Change the quote"}</span></label></fieldset>
      <label className="field">Your message<textarea name="body" maxLength={1000} required defaultValue={state?.body} key={state?.body ?? messages.length} /></label>
      <p className={state?.ok ? "small" : "problem"} role="status">{state?.message}</p>
      <button className="button quiet" disabled={busy}>Send</button>
    </form>
  </section>;
}

/** On phones, the price and the way to the button stay in reach until the form itself is there. */
function Bar({ total }: { total: number }) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const form = document.getElementById("accept");
    if (!form) return;
    const eye = new IntersectionObserver((changes) => { const last = changes.at(-1)!; setAway(last.isIntersecting || last.boundingClientRect.top < 0); }, { threshold: 0.15 });
    eye.observe(form);
    return () => eye.disconnect();
  }, []);
  return <div className="bar" data-away={away || undefined} inert={away}><strong>{shortMoney(total)}</strong><a className="button wood small" href="#accept">Accept</a></div>;
}
