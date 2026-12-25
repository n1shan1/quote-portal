# Counterfoil

A private quote page for a service company. The customer opens a link, picks options, accepts with their name and pays the deposit. The owner sees every step and what to do next. **Concept project:** Harrow & Pike Roofing, its customers and its prices are invented.

**The idea:** a counterfoil is the half of a receipt that you keep. The oldest ones were tally sticks: the sum was cut across a piece of wood, the wood was split, and only the two halves of the same stick fit together. Here the price is cut into a stick. Every option adds notches. Accepting splits it, and each side keeps a half.

![Both sides at once: the customer has accepted on the phone, and the owner's page shows it](docs/media/desktop-both-sides.webp)

A recording of 46 seconds is in [docs/media/demo.webm](docs/media/demo.webm). The case study is in [docs/case-study.md](docs/case-study.md).

## What is real, and what isn't

- **Real Stripe was never run.** There is no Stripe account behind this project. The payment page is a simulated one. It takes only Stripe's published test cards, and it calls the real webhook route with an event signed the way Stripe signs. The client for Stripe itself is written and tested against a stand-in, not against Stripe.
- **No text messages or emails leave the app.** The owner's page shows what would be sent.
- **A typed name is not a signature everywhere.** Rules for electronic signatures differ from place to place and by kind of contract. Have a lawyer check the wording before a real customer accepts anything with it. The sentence is in `src/lib/words.ts`.

## Run it

Node 26 or later. There is no database server, no account and no key: on your computer, the database is a file. With `DATABASE_URL`, the app uses Postgres instead.

```bash
npm install
npm run dev
```

Open http://localhost:3020.

| Command | What it does |
| --- | --- |
| `npm run typecheck`, `npm run lint` | Types and lint |
| `npm test` | Unit tests, on SQLite |
| `TEST_DATABASE_URL=… npm test` | The same tests on Postgres. The name of the database must contain "test" |
| `npm run test:e2e` | Builds, then runs the browser tests on port 3140 |
| `npm run pictures`, `npm run record` | Takes the pictures and the recording again, from the built app |

All settings are optional. They are listed in [.env.example](.env.example).

## Demo in three minutes

1. Choose **Try both sides** on a wide screen. On a phone, choose **Be the customer**.
2. Tick **Thicker shingles** and **Gutter guards**. The stick gets new notches, and the owner's page names the options two seconds later.
3. Type a name, tick the sentence and accept. The stick splits.
4. Pay the deposit with the card that is filled in. Try **How should the confirmation arrive?** first, and choose *Eight seconds late* or *Twice*.
5. On the owner's page, the next step is now **Schedule the job**. Choose a day, and the customer's page says when you start.
6. Open **Quotes**. The three customers on top can't wait. Open Simone Laurent, change the quote and send the new version.

Each visitor gets an office of their own with 24 quotes from the last 90 days. It is deleted after a day at the latest.

## How it is built

```mermaid
flowchart LR
  phone["Customer's page<br/>/q/token"] -- "options, name" --> rules
  office["Owner's page<br/>/owner"] -- "versions, answers, refunds" --> rules
  rules["Rules in src/lib<br/>totals, versions, acceptance"] <--> db[("Postgres online<br/>SQLite on your computer")]
  rules -- "amount from the acceptance" --> pay["Payment page<br/>simulated, or Stripe"]
  phone -- "card" --> pay
  pay -- "signed event" --> hook["/api/stripe/webhook"]
  hook -- "paid, failed, refunded" --> db
  db -. "asked every 2 seconds" .-> phone & office
```

- **Next.js 16, React 19, plain CSS and Zod.** No other runtime packages. The stick, the PDF files and the Stripe client are written for this project.
- **Postgres online, SQLite on your computer.** The tables are written once in `src/lib/schema.ts`. Only the triggers exist twice. The unit tests run on both, so a difference shows up before a visitor finds it.
- **Transactions on Postgres are serializable.** When two get in each other's way, one starts again. That is why a transaction only reads and writes, and never calls anybody.
- **A demo is prepared in memory.** 90 days of invented work are more than a thousand small steps. They run in an SQLite database in memory, and the result goes to Postgres in about 30 statements.
- **The customer's page works without JavaScript**, from the options to the receipt. Only the quote editor of the owner needs it.

### What the server never takes from the browser

| Rule | Where |
| --- | --- |
| Links have 32 random bytes. Only a SHA-256 hash is stored, so a copy of the database opens no quote. | `src/lib/tokens.ts`, `src/lib/quotes.ts` |
| Totals are whole cents, added up from the saved lines. The browser sends the total it showed. If it differs, the acceptance is refused. | `src/lib/accept.ts` |
| A version that was sent can't change. Database triggers refuse it, also when the code has a mistake. | `src/lib/schema.ts` |
| An acceptance keeps the version, name, time, sentence, options, totals and a fingerprint of all of it. The PDF is made from that. | `src/lib/accept.ts`, `src/lib/documents.ts` |
| A deposit is paid only after a signed event with the right amount and currency. Coming back from the payment page changes nothing. | `src/lib/pay/events.ts` |
| Each event is stored with its ID in the same transaction as its effect. The second copy does nothing, and paid stays paid when an older failure arrives late. | `src/lib/pay/events.ts` |
| Card numbers never reach this server. The simulated page compares them in the browser and sends the name of the test case. | `src/components/checkout.tsx` |

## Measured

On an Apple M2 with a production build, 25 December 2026:

| Check | Result |
| --- | --- |
| Unit tests | 124 pass on SQLite, the same 124 on Postgres |
| Browser tests | 70 pass: every page at 360, 768 and 1440 px with axe, the whole way by keyboard, without JavaScript, with less motion and with the processor slowed six times, and every attack from the first page. 7 more are skipped, because they are meant for the other screen size |
| Largest paint, simulated phone | 0.8 s on the first page and on a quote (middle of three runs, 1.6 Mbit/s, processor slowed four times, server on the same computer) |
| Layout shift | 0.006 on the first page, 0 on a quote |
| Frames while scrolling the first page | 60 per second in headless Chrome, also on a phone size with the processor slowed four times |

Not measured or tried: real phones, Safari and Firefox, screen readers by ear, many visitors at once, and Stripe.

## Decisions

- **The browser sends the total it showed.** It is a question, not a price: "is this still right?" If the owner sent a new version a second ago, nobody accepts something they haven't read.
- **A new version is announced, not swapped in.** Whoever is reading keeps the text until they ask for the new one. The old one can't be accepted any more.
- **"Opened" is counted by the visible page.** Messaging apps load links for their previews, and that isn't a customer.
- **The payment company never sees the private link.** It sends the customer back to `/paid`, which finds the link in a cookie.
- **The owner's list is ordered by what can't wait.** A question, a wish for a change and a paid deposit without a date come before every reminder. `src/lib/next-action.ts` is the whole rule.
- **No change after acceptance.** Extra work gets a new quote. A client may want change orders instead.
- **Refunds count once the payment company confirms them.** Until then the page says that the money is on its way back.

## Before real customers can use it

- **There is no login.** The owner's cookie stands where a login belongs (`src/lib/session.ts`).
- **Stripe has to be tried.** Put a test key and a webhook secret into the environment, point Stripe to `/api/stripe/webhook`, and go through paid, declined, late and refunded. Live keys are refused by the code.
- **The limit on new demos goes by address.** Behind a proxy, `CLIENT_IP_HEADER` must name the header that the proxy sets. Without one, all visitors share the limit of 20 an hour.

## Known limits

- The simulated payment company keeps late confirmations in memory. If the server stops within those eight seconds, one is lost. Stripe would send it again.
- The owner's own look at a private link counts as opened.
- The PDF files know Western European letters. Others lose their accent or become a question mark.
- Pages ask every two seconds whether something happened. That is fine for a demo, and wasteful for thousands of visitors.
- Prices are in US dollars, and times are shown for Ohio. There is no tax line.
- The name was searched on the web, and no company or app with it turned up. That is not a trademark check.

## Files

| Path | What is in it |
| --- | --- |
| `src/lib/` | The rules: quotes, versions, acceptance, next action, demo data |
| `src/lib/pay/` | The interface to a payment company, Stripe, the simulated one, and what events do |
| `src/app/q/[token]/`, `src/components/sheet.tsx` | The customer's page |
| `src/app/owner/` | The owner's list, quote and editor |
| `src/components/stick.tsx`, `src/lib/stick.ts` | The tally stick |
| `tests/`, `e2e/` | Unit and browser tests |

Tally sticks: [Science Museum](https://collection.sciencemuseumgroup.org.uk/objects/co60506/tally-sticks-medieval-exchequer-tallies), [Wikipedia](https://en.wikipedia.org/wiki/Tally_stick). Fonts: Gasoek One and Rethink Sans, both under the SIL Open Font License.
