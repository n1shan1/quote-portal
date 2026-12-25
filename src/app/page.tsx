import { Suspense } from "react";
import { HeroStick } from "@/components/hero-stick";
import { OfficeDemo } from "@/components/office-demo";
import { Stick } from "@/components/stick";
import { Story } from "@/components/story";
import { TryButtons } from "@/components/try-buttons";
import { TryNote } from "@/components/try-note";
import { MAKER, NAME } from "@/lib/about";
import "@/components/landing.css";
import "@/components/owner.css";

/** Each line is an automatic test in this project. */
const TRIED = [
  ["Somebody changes the price in their browser", "Refused. The server adds up the saved lines itself."],
  ["Somebody guesses a link", "Opens nothing, and doesn’t say why."],
  ["Somebody accepts an old version", "Refused. They get to see the new one first."],
  ["The payment is confirmed twice", "Counts once. One deposit, one job, one receipt."],
  ["The confirmation comes late", "The customer reads that it’s on its way. The job waits."],
  ["Somebody fakes a confirmation", "Refused. Only a signed message counts as paid."],
] as const;

const QUESTIONS = [
  ["Is this a real company?", "No. Harrow & Pike Roofing is invented, and so are its customers. Counterfoil is a concept project that shows how such a page can work."],
  ["Can I pay with a real card?", "No, and please don’t try. The payment page of this demo is simulated and takes only Stripe’s published test cards. The connection to Stripe itself is written, but it has not run against Stripe yet."],
  ["Is a typed name a signature?", "In many places it can be, but the rules differ. Counterfoil keeps the name, the time, the sentence they agreed to and the exact version. Have a lawyer check your wording before you use something like this."],
  ["What if they want something changed?", "They write it on the same page. You send a new version, and the old one can’t be accepted any more. The link stays the same."],
  ["What if they never answer?", "Your list tells you when to remind them, and when it’s time to call instead. After the last day, the quote closes itself."],
  ["Why a stick?", "Because it’s the oldest receipt that can’t be changed by one side alone. The price was cut across a stick, the stick was split, and each side kept a half. England’s treasury did this until 1826. One half was called the foil, and the paper stub that came later is still called a counterfoil."],
] as const;

export default function Home() {
  return <>
    <a className="skip" href="#main">Skip to the content</a>
    <header className="site-head"><a href="#top" className="brand">{NAME}</a>
      <nav aria-label="Main"><a href="#how">How it works</a><a href="#owner">Your side</a><a href="#safe">Safe payments</a><a href="#questions">Questions</a></nav></header>
    <main id="main">
      <section className="hero" id="top">
        <h1>Your customer says yes and pays on one page</h1>
        <div className="hero-side" id="try">
          <p>Send a private link instead of a PDF. They read the quote, pick options, accept with their name and pay the deposit. You see every step.</p>
          <Suspense><TryNote /></Suspense>
          <TryButtons />
          <p className="hero-small">Free demo. No sign-up, no real money.</p>
        </div>
        <HeroStick cents={1486000} />
      </section>
      <section className="how" id="how"><h2>What your customer does</h2><Story /></section>
      <section className="your-side" id="owner">
        <div><h2>You always know what to do next</h2><p>No more calling to ask whether the quote arrived. Your page tells you who has opened it, who has a question and who has paid, and puts the most urgent one on top.</p></div>
        <OfficeDemo />
      </section>
      <section className="safe" id="safe">
        <div><h2>Paid means paid</h2><p>The page never takes a browser’s word for a price or a payment. We tried to cheat it in six ways:</p></div>
        <dl>{TRIED.map(([what, then]) => <div key={what}><dt>{what}</dt><dd>{then}</dd></div>)}</dl>
        <p>Card numbers never reach this site. The payment company’s own page takes them.</p>
      </section>
      <section className="questions" id="questions"><h2>Questions</h2>
        <div>{QUESTIONS.map(([question, text]) => <details key={question} name="question"><summary>{question}</summary><p>{text}</p></details>)}</div></section>
      <section className="last"><Stick cents={1486000} seed="counterfoil" length={1300} split /><h2>Send yourself a quote</h2><p>Be the customer on the phone, and watch the owner’s page change.</p><TryButtons /></section>
    </main>
    <footer className="foot"><div><p><strong>Concept project</strong> by {MAKER.name}. The company, the customers and the prices are invented.</p>
      <p><a href={MAKER.site}>Portfolio</a><a href={MAKER.github}>GitHub</a><a href={MAKER.linkedin}>LinkedIn</a><a href={`mailto:${MAKER.email}`}>Email</a></p></div></footer>
  </>;
}
