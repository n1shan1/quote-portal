"use client";
import { useSyncExternalStore } from "react";
import "./demo-bar.css";

const never = () => () => {};
/** Only a visitor of the demo sees this. A customer with a link doesn't have the owner's cookie. Side by side, both are there anyway. */
export function DemoBar({ side, quoteId }: { side: "customer" | "owner"; quoteId?: string }) {
  const framed = useSyncExternalStore(never, () => window.self !== window.top, () => false);
  if (framed) return null;
  return <aside className="demo-bar" aria-label="Demo">
    <p><strong>Demo:</strong> you are the {side}</p>
    {side === "customer" ? <a href={quoteId ? `/owner/quotes/${quoteId}` : "/owner"}>See the owner’s side</a>
      : <form action="/demo" method="post"><input type="hidden" name="as" value="customer" /><button>Be the customer</button></form>}
  </aside>;
}
