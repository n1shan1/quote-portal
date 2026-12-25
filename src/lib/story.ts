import type { Activity } from "./owner";
import { shortMoney } from "./money";
import { showShortDay } from "./time";

export type Told = { title: string; detail?: string; tone?: "good" | "bad" };
const cash = (value: unknown) => shortMoney(Number(value));

/** One line of the timeline in plain words. */
export function tell({ kind, detail }: Pick<Activity, "kind" | "detail">, customer: string): Told {
  const who = customer.split(" ")[0];
  switch (kind) {
    case "sent": return { title: `You sent version ${detail.version}`, detail: `${cash(detail.total)} before options` };
    case "opened": return { title: `${who} opened the quote`, detail: detail.version ? `Version ${detail.version}` : undefined };
    case "chose": return { title: (detail.options as string[]).length ? `${who} chose options` : `${who} took all options out`, detail: [...(detail.options as string[]), `now ${cash(detail.total)}`].join(", ") };
    case "question": return { title: `${who} asked a question`, detail: String(detail.body) };
    case "change": return { title: `${who} wants a change`, detail: String(detail.body) };
    case "answer": return { title: "You answered", detail: String(detail.body) };
    case "reminded": return { title: "You sent a reminder", detail: detail.about === "deposit" ? "About the deposit" : "About the quote" };
    case "accepted": return { title: `${who} accepted version ${detail.version}`, detail: `${cash(detail.total)}, signed by ${detail.name}`, tone: "good" };
    case "pay_started": return { title: `${who} went to the payment page`, detail: `${cash(detail.amount)} deposit` };
    case "pay_failed": return { title: "The payment didn’t go through", detail: String(detail.reason), tone: "bad" };
    case "pay_waiting": return { title: "The payment is on its way", detail: "This method takes a few days" };
    case "paid": return { title: "The deposit is paid", detail: `${cash(detail.amount)}, confirmed by the payment company`, tone: "good" };
    case "paid_twice": return { title: "The deposit was paid a second time", detail: `${cash(detail.amount)} should go back`, tone: "bad" };
    case "pay_mismatch": return { title: "A payment with the wrong amount came in", detail: `Expected ${cash(detail.expected)}, got ${cash(detail.got)}`, tone: "bad" };
    case "refund_asked": return { title: "You asked for a refund", detail: cash(detail.amount) };
    case "refunded": return { title: "The refund is on the card", detail: cash(detail.amount) };
    case "refund_failed": return { title: "The refund didn’t go through", detail: cash(detail.amount), tone: "bad" };
    case "scheduled": return { title: "You scheduled the job", detail: `Starts ${showShortDay(`${detail.date}T12:00:00Z`)}`, tone: "good" };
    case "links_stopped": return { title: "You turned the links off" };
    case "closed": return { title: "You closed the quote" };
    default: return { title: kind };
  }
}
