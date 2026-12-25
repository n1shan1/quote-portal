"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { hundredths } from "@/lib/money";
import { closeQuote, remind, schedule } from "@/lib/owner";
import { askRefund, provider } from "@/lib/pay";
import { answer, createQuote, currentVersion, type LineInput, makeLink, type Refusal, saveDraft, sendDraft, stopLinks } from "@/lib/quotes";
import { ownerQuote, ownerWorkspace } from "@/lib/session";
import { siteUrl } from "@/lib/site";
import { endOfDay } from "@/lib/time";

export type Said = { ok: boolean; message: string } | null;
const GONE: Said = { ok: false, message: "This quote doesn’t exist any more." };
const say = (result: { ok: true } | Refusal, done: string): Said => { refresh(); return result.ok ? { ok: true, message: done } : { ok: false, message: result.message }; };

/** Every action looks the quote up in the visitor's own workspace first. */
// The forms name their quote in a hidden field. Never use action.bind() in a component instead: without JavaScript, React then
// makes a new promise on every try to draw the answer, and the server never stops trying.
const mine = (form: FormData) => ownerQuote(z.string().max(60).parse(form.get("quote")));

export async function sendReminder(_: Said, form: FormData): Promise<Said> {
  const quote = await mine(form);
  return quote ? say(await remind(db(), quote.id, new Date()), "Reminder sent. In the demo it stays here.") : GONE;
}
export async function reply(_: Said, form: FormData): Promise<Said> {
  const quote = await mine(form);
  return quote ? say(await answer(db(), quote.id, String(form.get("body") ?? ""), new Date()), "Answer sent.") : GONE;
}
export async function setStart(_: Said, form: FormData): Promise<Said> {
  const quote = await mine(form);
  return quote ? say(await schedule(db(), quote.id, String(form.get("date") ?? ""), new Date()), "The job is scheduled.") : GONE;
}
export async function close(_: Said, form: FormData): Promise<Said> {
  const quote = await mine(form);
  return quote ? say(await closeQuote(db(), quote.id, new Date()), "Closed.") : GONE;
}
export async function send(_: Said, form: FormData): Promise<Said> {
  const quote = await mine(form);
  return quote ? say(await sendDraft(db(), quote.id, new Date()), "Sent. Make a link for the customer.") : GONE;
}
export async function refund(_: Said, form: FormData): Promise<Said> {
  const quote = await mine(form);
  if (!quote) return GONE;
  const cents = hundredths(String(form.get("amount") ?? ""));
  if (!cents) return { ok: false, message: "Write an amount such as 250 or 99.50." };
  return say(await askRefund(db(), quote.id, z.string().max(60).parse(form.get("payment")), cents, provider(), new Date()), "Asked for. It counts once the payment company confirms it.");
}

export type NewLink = { url: string } | { problem: string } | null;
/** The link is shown this one time. Only its hash is stored. */
export async function newLink(_: NewLink, form: FormData): Promise<NewLink> {
  const quote = await mine(form);
  if (!quote || !await currentVersion(db(), quote.id)) return { problem: "Send the quote first." };
  const token = await makeLink(db(), quote.id, new Date());
  refresh();
  return { url: `${siteUrl()}/q/${token}` };
}
export async function endLinks(_: Said, form: FormData): Promise<Said> {
  const quote = await mine(form);
  if (!quote) return GONE;
  await stopLinks(db(), quote.id, new Date());
  refresh();
  return { ok: true, message: "All links are off. Make a new one when you need it." };
}

const text = (max: number) => z.string().trim().max(max);
const Draft = z.object({
  title: text(80).min(1), scope: text(1500).min(1), deposit: z.coerce.number().int().min(5).max(100), last: z.iso.date(),
  exclusions: text(1500), name: text(80).min(1).optional(), email: z.email().max(120).optional(), phone: text(30).optional(), address: text(160).optional(),
  lines: z.array(z.object({ name: text(80).min(1), detail: text(200), amount: text(12), unit: text(20), price: text(16), optional: z.boolean() })).min(1).max(40),
});
const WHERE: Record<string, string> = { title: "The title is missing.", scope: "Describe the work in a sentence or two.", deposit: "The deposit is a whole number from 5 to 100 percent.", last: "Choose the last day.", name: "The customer’s name is missing.", email: "This email address isn’t complete." };

export async function saveQuote(_: Said, form: FormData): Promise<Said> {
  const workspace = await ownerWorkspace(), exists = form.has("quote"), quote = exists ? await mine(form) : undefined;
  if (exists && !quote) return GONE;
  let lines: unknown;
  try { lines = JSON.parse(String(form.get("lines"))); } catch { return { ok: false, message: "The lines couldn’t be read. Load the page again." }; }
  const parsed = Draft.safeParse({ ...Object.fromEntries([...form].filter(([, value]) => typeof value === "string")), lines });
  if (!parsed.success) {
    const [place, row, field] = parsed.error.issues[0].path;
    return { ok: false, message: place === "lines" && typeof row === "number" ? `Line ${row + 1}: ${field === "name" ? "it needs a name." : "something is too long."}` : WHERE[String(place)] ?? "Something is missing or too long." };
  }
  const input = parsed.data, ready: LineInput[] = [];
  for (const [index, line] of input.lines.entries()) {
    const amount = hundredths(line.amount), price = hundredths(line.price);
    if (!amount || amount > 10_000_000) return { ok: false, message: `Line ${index + 1}: write the quantity as a number, such as 26 or 1.5.` };
    if (price === null || price > 10_000_000) return { ok: false, message: `Line ${index + 1}: write the price as a number, such as 95 or 9.25.` };
    ready.push({ name: line.name, detail: line.detail, unit: line.unit, hundredths: amount, unitCents: price, optional: line.optional });
  }
  const now = new Date(), endsAt = endOfDay(input.last);
  if (endsAt <= now) return { ok: false, message: "Choose a last day that is still to come." };
  if (!ready.some((line) => !line.optional && line.unitCents > 0)) return { ok: false, message: "Add at least one line that isn’t optional and has a price." };
  const saved = await db().tx(async (db): Promise<{ id: string } | NonNullable<Said>> => {
    let target = quote?.id;
    if (target && (await currentVersion(db, target))?.state === "accepted") return { ok: false, message: "The customer has accepted this quote, so it can’t change. Write a new quote for extra work." };
    if (!target) {
      if (!input.name || !input.email) return { ok: false, message: WHERE.name };
      target = await createQuote(db, workspace.id, { name: input.name, email: input.email, phone: input.phone ?? "", address: input.address ?? "" }, input.title, now);
    }
    await saveDraft(db, target, { scope: input.scope, exclusions: input.exclusions.split("\n").map((line) => line.trim()).filter(Boolean), depositPercent: input.deposit, endsAt, lines: ready }, now);
    if (form.get("then") !== "send") return { id: target };
    const sent = await sendDraft(db, target, now);
    return sent.ok ? { id: target } : { ok: false, message: sent.message };
  });
  if ("ok" in saved) return saved;
  redirect(`/owner/quotes/${saved.id}`);
}
