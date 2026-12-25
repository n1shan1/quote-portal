"use client";
import { useEffect, useRef, useState } from "react";
import { Timeline, type Event } from "./timeline";

const EVENTS: Event[] = [
  { seq: 1, actor: "owner", title: "You sent version 2", detail: "$14,860 before options", when: "Tuesday, 9:02 AM", at: "2027-01-05T14:02:00Z" },
  { seq: 2, actor: "customer", title: "Dana opened the quote", when: "Tuesday, 6:41 PM", at: "2027-01-05T23:41:00Z" },
  { seq: 3, actor: "customer", title: "Dana chose options", detail: "Thicker shingles, Gutter guards, now $18,443", when: "Tuesday, 6:44 PM", at: "2027-01-05T23:44:00Z" },
  { seq: 4, actor: "customer", title: "Dana accepted version 2", detail: "$18,443, signed by Dana Whitfield", tone: "good", when: "Tuesday, 6:52 PM", at: "2027-01-05T23:52:00Z" },
  { seq: 5, actor: "payments", title: "The deposit is paid", detail: "$5,532.90, confirmed by the payment company", tone: "good", when: "Tuesday, 6:54 PM", at: "2027-01-05T23:54:00Z" },
];
const NEXT = [["Wait until they open it", "The quote is on its way."], ["Wait for their answer", "They have read the quote."], ["Wait for their answer", "They have read the quote."], ["Wait for the deposit", "They have just accepted."], ["Schedule the job", "The deposit is in. Agree on a start day."]] as const;

/** An evening at the office in six seconds. The server sends the end of it, so nothing is missing when it can't play. */
export function OfficeDemo() {
  const box = useRef<HTMLDivElement>(null), [shown, setShown] = useState(EVENTS.length), [turn, setTurn] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const part = box.current!;
    let timer = 0, waiting = turn > 0 || part.getBoundingClientRect().top > innerHeight * 0.8;
    if (!waiting) return;
    const step = (count: number) => { setShown(count); if (count < EVENTS.length) timer = window.setTimeout(() => step(count + 1), 1250); };
    const eye = new IntersectionObserver((changes) => { if (waiting && changes.at(-1)!.isIntersecting) { waiting = false; step(1); } }, { threshold: 0.35 });
    eye.observe(part);
    return () => { eye.disconnect(); clearTimeout(timer); };
  }, [turn]);
  const next = NEXT[shown - 1], events = EVENTS.slice(0, shown).reverse();
  return <div className="office" ref={box}>
    <div className="office-next" data-go={shown === EVENTS.length || undefined}><p>Next</p><h3 key={next[0]}>{next[0]}</h3><p>{next[1]}</p></div>
    <Timeline key={turn} events={events} />
    <button type="button" onClick={() => { setShown(1); setTurn((n) => n + 1); }}>Play it again</button>
  </div>;
}
