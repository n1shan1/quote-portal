import { type CSSProperties, memo } from "react";
import { grain, type Notch, notches } from "@/lib/stick";
import "./stick.css";

const TOP = 104, HALF = TOP / 2, EDGE = 34, BARK = 172, START = BARK + 46;
/** How deep a notch is. The lowest line of the cut is drawn this much further down. */
const depth = (width: number) => Math.min(19, width * 0.44);

/** The part of one notch that lies on one half: two walls, and the air above the cut. */
function Cut({ notch, from, at, front }: { notch: Notch; from: number; at: number; front: boolean }) {
  const w = notch.width, m = w / 2, d = depth(w), to = from + HALF;
  return <g className="notch" style={{ transform: `translateX(${(START + notch.x).toFixed(1)}px)` }}>
    <g className="cut" style={{ "--at": at } as CSSProperties}>
      <path fill="var(--dye-dark)" d={`M0 ${from}L${m} ${from + d}V${to + d}L0 ${to}Z`} />
      <path fill="var(--dye)" d={`M${w} ${from}L${m} ${from + d}V${to + d}L${w} ${to}Z`} />
      {/* While the stick is whole, the cut runs on into the other half. Once it is split, one sees through. */}
      {front && <><path fill="var(--dye-dark)" d={`M0 ${from}L${m} ${from + d}V${from - 1}Z`} /><path fill="var(--dye)" d={`M${w} ${from}L${m} ${from + d}V${from - 1}Z`} /></>}
      <path className={front ? "air" : undefined} fill="var(--floor)" d={`M-.4 ${from - 1}L${m} ${from + d}L${w + 0.4} ${from - 1}Z`} />
    </g>
    {!front && <rect className="chip" x={m - 4} y={from - 6} width={Math.max(5, w * 0.4)} height="6" style={{ "--at": at, "--fly": `${((at * 37) % 60) - 22}px` } as CSSProperties} />}
  </g>;
}

export type StickProps = {
  cents: number; split?: boolean; length?: number;
  /** Draws the grain. The fingerprint of the agreement, once there is one. */
  seed: string;
  /** What is written on the wood of both halves. */
  script?: string;
  /** Room on the right of the writing, for a stick that runs off the screen. */
  inset?: number; label?: string; className?: string; style?: CSSProperties;
};

/** The tally stick, whole or split. A picture only: the amount always stands beside it as text. */
export const Stick = memo(function Stick({ cents, split = false, length = 1200, seed, script, inset = 22, label, className = "", style }: StickProps) {
  const cuts = notches(cents, length - START - 40), lines = grain(seed, length - BARK, TOP, 8), end = length;
  const id = `g${seed.replace(/[^a-z0-9]/gi, "").slice(0, 12)}${length}`;
  const half = (name: "stock" | "foil", from: number, left: number) => <>
    <path className="cast" d={`M${left + 6} ${from + HALF + EDGE}H${end + 4}V${from + HALF + EDGE + 9}H${left + 14}Z`} />
    <rect x={left} y={from + HALF - 1} width={end - left} height={EDGE + 1} fill={name === "stock" ? "var(--wood-raw)" : "var(--wood-edge)"} />
    <path d={`M${left} ${from}H${end - (name === "stock" ? 9 : 0)}L${end} ${from + (name === "stock" ? 10 : 0)}V${from + HALF}H${left}Z`} fill="var(--wood)" />
    <g clipPath={`url(#${id}${name})`} fill="none" stroke="#c38a45" strokeWidth="1.7" opacity=".5">{lines.map((d) => <path key={d} d={d} transform={`translate(${BARK} 0)`} />)}</g>
    {script && <text className="script" x={end - inset} y={from + HALF + 26} textAnchor="end">{script}</text>}
    {cuts.map((notch, at) => <Cut key={notch.key} notch={notch} from={from} at={at} front={name === "foil"} />)}
  </>;
  return <svg className={`stick ${className}`} viewBox={`0 -8 ${length + 8} ${TOP + EDGE + 18}`} data-split={split || undefined} style={style} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <defs>
      <clipPath id={`${id}stock`}><rect x={BARK} y="0" width={end - BARK - 9} height={HALF} /></clipPath>
      <clipPath id={`${id}foil`}><rect x={BARK + 5} y={HALF} width={end - BARK - 5} height={HALF} /></clipPath>
    </defs>
    <g className="half stock">
      {half("stock", 0, BARK)}
      <path d={`M10 0H${BARK}V${TOP}H4L0 70L6 34Z`} fill="var(--bark)" />
      <path d={`M4 ${TOP}H${BARK}V${TOP + EDGE}H12Z`} fill="var(--bark-edge)" />
      <path d={`M${BARK - 7} 0H${BARK + 3}V${HALF}H${BARK + 3}V${TOP}H${BARK - 7}Z`} fill="#a4593b" />
      {[[26, 20, 16], [58, 74, 12], [92, 34, 18], [120, 84, 14], [138, 16, 10], [74, 52, 9], [30, 62, 11]].map(([x, y, w]) => <rect key={x} x={x} y={y} width={w} height="4" rx="2" fill="#c98a62" />)}
    </g>
    <g className="half foil">{half("foil", HALF, BARK + 5)}</g>
  </svg>;
});
