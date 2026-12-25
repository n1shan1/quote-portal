# A quote that a customer can accept and pay in one place

**Concept project** | Sales system

Counterfoil turns a roofing quote into a private page. The customer picks options, accepts with their name and pays the deposit. The owner sees what to do next.

[Live demo](https://counterfoil-quotes.vercel.app) | [46-second video](media/demo.webm) | Source code: private, on request

![The customer has accepted on the phone, and the owner's page shows it](media/desktop-both-sides.webp)

## The problem

A quote often goes out as a PDF. Then nobody knows whether it was opened, which version was agreed on, or why the deposit hasn't come. The owner calls to ask, and the customer looks for the email.

## What I built

- A phone page with the work, optional extras, a deposit and a message box
- Acceptance that locks the version and makes a signed PDF
- A test payment that counts only after a verified confirmation
- An owner's page with a live timeline and one clear next step

## Try it

1. Choose *Try both sides*.
2. Tick an option, type a name and accept.
3. Pay with the test card, and watch the owner's page change to *Schedule the job*.

## Key decisions

**The server adds up the price.** The browser only says which total it showed. If that is out of date, the acceptance is refused. Some customers must read a page twice.

**Late and repeated confirmations are normal.** The simulated payment company can send both. I gave up a quick fake "paid" screen for one that tells the truth.

**No Stripe account.** The simulated page uses the real webhook route. The Stripe client is written, but it hasn't run against Stripe.

## What went wrong

A browser test without JavaScript stopped the whole server. When a form was refused, React tried to draw the answer again and again, because my code made a new promise each time. I paused the stuck server to see where it was, moved the values into hidden fields, and added a test for the refused forms on both sides.

## Results I measured

| Check | Result | How it was tested |
|---|---|---|
| Rules | 124 unit tests pass, on SQLite and on Postgres | Node 26, 25 December 2026 |
| Whole journeys | 70 browser tests pass | Chrome, 360 to 1440 px, with axe |
| Largest paint | 0.8 s | Simulated phone, local server, middle of 3 runs |

## What a client version would add

- Stripe, tried from end to end
- A login
- Wording for signatures that a lawyer has checked

## Built with

Next.js, React, TypeScript, Postgres, SQLite, Zod, Playwright

## Need something similar?

[LinkedIn](https://www.linkedin.com/in/nishantdev/) | [GitHub](https://github.com/n1shan1) | [Portfolio](https://www.nishantdev.online/)
