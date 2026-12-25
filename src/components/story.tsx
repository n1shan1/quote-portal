"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

const STEPS = [
  { title: "They open your link", text: "No account, no app and no PDF to print. The page shows the work, the price and the last day.", alt: "The quote on a phone: new roof on the house, $14,860, good through a date." },
  { title: "They pick what they want", text: "Every extra has its price next to it. One tap, and the total changes. You see what they picked.", alt: "Two options are ticked, and the bar at the bottom shows the new total." },
  { title: "They accept with their name", text: "The version they read is locked in that moment. Nobody can change it afterwards, not even you.", alt: "The stick is split. The page says: accepted, one step left." },
  { title: "They pay the deposit", text: "By card, right after the yes. The job is ready to schedule, and both sides have the receipt.", alt: "The page says: deposit paid, with a button for the receipt." },
] as const;

/** The phone stays, the text goes by, and the step in the middle of the screen chooses the picture. */
export function Story() {
  const box = useRef<HTMLDivElement>(null), list = useRef<HTMLOListElement>(null), [now, setNow] = useState(0);
  useEffect(() => {
    const steps = [...list.current!.children];
    let frame = 0;
    const look = () => {
      frame = 0;
      // On wide screens the steps scroll by, and a step begins when it reaches the middle. On phones each one gets a quarter of the way.
      if (matchMedia("(min-width: 60rem)").matches) setNow(Math.max(0, steps.filter((step) => step.firstElementChild!.getBoundingClientRect().top < innerHeight * 0.62).length - 1));
      else {
        const way = box.current!.getBoundingClientRect();
        setNow(Math.min(steps.length - 1, Math.max(0, Math.floor((-way.top / (way.height - innerHeight)) * steps.length))));
      }
    };
    const ask = () => { frame ||= requestAnimationFrame(look); };
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask);
    look();
    return () => { removeEventListener("scroll", ask); removeEventListener("resize", ask); cancelAnimationFrame(frame); };
  }, []);
  return <div className="story" ref={box}>
    <div className="story-phone" aria-hidden="true"><div>{STEPS.map((step, at) => <Image key={step.title} src={`/story/${at + 1}.webp`} alt="" width={780} height={1688} sizes="(min-width: 60rem) 24rem, 15rem" data-place={at === now ? "now" : at < now ? "gone" : "next"} />)}</div></div>
    <ol ref={list}>{STEPS.map((step, at) => <li key={step.title} data-now={at === now || undefined}><h3>{step.title}</h3><p>{step.text}</p><span className="hidden">{step.alt}</span></li>)}</ol>
  </div>;
}
