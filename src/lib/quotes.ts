import type { Db } from "./db";
import { COMPANY } from "./company";
import { totals } from "./money";
import { addDays, showDay } from "./time";
import { hashToken, looksLikeToken, newId, newToken } from "./tokens";
import type { Line, Message } from "./words";

export type Version = {
  id: string; quoteId: string; number: number; state: "draft" | "sent" | "replaced" | "accepted";
  scope: string; exclusions: string[]; depositPercent: number; endsAt: string; createdAt: string; sentAt: string | null;
  lines: Line[]; chosen: string[];
};
export type Customer = { name: string; email: string; phone: string; address: string };
export type Quote = { id: string; workspaceId: string; number: number; title: string; star: boolean; createdAt: string; closedAt: string | null; customer: Customer };
export type Actor = "customer" | "owner" | "payments";

type VersionRow = Omit<Version, "exclusions" | "lines" | "chosen"> & { exclusions: string };
const VERSION = `id, quote_id AS "quoteId", number, state, scope, exclusions, deposit_percent AS "depositPercent", ends_at AS "endsAt", created_at AS "createdAt", sent_at AS "sentAt"`;

async function complete(db: Db, row: VersionRow | undefined): Promise<Version | undefined> {
  if (!row) return;
  const lines = await db.all<Omit<Line, "optional"> & { optional: number }>(
    `SELECT id, position, name, detail, unit, hundredths, unit_cents AS "unitCents", optional FROM line WHERE version_id = ? ORDER BY position`, row.id);
  return {
    ...row,
    exclusions: JSON.parse(row.exclusions) as string[],
    lines: lines.map((line) => ({ ...line, optional: line.optional === 1 })),
    chosen: (await db.all<{ id: string }>("SELECT line_id AS id FROM choice WHERE version_id = ?", row.id)).map((choice) => choice.id),
  };
}

/** The version the customer sees: the last one sent, or the accepted one. */
export const currentVersion = async (db: Db, quoteId: string) =>
  complete(db, await db.one<VersionRow>(`SELECT ${VERSION} FROM version WHERE quote_id = ? AND state IN ('sent', 'accepted')`, quoteId));
export const draftOf = async (db: Db, quoteId: string) =>
  complete(db, await db.one<VersionRow>(`SELECT ${VERSION} FROM version WHERE quote_id = ? AND state = 'draft'`, quoteId));
export const versionsOf = async (db: Db, quoteId: string) =>
  Promise.all((await db.all<VersionRow>(`SELECT ${VERSION} FROM version WHERE quote_id = ? ORDER BY number DESC`, quoteId)).map(async (row) => (await complete(db, row))!));

/** With a workspace, only a quote of that workspace is found. Every request of the owner passes it. */
export async function findQuote(db: Db, id: string, workspaceId?: string): Promise<Quote | undefined> {
  const row = await db.one<Customer & Omit<Quote, "customer" | "star"> & { star: number }>(
    `SELECT quote.id, quote.workspace_id AS "workspaceId", quote.number, title, star, created_at AS "createdAt", closed_at AS "closedAt", name, email, phone, address
     FROM quote JOIN customer ON customer.id = quote.customer_id WHERE quote.id = ?`, id);
  if (!row || (workspaceId !== undefined && row.workspaceId !== workspaceId)) return;
  const { name, email, phone, address, star, ...quote } = row;
  return { ...quote, star: star === 1, customer: { name, email, phone, address } };
}

export async function note(db: Db, quoteId: string, kind: string, actor: Actor, detail: Record<string, unknown>, now: Date) {
  await db.run("INSERT INTO activity (workspace_id, quote_id, kind, actor, detail, at) SELECT workspace_id, id, ?, ?, ?, ? FROM quote WHERE id = ?",
    kind, actor, JSON.stringify(detail), now.toISOString(), quoteId);
}

/** A text message the demo shows instead of sending. It never holds the private link, because only the link's hash may be stored. */
export async function post(db: Db, quoteId: string, kind: "quote" | "reminder" | "answer" | "receipt" | "refund", body: string, now: Date) {
  await db.run("INSERT INTO outbox (id, quote_id, kind, body, at) VALUES (?, ?, ?, ?, ?)", newId(), quoteId, kind, body, now.toISOString());
}

