"use client";
import { useActionState, useState } from "react";
import { payNow } from "@/app/checkout/[id]/actions";
import { shortMoney } from "@/lib/money";
import "./checkout.css";

// Stripe's published numbers for tests. The one that was typed is compared here and never leaves the browser.
const CARDS = [["works", "4242 4242 4242 4242", "This card pays"], ["declined", "4000 0000 0000 0002", "The bank says no"], ["empty", "4000 0000 0000 9995", "Not enough money"]] as const;
const WAYS = [["normal", "Right away", "The usual case."], ["late", "Eight seconds late", "The customer is back before the message is."], ["twice", "Twice", "Payment companies do that. It must count once."]] as const;
const digits = (text: string) => text.replace(/\D/g, "").slice(0, 16);

export function Checkout({ id, title, cents, cancelUrl, successUrl, done }: { id: string; title: string; cents: number; cancelUrl: string; successUrl: string; done: boolean }) {
  const [problem, action, busy] = useActionState(payNow, null);
  const [number, setNumber] = useState<string>(CARDS[0][1]), [mistake, setMistake] = useState("");
  const card = CARDS.find(([, text]) => digits(text) === digits(number))?.[0];
  if (done) return <main className="checkout"><div className="checkout-box"><h1>This deposit is paid</h1><a className="button" href={successUrl}>Back to your quote</a></div></main>;
  return <main className="checkout">
    <p className="checkout-label"><strong>Simulated payment page.</strong> Not Stripe, and no real money. It takes Stripe’s test cards only.</p>
    <form className="checkout-box" action={action} onSubmit={(event) => {
      if (card) return setMistake("");
      event.preventDefault();
      setMistake("Only the test cards below work here. Never type a real card number into this page.");
    }}>
      <input type="hidden" name="session" value={id} />
      <div><h1 className="display">{shortMoney(cents)}</h1><p>{title}</p></div>
      {/* No name, so a browser never sends this field, not even without JavaScript. */}
      <label className="field js">Card number<input inputMode="numeric" autoComplete="off" value={number} onChange={(event) => { setNumber(digits(event.target.value).replace(/(.{4})(?=.)/g, "$1 ")); setMistake(""); }} aria-invalid={mistake ? true : undefined} aria-describedby="card-note" /></label>
      <fieldset className="checkout-cards"><legend>Test cards</legend>{CARDS.map(([name, text, says]) => <label key={name}>
        <input type="radio" name="card" value={name} checked={card === name} onChange={() => { setNumber(text); setMistake(""); }} /><span><strong>{text}</strong>{says}</span></label>)}</fieldset>
      <p className="small" id="card-note">Any date and security code would do, so this page doesn’t ask for them.</p>
      <details><summary>How should the confirmation arrive?</summary>
        <fieldset className="checkout-cards"><legend className="hidden">The confirmation arrives</legend>{WAYS.map(([name, text, says]) => <label key={name}>
          <input type="radio" name="delivery" value={name} defaultChecked={name === "normal"} /><span><strong>{text}</strong>{says}</span></label>)}</fieldset></details>
      <p className="problem" role="alert">{mistake || (!busy && problem)}</p>
      <button className="button" disabled={busy}>{busy ? "Asking the bank" : `Pay ${shortMoney(cents)}`}</button>
      <a className="checkout-back" href={cancelUrl}>Go back without paying</a>
    </form>
  </main>;
}
