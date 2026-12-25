"use client";
import { useActionState, useRef, useState } from "react";
import { type Said, saveQuote } from "@/app/owner/actions";
import { hundredths, lineCents, shortMoney, totals } from "@/lib/money";

type Row = { key: number; name: string; detail: string; amount: string; unit: string; price: string; optional: boolean };
export type DraftStart = { title: string; scope: string; exclusions: string; deposit: number; last: string; lines: Omit<Row, "key">[] };

export function DraftForm({ id, start, first, version }: { id: string | null; start: DraftStart; first: string; version: number }) {
  const [said, action, busy] = useActionState<Said, FormData>(saveQuote, null);
  const [rows, setRows] = useState<Row[]>(() => start.lines.map((line, key) => ({ ...line, key }))), [deposit, setDeposit] = useState(String(start.deposit)), count = useRef(rows.length);
  const change = (key: number, part: Partial<Row>) => setRows((all) => all.map((row) => (row.key === key ? { ...row, ...part } : row)));
  const add = (optional: boolean) => setRows((all) => [...all, { key: count.current++, name: "", detail: "", amount: "1", unit: "piece", price: "", optional }]);
  // Only for the eye. The server reads the numbers again and adds them up itself.
  const lines = rows.map((row) => ({ id: String(row.key), hundredths: hundredths(row.amount) ?? 0, unitCents: hundredths(row.price) ?? 0, optional: row.optional }));
  const sum = totals(lines, [], Number(deposit) || 0);
  return <form action={action} className="draft">
    <input type="hidden" name="lines" value={JSON.stringify(rows.map(({ key, ...row }) => { void key; return row; }))} />
    <noscript><p className="problem">Writing a quote needs JavaScript. Your customer’s page works without it.</p></noscript>
    {id && <input type="hidden" name="quote" value={id} />}
    {id ? <input type="hidden" name="title" value={start.title} /> : <fieldset><legend>Who is it for?</legend>
      <label className="field">Name<input name="name" required maxLength={80} /></label><label className="field">Email<input name="email" type="email" required maxLength={120} /></label>
      <label className="field">Phone<input name="phone" type="tel" maxLength={30} /></label><label className="field">Address of the house<input name="address" maxLength={160} /></label>
      <label className="field full">What is it?<input name="title" required maxLength={80} placeholder="New roof on the house" /></label></fieldset>}
    <fieldset><legend>The work</legend>
      <label className="field full">In a sentence or two<textarea name="scope" required maxLength={1500} defaultValue={start.scope} /></label>
      <label className="field full">Not included<textarea name="exclusions" maxLength={1500} defaultValue={start.exclusions} aria-describedby="one-line" /><small id="one-line">One thing on each line</small></label></fieldset>
    <fieldset className="draft-lines"><legend>The price</legend>
      <ol>{rows.map((row, at) => <li key={row.key} data-optional={row.optional || undefined}>
        <label className="field name">Line {at + 1}<input value={row.name} maxLength={80} required onChange={(event) => change(row.key, { name: event.target.value })} /></label>
        <label className="field detail">Detail<input value={row.detail} maxLength={200} onChange={(event) => change(row.key, { detail: event.target.value })} /></label>
        <label className="field">Quantity<input value={row.amount} inputMode="decimal" required onChange={(event) => change(row.key, { amount: event.target.value })} /></label>
        <label className="field">Unit<input value={row.unit} maxLength={20} onChange={(event) => change(row.key, { unit: event.target.value })} /></label>
        <label className="field">Price for one, in $<input value={row.price} inputMode="decimal" required onChange={(event) => change(row.key, { price: event.target.value })} /></label>
        <p className="draft-sum"><strong>{shortMoney(lineCents(lines[at]))}</strong></p>
        <label className="check"><input type="checkbox" checked={row.optional} onChange={(event) => change(row.key, { optional: event.target.checked })} />Customer can choose it</label>
        <button type="button" className="remove" onClick={() => setRows((all) => all.filter(({ key }) => key !== row.key))} disabled={rows.length === 1}>Remove<span className="hidden"> line {at + 1}</span></button>
      </li>)}</ol>
      <div className="pair"><button type="button" className="button small quiet" onClick={() => add(false)}>Add a line</button><button type="button" className="button small quiet" onClick={() => add(true)}>Add an option</button></div></fieldset>
    <fieldset><legend>The deal</legend>
      <label className="field">Deposit in percent<input name="deposit" type="number" min={5} max={100} required value={deposit} onChange={(event) => setDeposit(event.target.value)} /></label>
      <label className="field">Good through<input name="last" type="date" min={first} required defaultValue={start.last} /></label></fieldset>
    <div className="draft-end"><p aria-live="polite"><strong>{shortMoney(sum.total)}</strong> before options, {shortMoney(sum.deposit)} deposit</p>
      <p className="problem" role="alert">{said?.message}</p>
      <div className="pair"><button className="button red" name="then" value="send" disabled={busy}>Send version {version}</button><button className="button quiet" name="then" value="keep" disabled={busy}>Save for later</button></div>
      {version > 1 && <p>Version {version - 1} can’t be accepted any more as soon as you send this one.</p>}</div>
  </form>;
}
