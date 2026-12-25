"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Stick } from "./stick";

/** Where the customer's half rests when the stick is split, in units of the drawing. */
const HOME = { x: 34, y: 92 }, FITS = 60;
const PULL = 170, BRAKE = 20;

/**
 * The stick of the first screen. It gets its cuts, splits, and with a mouse one can carry the customer's half back until it fits.
 * The server sends it whole and carved, so nothing is missing without this script.
 */
export function HeroStick({ cents }: { cents: number }) {
  const box = useRef<HTMLDivElement>(null), [apart, setApart] = useState(false), [touched, setTouched] = useState(false);
  const body = useRef({ x: 0, y: 0, vx: 0, vy: 0, held: false, frame: 0, goal: { x: 0, y: 0 }, last: 0 });

  const run = useCallback(() => {
    const it = body.current;
    cancelAnimationFrame(it.frame);
    it.last = performance.now();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - it.last) / 1000));
      it.last = now;
      if (still && !it.held) { it.x = it.goal.x; it.y = it.goal.y; it.vx = it.vy = 0; }
      else if (!it.held) for (const [at, speed] of [["x", "vx"], ["y", "vy"]] as const) {
        it[speed] += ((it.goal[at] - it[at]) * PULL - it[speed] * BRAKE) * dt;
        it[at] += it[speed] * dt;
      }
      const open = Math.min(1, Math.max(0, it.y / HOME.y));
      box.current?.querySelectorAll<SVGGElement>(".foil").forEach((half) => { half.style.transform = `translate(${it.x.toFixed(2)}px, ${it.y.toFixed(2)}px) rotate(${(open * 0.55).toFixed(3)}deg)`; });
      box.current?.querySelectorAll<SVGGElement>(".stock").forEach((half) => { half.style.transform = `translateY(${(-9 * open).toFixed(2)}px) rotate(${(-0.3 * open).toFixed(3)}deg)`; });
      box.current?.toggleAttribute("data-open", it.y > 2.5 || Math.abs(it.x) > 2.5);
      const rest = !it.held && Math.abs(it.goal.x - it.x) + Math.abs(it.goal.y - it.y) + Math.abs(it.vx) + Math.abs(it.vy) < 0.3;
      if (!rest) it.frame = requestAnimationFrame(draw);
    };
    it.frame = requestAnimationFrame(draw);
  }, []);

  const go = useCallback((open: boolean) => { body.current.goal = open ? HOME : { x: 0, y: 0 }; setApart(open); run(); }, [run]);

  useEffect(() => {
    const it = body.current, timer = setTimeout(() => go(true), 1500);
    return () => { clearTimeout(timer); cancelAnimationFrame(it.frame); };
  }, [go]);

  const grab = (event: React.PointerEvent<HTMLDivElement>) => {
    const half = (event.target as Element).closest(".foil"), svg = half?.closest("svg"), it = body.current;
    if (!half || !svg || event.pointerType !== "mouse" || event.button !== 0) return;
    event.preventDefault();
    const scale = svg.viewBox.baseVal.width / svg.getBoundingClientRect().width, from = { x: event.clientX, y: event.clientY, atX: it.x, atY: it.y };
    let before = { x: it.x, y: it.y, t: performance.now() };
    it.held = true;
    setTouched(true);
    box.current!.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      it.x = from.atX + (next.clientX - from.x) * scale;
      // Wood doesn't pass through wood: the lower half stops at the upper one.
      it.y = Math.max(0, from.atY + (next.clientY - from.y) * scale);
      const now = performance.now(), dt = Math.max(8, now - before.t) / 1000;
      it.vx = (it.x - before.x) / dt; it.vy = (it.y - before.y) / dt;
      before = { x: it.x, y: it.y, t: now };
    };
    const drop = () => {
      it.held = false;
      box.current?.removeEventListener("pointermove", move);
      go(Math.hypot(it.x, it.y) > FITS);
    };
    box.current!.addEventListener("pointermove", move);
    box.current!.addEventListener("lostpointercapture", drop, { once: true });
    run();
  };

  return <div className="hero-stick" ref={box} onPointerDown={grab}>
    <Stick cents={cents} seed="counterfoil" length={1300} script="Dana Whitfield, new roof" inset={110} className="wide" />
    <Stick cents={cents} seed="counterfoil" length={700} script="Dana Whitfield, new roof" inset={70} className="narrow" />
    <div className="hero-note"><p aria-live="polite">{apart ? "One half for each side. Only these two fit." : touched ? "They fit. This is the same deal." : "The price, cut into wood."}</p>
      <button type="button" onClick={() => { setTouched(true); go(!apart); }}>{apart ? "Put the halves together" : "Split it"}</button></div>
  </div>;
}