export type LineInput = { name: string; detail: string; unit: string; hundredths: number; unitCents: number; optional: boolean };
export type VersionInput = { scope: string; exclusions: string[]; depositPercent: number; endsAt: Date; lines: LineInput[] };

/** Writes the draft of a quote. A second call replaces the draft, never a version that was sent. */
export async function saveDraft(db: Db, quoteId: string, input: VersionInput, now: Date): Promise<string> {
  return await db.tx(async (db) => {
    await db.run("DELETE FROM version WHERE quote_id = ? AND state = 'draft'", quoteId);
    const { last } = (await db.one<{ last: number }>("SELECT coalesce(max(number), 0) AS last FROM version WHERE quote_id = ?", quoteId))!;
    const id = newId();
    await db.run("INSERT INTO version (id, quote_id, number, state, scope, exclusions, deposit_percent, ends_at, created_at) VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?)",
      id, quoteId, last + 1, input.scope, JSON.stringify(input.exclusions), input.depositPercent, input.endsAt.toISOString(), now.toISOString());
    if (input.lines.length) await db.run(
      `INSERT INTO line (id, version_id, position, name, detail, unit, hundredths, unit_cents, optional) VALUES ${input.lines.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`,
      ...input.lines.flatMap((line, position) => [newId(), id, position, line.name, line.detail, line.unit, line.hundredths, line.unitCents, line.optional ? 1 : 0]));
    return id;
  });
}

export async function createQuote(db: Db, workspaceId: string, customer: Customer, title: string, now: Date, number?: number, star = false): Promise<string> {
  return await db.tx(async (db) => {
    const customerId = newId(), id = newId();
    const next = number ?? (await db.one<{ next: number }>("SELECT coalesce(max(number), 1000) + 1 AS next FROM quote WHERE workspace_id = ?", workspaceId))!.next;
    await db.run("INSERT INTO customer (id, workspace_id, name, email, phone, address) VALUES (?, ?, ?, ?, ?, ?)", customerId, workspaceId, customer.name, customer.email, customer.phone, customer.address);
    await db.run("INSERT INTO quote (id, workspace_id, customer_id, number, title, star, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", id, workspaceId, customerId, next, title, star ? 1 : 0, now.toISOString());
    return id;
  });
}

export type Refusal = { ok: false; reason: "unknown" | "ended" | "replaced" | "expired" | "accepted" | "closed" | "options" | "total" | "name" | "consent" | "empty" | "limit"; message: string };
export const refuse = (reason: Refusal["reason"], message: string): Refusal => ({ ok: false, reason, message });

/** Sends the draft. The version before it stops being open in the same moment. */
export async function sendDraft(db: Db, quoteId: string, now: Date): Promise<{ ok: true; number: number } | Refusal> {
  return await db.tx(async (db) => {
    const quote = await findQuote(db, quoteId), draft = await draftOf(db, quoteId);
    if (!quote || !draft) return refuse("unknown", "There is nothing to send.");
    if (quote.closedAt) return refuse("closed", "This quote is closed.");
    if ((await currentVersion(db, quoteId))?.state === "accepted") return refuse("accepted", "The customer has accepted this quote, so it can't change. Write a new quote for extra work.");
    if (new Date(draft.endsAt) <= now) return refuse("expired", "Choose a last day that is still to come.");
    if (totals(draft.lines, [], draft.depositPercent).total <= 0) return refuse("empty", "Add at least one line that isn't optional and has a price.");
    await db.run("UPDATE version SET state = 'replaced' WHERE quote_id = ? AND state = 'sent'", quoteId);
    await db.run("UPDATE version SET state = 'sent', sent_at = ? WHERE id = ?", now.toISOString(), draft.id);
    await db.run("UPDATE link SET ends_at = ? WHERE quote_id = ? AND stopped_at IS NULL AND ends_at < ?", linkEnd(draft.endsAt), quoteId, linkEnd(draft.endsAt));
    await note(db, quoteId, "sent", "owner", { version: draft.number, total: totals(draft.lines, [], draft.depositPercent).total }, now);
    await post(db, quoteId, "quote", draft.number === 1
      ? `Hi ${firstName(quote)}, your quote for "${quote.title}" is ready. It is good through ${showDay(draft.endsAt)}. Your private link:`
      : `Hi ${firstName(quote)}, we changed your quote for "${quote.title}". This is version ${draft.number}. Your private link:`, now);
    return { ok: true, number: draft.number };
  });
}

