"use client";
import { useState } from "react";
import type { Told } from "@/lib/story";

export type Event = Told & { seq: number; actor: "customer" | "owner" | "payments"; when: string; at: string };

/** What was there when the page opened stays still. What comes in while somebody watches gets carved in at the top. */
export function Timeline({ events }: { events: Event[] }) {
  const [first] = useState(events[0]?.seq ?? 0);
  return <ol className="timeline" aria-live="polite" aria-relevant="additions">{events.map((event) => <li key={event.seq} data-actor={event.actor} data-tone={event.tone} data-new={event.seq > first || undefined}>
    <i aria-hidden="true" /><div><strong>{event.title}</strong>{event.detail && <p>{event.detail}</p>}<time dateTime={event.at}>{event.when}</time></div>
  </li>)}</ol>;
}
