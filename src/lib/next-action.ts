import { shortMoney } from "./money";
import { DAY, dateOf, showShortDay } from "./time";

/** Everything that decides what the owner should do, in one flat record. */
export type Facts = {
  createdAt: string; closedAt: string | null; draft: number | null;
  version: number | null; sentAt: string | null; endsAt: string | null;
  openedAt: string | null; lastCustomerAt: string | null; waiting: "question" | "change" | null; waitingSince: string | null;
  remindedAt: string | null; reminders: number;
  acceptedAt: string | null; depositCents: number | null;
  paidAt: string | null; payStatus: "open" | "processing" | "paid" | "failed" | "expired" | null; payFailure: string | null; mismatch: number; extraCents: number;
  refundPending: number; refundFailed: number; refundedCents: number; paidCents: number;
  job: "ready" | "scheduled" | "cancelled" | null; startsOn: string | null;
};

export type Stage = "draft" | "sent" | "ended" | "accepted" | "paid" | "scheduled" | "refunded" | "closed";
export const STAGES: Record<Stage, string> = {
  draft: "Draft", sent: "Waiting for a yes", ended: "Ended", accepted: "Waiting for the deposit", paid: "Ready to schedule", scheduled: "Scheduled", refunded: "Refunded", closed: "Closed",
};

export function stageOf(facts: Facts, now: Date): Stage {
  if (facts.closedAt) return "closed";
  if (facts.job === "cancelled") return "refunded";
  if (facts.job === "scheduled") return "scheduled";
  if (facts.job === "ready") return "paid";
  if (facts.acceptedAt) return "accepted";
  if (!facts.version) return "draft";
  return new Date(facts.endsAt!) <= now ? "ended" : "sent";
}

export type Todo = "refund_extra" | "check_payment" | "retry_refund" | "answer" | "revise" | "schedule" | "send" | "remind_deposit" | "remind" | "renew";
/** `urgent` decides the order of the list. 0 means that nothing has to be done. */
export type NextAction = { todo: Todo | null; title: string; why: string; urgent: 0 | 1 | 2 | 3 };

/** Two days of silence before a reminder, two days between reminders, three at most. */
export const REMIND_AFTER = 2 * DAY, REMINDERS = 3, REMIND_GAP = DAY;

const wait = (title: string, why: string): NextAction => ({ todo: null, title, why, urgent: 0 });

/** The one thing to do next for a quote. Money that is wrong comes first, then people who wait, then work to plan. */
export function nextAction(facts: Facts, now: Date): NextAction {
  const stage = stageOf(facts, now);
  const since = (at: string | null) => (at ? now.getTime() - Date.parse(at) : 0);
  const days = (at: string | null) => { const n = Math.floor(since(at) / DAY); return n === 1 ? "1 day" : `${n} days`; };

  if (facts.extraCents > 0) return { todo: "refund_extra", title: "Send the second payment back", why: `The deposit was paid twice. ${shortMoney(facts.extraCents)} too much is with you.`, urgent: 3 };
  if (facts.mismatch && !facts.paidAt) return { todo: "check_payment", title: "Check this payment", why: "The amount that was paid isn't the amount of the deposit, so the job wasn't released.", urgent: 3 };
  if (facts.refundFailed && facts.refundedCents < facts.paidCents && !facts.refundPending) return { todo: "retry_refund", title: "The refund didn't go through", why: "The bank sent it back. Try again, or pay the customer another way.", urgent: 3 };
  if (stage === "closed") return wait("Nothing to do", "You closed this quote.");
  if (facts.waiting === "question") return { todo: "answer", title: "Answer the question", why: `The customer has been waiting for ${since(facts.waitingSince) < DAY ? "less than a day" : days(facts.waitingSince)}.`, urgent: 3 };
  if (facts.waiting === "change") return facts.acceptedAt
    ? { todo: "answer", title: "Answer the request", why: "The customer asks for a change after accepting. The accepted version stays as it is.", urgent: 3 }
    : { todo: "revise", title: "Change the quote", why: "The customer asked for something different. Send a new version, or answer why not.", urgent: 3 };

  switch (stage) {
    case "draft": return { todo: "send", title: "Send the quote", why: "It's written, but the customer can't see it yet.", urgent: 2 };
    case "paid": return facts.refundPending
      ? wait("Wait for the refund", "The bank is working on it.")
      : { todo: "schedule", title: "Schedule the job", why: "The deposit is in. Agree on a start day.", urgent: 3 };
    case "scheduled": return wait("Nothing to do", `The job ${facts.startsOn! < dateOf(now) ? "started" : "starts"} ${showShortDay(`${facts.startsOn}T12:00:00Z`)}.`);
    case "refunded": return wait("Nothing to do", "The deposit went back to the customer, and the job is cancelled.");
    case "accepted": {
      if (facts.payStatus === "processing") return wait("Wait for the bank", "The payment was started and takes a few days with this method.");
      const quiet = since((facts.remindedAt ?? "") > facts.acceptedAt! ? facts.remindedAt : facts.acceptedAt);
      if (facts.payFailure && quiet > DAY / 4) return { todo: "remind_deposit", title: "Help with the deposit", why: `${facts.payFailure} The customer may need another way to pay.`, urgent: 2 };
      if (facts.payFailure) return wait("Give it a moment", `${facts.payFailure} The customer can try another one.`);
      if (quiet > DAY && facts.reminders < REMINDERS) return { todo: "remind_deposit", title: "Ask for the deposit", why: `They accepted ${days(facts.acceptedAt)} ago and haven't paid the ${shortMoney(facts.depositCents ?? 0)} yet.`, urgent: 2 };
      if (facts.reminders >= REMINDERS) return { todo: null, title: "Call them", why: "Three reminders are enough. A call works better now.", urgent: 1 };
      return wait("Wait for the deposit", "They have just accepted.");
    }
    case "ended": return { todo: "renew", title: "Send a fresh version", why: `The quote ended ${days(facts.endsAt) === "0 days" ? "today" : `${days(facts.endsAt)} ago`} without an answer. Renew it or close it.`, urgent: 1 };
    default: {
      const left = Date.parse(facts.endsAt!) - now.getTime();
      const quiet = since([facts.remindedAt, facts.lastCustomerAt, facts.sentAt].reduce((latest, at) => ((at ?? "") > (latest ?? "") ? at : latest)));
      if (quiet > REMIND_AFTER && facts.reminders < REMINDERS) {
        if (left < 3 * DAY) return { todo: "remind", title: "Remind them before it ends", why: `The last day is ${showShortDay(facts.endsAt!)}.`, urgent: 2 };
        return facts.openedAt
          ? { todo: "remind", title: "Ask if they have questions", why: `They read it, and then nothing for ${days(facts.lastCustomerAt)}.`, urgent: 2 }
          : { todo: "remind", title: "Ask if it arrived", why: `Nobody has opened it in ${days(facts.sentAt)}.`, urgent: 2 };
      }
      if (facts.reminders >= REMINDERS && quiet > REMIND_AFTER) return { todo: null, title: "Call them", why: "Three reminders are enough. A call works better now.", urgent: 1 };
      return facts.openedAt ? wait("Wait for their answer", "They have read the quote.") : wait("Wait until they open it", "The quote is on its way.");
    }
  }
}