const firstName = (quote: Quote) => quote.customer.name.split(" ")[0];

/** A link outlives the offer by 30 days, so a late customer reads "this quote has ended" and can ask for a new one. */
const linkEnd = (offerEnd: string) => addDays(new Date(offerEnd), 30).toISOString();
/** After the acceptance, the link leads to the receipt and the signed copy. */
export const ACCEPTED_LINK_DAYS = 180;

/** Returns the token once. From then on, only its hash exists. */
export async function makeLink(db: Db, quoteId: string, now: Date): Promise<string> {
  const token = newToken();
  const version = await currentVersion(db, quoteId);
  if (!version) throw new Error("A quote needs a sent version before it gets a link.");
  const after = version.state === "accepted" ? addDays(now, ACCEPTED_LINK_DAYS).toISOString() : linkEnd(version.endsAt);
  await db.run("INSERT INTO link (id, quote_id, token_hash, created_at, ends_at) VALUES (?, ?, ?, ?, ?)", newId(), quoteId, hashToken(token), now.toISOString(), after);
  return token;
}

export async function stopLinks(db: Db, quoteId: string, now: Date): Promise<number> {
  return await db.tx(async (db) => {
    const stopped = await db.run("UPDATE link SET stopped_at = ? WHERE quote_id = ? AND stopped_at IS NULL", now.toISOString(), quoteId);
    if (stopped) await note(db, quoteId, "links_stopped", "owner", { count: stopped }, now);
    return stopped;
  });
}
export const openLinks = async (db: Db, quoteId: string, now: Date) =>
  (await db.one<{ count: number }>("SELECT count(*) AS count FROM link WHERE quote_id = ? AND stopped_at IS NULL AND ends_at > ?", quoteId, now.toISOString()))!.count;

/** A guessed link and a link that has ended are different answers, but neither says anything about a quote. */
export async function openLink(db: Db, token: string, now: Date): Promise<{ ok: true; quoteId: string } | Refusal> {
  const link = looksLikeToken(token) ? await db.one<{ quoteId: string; endsAt: string; stoppedAt: string | null }>(
    `SELECT quote_id AS "quoteId", ends_at AS "endsAt", stopped_at AS "stoppedAt" FROM link WHERE token_hash = ?`, hashToken(token)) : undefined;
  if (!link) return refuse("unknown", "This link doesn't lead to a quote.");
  if (link.stoppedAt || new Date(link.endsAt) <= now) return refuse("ended", `This link has ended. Ask ${COMPANY.name} for a new one.`);
  return { ok: true, quoteId: link.quoteId };
}

/** Finds what the customer may still decide on, or says why not. */
export async function openOffer(db: Db, token: string, versionId: string, now: Date): Promise<{ ok: true; quote: Quote; version: Version } | Refusal> {
  const link = await openLink(db, token, now);
  if (!link.ok) return link;
  const quote = (await findQuote(db, link.quoteId))!, version = await currentVersion(db, link.quoteId);
  if (!version || version.id !== versionId) return refuse("replaced", `${COMPANY.name} has sent a newer version. Please read that one first.`);
  if (version.state === "accepted") return refuse("accepted", "This quote is already accepted.");
  if (quote.closedAt) return refuse("closed", `${COMPANY.name} has closed this quote. Call them if you still want the work done.`);
  if (new Date(version.endsAt) <= now) return refuse("expired", `This quote ended on ${showDay(version.endsAt)}. Ask for a fresh one.`);
  return { ok: true, quote, version };
}

/** Only the optional lines of this very version can be chosen. */
export function readChoice(version: Version, asked: string[]): string[] | null {
  const allowed = new Set(version.lines.filter((line) => line.optional).map((line) => line.id));
  const chosen = [...new Set(asked)];
  return chosen.every((id) => allowed.has(id)) ? chosen : null;
}

export async function saveChoice(db: Db, version: Version, chosen: string[]) {
  await db.run("DELETE FROM choice WHERE version_id = ?", version.id);
  for (const id of chosen) await db.run("INSERT INTO choice (version_id, line_id) VALUES (?, ?)", version.id, id);
}

