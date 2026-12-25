"use client";
import { useActionState, useState } from "react";
import { close, endLinks, newLink, type NewLink, refund, reply, type Said, send, sendReminder, setStart } from "@/app/owner/actions";

const Quote = ({ id }: { id: string }) => <input type="hidden" name="quote" value={id} />;
const Note = ({ said }: { said: Said }) => <p className={said?.ok ? "done" : "problem"} role="status">{said?.message}</p>;

/** One button that does one thing and says how it went. */
export function Do({ what, id, children, look = "" }: { what: "remind" | "close" | "send" | "endLinks"; id: string; children: React.ReactNode; look?: string }) {
  const [said, action, busy] = useActionState({ remind: sendReminder, close, send, endLinks }[what], null);
  return <form action={action} className="do"><Quote id={id} /><button className={`button small ${look}`} disabled={busy}>{children}</button><Note said={said} /></form>;
}

export function Reply({ id }: { id: string }) {
  const [said, action, busy] = useActionState(reply, null);
  return <form action={action} className="do wide"><Quote id={id} /><label className="field">Your answer<textarea name="body" required maxLength={1000} key={said?.ok ? said.message : "same"} /></label><button className="button small" disabled={busy}>Send the answer</button><Note said={said} /></form>;
}

export function Schedule({ id, first, value }: { id: string; first: string; value?: string }) {
  const [said, action, busy] = useActionState(setStart, null);
  return <form action={action} className="do line"><Quote id={id} /><label className="field">Start day<input type="date" name="date" min={first} defaultValue={value} required /></label><button className="button small" disabled={busy}>{value ? "Move it" : "Schedule"}</button><Note said={said} /></form>;
}

export function Refund({ id, paymentId, left }: { id: string; paymentId: string; left: string }) {
  const [said, action, busy] = useActionState(refund, null);
  return <details className="refund"><summary>Send money back</summary>
    <form action={action} className="do line"><Quote id={id} /><input type="hidden" name="payment" value={paymentId} /><label className="field">Amount in dollars<input name="amount" inputMode="decimal" defaultValue={left} required /></label><button className="button small red" disabled={busy}>Refund</button></form>
    <Note said={said} /></details>;
}

export function LinkMaker({ id }: { id: string }) {
  const [made, action, busy] = useActionState<NewLink, FormData>(newLink, null), [copied, setCopied] = useState("");
  const url = made && "url" in made ? made.url : "";
  return <form action={action} className="do wide"><Quote id={id} />
    <button className="button small quiet" disabled={busy}>Make a private link</button>
    {made && "problem" in made && <p className="problem" role="status">{made.problem}</p>}
    {url && <div className="link" role="status"><p>Copy it now. It is shown once, and only its fingerprint is stored.</p>
      <input readOnly value={url} aria-label="Private link" onFocus={(event) => event.target.select()} />
      <div><button type="button" className="button small" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(url), () => setCopied(""))}>{copied === url ? "Copied" : "Copy"}</button><a href={url} target="_blank">Open it</a></div></div>}
  </form>;
}
