import Link from "next/link";
import { db } from "@/lib/db";
import { shortMoney } from "@/lib/money";
import { STAGES } from "@/lib/next-action";
import { listQuotes, type Row } from "@/lib/owner";
import { ownerWorkspace } from "@/lib/session";
import { ago } from "@/lib/time";

export default async function OwnerPage() {
  const now = new Date(), rows = await listQuotes(db(), (await ownerWorkspace()).id, now);
  const first = rows.filter(({ next }) => next.urgent === 3), then = rows.filter(({ next }) => next.urgent === 1 || next.urgent === 2), rest = rows.filter(({ next }) => next.urgent === 0);
  const waiting = rows.filter(({ stage }) => stage === "sent"), sum = (some: Row[]) => shortMoney(some.reduce((total, row) => total + row.total, 0));
  const ready = rows.filter(({ stage }) => stage === "paid");
  return <>
    <h1>{first.length ? `${first.length} ${first.length === 1 ? "customer is" : "customers are"} waiting for you` : "Nobody is waiting for you"}</h1>
    <p className="owner-sums"><span><strong>{sum(waiting)}</strong> waiting for a yes</span><span><strong>{sum(ready)}</strong> ready to schedule</span></p>
    {first.length > 0 && <Todo rows={first} />}
    {then.length > 0 && <><h2>When you have a minute</h2><Todo rows={then} /></>}
    <h2>All the others</h2>
    <ul className="rows">{rest.map((row) => <li key={row.quote.id}><Link href={`/owner/quotes/${row.quote.id}`}>
      <span><strong>{row.quote.customer.name}</strong><small>{row.quote.title}</small></span>
      <span className="stage" data-stage={row.stage}>{STAGES[row.stage]}</span><small>{ago(row.at, now)}</small><b>{shortMoney(row.total)}</b>
    </Link></li>)}</ul>
  </>;
}

const Todo = ({ rows }: { rows: Row[] }) => <ul className="todo">{rows.map((row) => <li key={row.quote.id} data-urgent={row.next.urgent}><Link href={`/owner/quotes/${row.quote.id}`}>
  <strong>{row.next.title}</strong><span>{row.quote.customer.name}, {row.quote.title.toLowerCase()}</span><small>{row.next.why}</small><b>{shortMoney(row.total)}</b>
</Link></li>)}</ul>;