/** Remembers which options are ticked, and answers with the price of the saved lines. */
export async function choose(db: Db, token: string, versionId: string, asked: string[], now: Date): Promise<{ ok: true; total: number; deposit: number } | Refusal> {
  return await db.tx(async (db) => {
    const offer = await openOffer(db, token, versionId, now);
    if (!offer.ok) return offer;
    const chosen = readChoice(offer.version, asked);
    if (!chosen) return refuse("options", "One of these options isn't part of the quote.");
    const sum = totals(offer.version.lines, chosen, offer.version.depositPercent);
    const before = new Set(offer.version.chosen), names = (ids: string[]) => offer.version.lines.filter((line) => ids.includes(line.id)).map((line) => line.name);
    const added = chosen.filter((id) => !before.has(id)), removed = offer.version.chosen.filter((id) => !chosen.includes(id));
    if (added.length || removed.length) {
      await saveChoice(db, offer.version, chosen);
      // One entry for a customer who ticks back and forth, not twenty.
      const last = await db.one<{ seq: number; kind: string; at: string }>("SELECT seq, kind, at FROM activity WHERE quote_id = ? ORDER BY seq DESC LIMIT 1", offer.quote.id);
      if (last?.kind === "chose" && now.getTime() - Date.parse(last.at) < 600_000) await db.run("DELETE FROM activity WHERE seq = ?", last.seq);
      await note(db, offer.quote.id, "chose", "customer", { options: names(chosen), total: sum.total }, now);
    }
    return { ok: true, total: sum.total, deposit: sum.deposit };
  });
}

/** Counts a visit. Called by a script in the visible page, because messaging apps load a link too, to draw a preview. */
export async function countVisit(db: Db, token: string, now: Date) {
  await db.tx(async (db) => {
    const link = await openLink(db, token, now);
    if (!link.ok) return;
    const last = await db.one<{ at: string }>("SELECT at FROM activity WHERE quote_id = ? AND actor = 'customer' ORDER BY seq DESC LIMIT 1", link.quoteId);
    if (last && now.getTime() - Date.parse(last.at) < 1_800_000) return;
    await note(db, link.quoteId, "opened", "customer", { version: (await currentVersion(db, link.quoteId))?.number }, now);
  });
}

const MESSAGES_A_DAY = 20;

export async function ask(db: Db, token: string, kind: "question" | "change", body: string, now: Date): Promise<{ ok: true } | Refusal> {
  return await db.tx(async (db) => {
    const link = await openLink(db, token, now);
    if (!link.ok) return link;
    const text = body.trim();
    if (!text) return refuse("empty", "Write your message first.");
    if (text.length > 1000) return refuse("empty", "Please keep it under 1,000 characters.");
    const { count } = (await db.one<{ count: number }>("SELECT count(*) AS count FROM message WHERE quote_id = ? AND sender = 'customer' AND at > ?", link.quoteId, addDays(now, -1).toISOString()))!;
    if (count >= MESSAGES_A_DAY) return refuse("limit", `That's a lot of messages for one day. Call ${COMPANY.phone.text} instead.`);
    await db.run("INSERT INTO message (id, quote_id, sender, kind, body, at) VALUES (?, ?, 'customer', ?, ?, ?)", newId(), link.quoteId, kind, text, now.toISOString());
    await note(db, link.quoteId, kind, "customer", { body: text }, now);
    return { ok: true };
  });
}

export async function answer(db: Db, quoteId: string, body: string, now: Date): Promise<{ ok: true } | Refusal> {
  const text = body.trim();
  if (!text || text.length > 1000) return refuse("empty", text ? "Please keep it under 1,000 characters." : "Write your answer first.");
  return await db.tx(async (db) => {
    const quote = (await findQuote(db, quoteId))!;
    await db.run("INSERT INTO message (id, quote_id, sender, kind, body, at) VALUES (?, ?, 'owner', 'answer', ?, ?)", newId(), quoteId, text, now.toISOString());
    await note(db, quoteId, "answer", "owner", { body: text }, now);
    await post(db, quoteId, "answer", `Hi ${firstName(quote)}, we answered your message about quote ${quote.number}: "${text}"`, now);
    return { ok: true };
  });
}

export const messagesOf = (db: Db, quoteId: string) => db.all<Message>("SELECT id, sender, kind, body, at FROM message WHERE quote_id = ? ORDER BY at, seq", quoteId);

