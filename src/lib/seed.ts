import type { Db, Value } from "./db";
import { accept } from "./accept";
import { totals } from "./money";
import { closeQuote, remind, schedule } from "./owner";
import { applyEvent } from "./pay/events";
import { answer, ask, choose, countVisit, createQuote, currentVersion, type LineInput, makeLink, note, saveDraft, sendDraft, type VersionInput } from "./quotes";
import { addDays, DAY, dateOf, endOfDay } from "./time";
import { newId } from "./tokens";

/** The same numbers every time, so every demo looks the same. */
function numbers(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const line = (name: string, detail: string, amount: number, unit: string, dollars: number, optional = false): LineInput =>
  ({ name, detail, unit, hundredths: Math.round(amount * 100), unitCents: Math.round(dollars * 100), optional });

const SKYLIGHT = line("New bathroom skylight", "Same size, double glass, with its own flashing kit", 1, "piece", 1180, true);
const HERO: Omit<VersionInput, "endsAt"> = {
  scope: "We take the old roof off down to the boards, check the boards, and put a new one on. Two to three days of work, weather permitting. We cover your garden beds and collect the nails with a magnet every evening.",
  exclusions: ["More than two rotten roof boards. Each one after that costs $95, and we ask you first.", "Painting and drywall inside the house", "Taking down a satellite dish or solar panels"],
  depositPercent: 30,
  lines: [
    line("Take off the old roof", "One layer of shingles, down to the boards", 26, "squares", 95),
    line("Protection under the shingles", "Ice and water shield at the edges, underlayment everywhere else", 26, "squares", 78),
    line("New shingles, laid", "Architectural shingles in weathered gray", 26, "squares", 325),
    line("Ridge vent", "Lets the attic breathe along the whole ridge", 42, "feet", 11.5),
    line("New flashing", "Around the chimney and three pipes", 1, "set", 690),
    line("Permit, dumpster and cleanup", "Everything leaves with us", 1, "set", 739),
    line("Thicker shingles", "Heavier, with a deeper shadow line, instead of the standard ones", 26, "squares", 88, true),
    line("Gutter guards", "Keep the leaves out on all four sides", 140, "feet", 9.25, true),
    SKYLIGHT,
  ],
};

type Kind = "roof" | "repair" | "gutters" | "flat" | "storm";
/** Prices per square move a little from house to house, always by the same amounts. */
function work(kind: Kind, size: number, next: () => number): Omit<VersionInput, "endsAt"> {
  const near = (dollars: number) => Math.round(dollars * (0.94 + next() * 0.12));
  switch (kind) {
    case "roof": return { scope: "A new roof from the boards up. We protect the garden, carry everything away and sweep for nails.", exclusions: ["More than two rotten roof boards", "Painting and drywall inside the house"], depositPercent: 30, lines: [
      line("Take off the old roof", "One layer, down to the boards", size, "squares", near(95)), line("Protection under the shingles", "Ice and water shield and underlayment", size, "squares", near(78)),
      line("New shingles, laid", "Architectural shingles", size, "squares", near(325)), line("Permit, dumpster and cleanup", "Everything leaves with us", 1, "set", near(720)),
      line("Gutter guards", "On all sides of the house", size * 5, "feet", 9.25, true), line("Ridge vent", "Lets the attic breathe", 40, "feet", 11.5, true)] };
    case "repair": return { scope: "We find the leak, open the roof around it, and close it with new material.", exclusions: ["Water damage inside the house"], depositPercent: 50, lines: [
      line("Find and open the leak", "Includes a water test", 1, "visit", near(280)), line("Repair", "New shingles, underlayment and nails", size, "squares", near(410)),
      line("New pipe boot", "Rubber, with a metal base", 1, "piece", near(145), true)] };
    case "gutters": return { scope: "New seamless gutters, cut to length at your house.", exclusions: ["Painting the boards behind the gutters"], depositPercent: 40, lines: [
      line("Take down the old gutters", "And carry them away", size, "feet", 2.5), line("Seamless gutters", "Six inches, aluminum", size, "feet", near(14)), line("Downspouts", "With new brackets", 4, "pieces", near(120)),
      line("Gutter guards", "Keep the leaves out", size, "feet", 9.25, true)] };
    case "flat": return { scope: "A new rubber membrane for a flat roof, glued and sealed at the edges.", exclusions: ["Changes to the drains"], depositPercent: 30, lines: [
      line("Remove the old membrane", "Down to the deck", size, "squares", near(120)), line("Insulation board", "One inch", size, "squares", near(165)), line("Rubber membrane", "Glued, with new edge metal", size, "squares", near(540)),
      line("Second layer of insulation", "Another inch", size, "squares", near(150), true)] };
    case "storm": return { scope: "We close what the storm opened and match the shingles as closely as we can.", exclusions: ["An exact color match on an old roof"], depositPercent: 50, lines: [
      line("Emergency tarp", "Already in place", 1, "visit", near(350)), line("Replace torn shingles", "With new underlayment", size, "squares", near(420)), line("Reset loose flashing", "At the wall and the chimney", 1, "set", near(310)),
      line("Hail inspection with photos", "For your insurance", 1, "report", near(190), true)] };
  }
}

type End = "scheduled" | "paid" | "unpaid" | "declined" | "question" | "change" | "unopened" | "quiet" | "ending" | "ended" | "closed" | "draft" | "refunded" | "part";
/** Name, address, title, kind, size, how many days ago it was sent, and how it went. */
const PEOPLE: [string, string, string, Kind, number, number, End][] = [
  ["Marcus Bell", "77 Tanager Lane, Gahanna, OH", "New roof with gutter guards", "roof", 24, 88, "scheduled"],
  ["Irene Kowalski", "2 Quarry Bend, Dublin, OH", "Leak above the kitchen", "repair", 2, 85, "scheduled"],
  ["Teo Navarro", "519 Birchline Road, Hilliard, OH", "Seamless gutters", "gutters", 150, 81, "closed"],
  ["Priya Raman", "36 Copperfield Way, Westerville, OH", "Roof after the hail", "storm", 5, 77, "scheduled"],
  ["Owen Fitch", "1204 Stillwater Drive, Powell, OH", "New roof on a ranch house", "roof", 31, 72, "scheduled"],
  ["Grace Odom", "8 Lantern Hill, Bexley, OH", "Garage roof, flat", "flat", 6, 69, "refunded"],
  ["Harold Yates", "245 Mossback Street, Columbus, OH", "Leak at the chimney", "repair", 3, 63, "closed"],
  ["Lena Brandt", "61 Fernhollow Court, Worthington, OH", "New roof and ridge vent", "roof", 22, 58, "scheduled"],
  ["Sam Delacroix", "930 Orchard Gate, Reynoldsburg, OH", "Gutters at the back", "gutters", 90, 54, "ended"],
  ["Nora Whelan", "17 Pebble Rise, Grove City, OH", "Torn shingles after the storm", "storm", 3, 49, "scheduled"],
  ["Victor Amadi", "402 Hollis Avenue, Columbus, OH", "New roof on a double", "roof", 34, 44, "closed"],
  ["June Castellano", "55 Winterberry Path, Pickerington, OH", "Porch roof, flat", "flat", 4, 38, "part"],
  ["Ravi Menon", "128 Millrace Lane, Upper Arlington, OH", "Leak around the skylight", "repair", 2, 33, "ended"],
  ["Beth Sorensen", "6 Juniper Close, New Albany, OH", "New roof on a farmhouse", "roof", 38, 27, "scheduled"],
  ["Carl Dupree", "711 Alder Street, Columbus, OH", "Seamless gutters", "gutters", 180, 17, "paid"],
  ["Mina Okafor", "23 Saddlebrook Road, Canal Winchester, OH", "New roof with ridge vent", "roof", 27, 12, "unpaid"],
  ["Joel Harker", "340 Cinder Lane, Hilliard, OH", "Hail damage on the north side", "storm", 6, 10, "ending"],
  ["Tessa Lindqvist", "9 Overlook Terrace, Dublin, OH", "New roof on a bungalow", "roof", 19, 8, "quiet"],
  ["Andre Mitchell", "88 Bramble Court, Gahanna, OH", "Flat roof over the studio", "flat", 8, 6, "question"],
  ["Paula Reyes", "1510 Kestrel Road, Westerville, OH", "Leak in the attic", "repair", 2, 5, "declined"],
  ["Hugh Abernathy", "44 Ledger Street, Columbus, OH", "New roof with gutter guards", "roof", 29, 4, "unopened"],
  ["Simone Laurent", "302 Hawthorn Loop, Powell, OH", "Gutters and downspouts", "gutters", 130, 3, "change"],
  ["Kenji Ito", "19 Fallow Field, Worthington, OH", "Porch roof after the storm", "storm", 2, 0, "draft"],
];

/** Moves a moment into the working day in Ohio: nobody plans roofs at midnight. */
function atWork(at: Date): Date {
  const morning = Date.parse(`${dateOf(at)}T13:00:00Z`), after = at.getTime() - morning;
  if (after < 0) return new Date(morning + (at.getTime() % 3_600_000));
  return after < 10 * 3_600_000 ? at : new Date(morning + DAY + (at.getTime() % 3_600_000));
}

/** The copy goes the way every quote goes, from draft to sent to accepted, because the database accepts no other. */
export async function copyWorkspace(from: Db, to: Db) {
  type Row = Record<string, Value>;
  const read = (table: string, rest = "") => from.all<Row>(`SELECT * FROM ${table} ${rest}`);
  const write = async (table: string, rows: Row[]) => {
    if (!rows.length) return;
    // The database numbers its own rows.
    const names = Object.keys(rows[0]).filter((name) => name !== "seq"), marks = `(${names.map(() => "?").join(", ")})`;
    await to.run(`INSERT INTO ${table} (${names.join(", ")}) VALUES ${rows.map(() => marks).join(", ")}`, ...rows.flatMap((row) => names.map((name) => row[name])));
  };
  const move = async (state: string, rows: Row[]) => {
    if (rows.length) await to.run(`UPDATE version SET state = ? WHERE id IN (${rows.map(() => "?").join(", ")})`, state, ...rows.map(({ id }) => id));
  };
  for (const table of ["customer", "quote"]) await write(table, await read(table));
  const versions = await read("version"), lines = await read("line"), choices = await read("choice");
  for (const number of [...new Set(versions.map((version) => Number(version.number)))].sort((a, b) => a - b)) {
    const now = versions.filter((version) => version.number === number), of = (rows: Row[]) => rows.filter((row) => now.some(({ id }) => id === row.version_id));
    await write("version", now.map((version) => ({ ...version, state: "draft" })));
    await write("line", of(lines));
    await move("sent", now.filter(({ state }) => state !== "draft"));
    await write("choice", of(choices));
    for (const state of ["replaced", "accepted"]) await move(state, now.filter((version) => version.state === state));
  }
  for (const table of ["link", "acceptance", "job"]) await write(table, await read(table));
  await write("payment", await read("payment", "ORDER BY seq"));
  await write("refund", await read("refund"));
  for (const table of ["message", "outbox", "activity"]) await write(table, await read(table, "ORDER BY seq"));
}

/** Fills a new workspace with 90 days of work, through the same functions that visitors use. Returns the quote of the story. */
export async function seed(db: Db, workspaceId: string, now: Date): Promise<string> {
  return await db.tx(async (db) => {
    const next = numbers(1826);
    for (const [index, [name, address, title, kind, size, daysAgo, end]] of PEOPLE.entries()) await (async () => {
      const minutes = (n: number) => n * 60_000;
      // Office hours in Ohio, whatever the time is now.
      const start = new Date(Math.min(Date.parse(`${dateOf(addDays(now, -daysAgo))}T14:00:00Z`) + minutes(Math.floor(next() * 300)), now.getTime() - minutes(90 + index)));
      let clock = start.getTime();
      const later = (ms: number) => new Date((clock = Math.max(clock, Math.min(atWork(new Date(clock + ms)).getTime(), now.getTime() - minutes(5)))));
      const customer = { name, address, phone: `(614) 555-01${String(43 + index)}`, email: `${name.toLowerCase().replace(" ", ".")}@example.com` };
      const id = await createQuote(db, workspaceId, customer, title, start, 1024 + index);
      const good = end === "ending" ? 2 : end === "ended" || end === "closed" ? -daysAgo + 14 : 21 - Math.min(daysAgo, 12);
      await saveDraft(db, id, { ...work(kind, size, next), endsAt: endOfDay(dateOf(addDays(now, good))) }, start);
      if (end === "draft") return;
      await sendDraft(db, id, later(minutes(25)));
      if (end === "unopened") return;
      const token = await makeLink(db, id, later(minutes(1)));
      await countVisit(db, token, later(minutes(40 + Math.floor(next() * 500))));
      const version = (await currentVersion(db, id))!, options = version.lines.filter((one) => one.optional).map((one) => one.id);
      const chosen = options.filter(() => next() > 0.45);
      await choose(db, token, version.id, chosen, later(minutes(3)));
      if (end === "question") return void await ask(db, token, "question", "Does the price include new insulation, or is that the extra option?", later(DAY / 2));
      if (end === "change") return void await ask(db, token, "change", "Could you leave out the back of the garage? We may take that down next year.", later(DAY / 3));
      if (end === "quiet") return;
      if (end === "ending") return void await remind(db, id, later(4 * DAY));
      if (end === "ended") return void await remind(db, id, later(3 * DAY));
      if (end === "closed") return void await closeQuote(db, id, later(15 * DAY));

      const signed = await accept(db, { token, versionId: version.id, chosen, shownTotal: totals(version.lines, chosen, version.depositPercent).total, name, agreed: true }, later(DAY * (0.6 + next() * 2)));
      if (!signed.ok) throw new Error(`The demo data is wrong: ${signed.message}`);
      const { depositCents } = signed.acceptance, payment = newId(), session = `cs_test_demo_${payment}`, intent = `pi_demo_${payment}`;
      if (end === "unpaid") return;
      await db.run("INSERT INTO payment (id, quote_id, amount_cents, currency, status, provider, session_id, session_ends_at, created_at) VALUES (?, ?, ?, 'usd', 'open', 'simulated', ?, ?, ?)",
        payment, id, depositCents, session, addDays(new Date(clock), 0.04).toISOString(), later(minutes(4)).toISOString());
      await note(db, id, "pay_started", "customer", { amount: depositCents }, new Date(clock));
      const event = async (type: string, object: Record<string, unknown>) => applyEvent(db, { id: `evt_demo_${newId()}`, type, livemode: false, data: { object } }, later(minutes(2)));
      if (end === "declined") return void await event("payment_intent.payment_failed", { id: intent, metadata: { payment_id: payment }, last_payment_error: { code: "card_declined", decline_code: "insufficient_funds" } });
      await event("checkout.session.completed", { id: session, client_reference_id: payment, payment_status: "paid", amount_total: depositCents, currency: "usd", payment_intent: intent });
      if (end === "paid") return;
      const refund = async (cents: number) => { await note(db, id, "refund_asked", "owner", { amount: cents }, later(3 * DAY)); await event("refund.updated", { id: `re_demo_${payment}`, amount: cents, payment_intent: intent, status: "succeeded" }); };
      if (end === "refunded") return await refund(depositCents);
      await schedule(db, id, dateOf(addDays(new Date(clock), 9 + Math.floor(next() * 8))), later(DAY));
      if (end === "part") await refund(Math.round(depositCents / 4));
    })();

    const first = atWork(addDays(now, -5)), change = atWork(addDays(now, -3)), second = new Date(Math.min(atWork(addDays(now, -1.5)).getTime(), now.getTime() - 600_000));
    const id = await createQuote(db, workspaceId, { name: "Dana Whitfield", email: "dana.whitfield@example.com", phone: "(614) 555-0118", address: "418 Larkspur Court, Westerville, OH" }, "New roof on the house", first, 1047, true);
    const endsAt = endOfDay(dateOf(addDays(now, 20)));
    await saveDraft(db, id, { ...HERO, lines: HERO.lines.filter((one) => one !== SKYLIGHT), endsAt }, first);
    await sendDraft(db, id, first);
    const token = await makeLink(db, id, first);
    await countVisit(db, token, atWork(addDays(first, 0.1)));
    await ask(db, token, "change", "The bathroom skylight leaks too. Can you add a price for a new one, so we can decide?", change);
    await saveDraft(db, id, { ...HERO, endsAt }, second);
    await answer(db, id, "Good idea, it's cheaper while we are up there. The new version has it as an option.", second);
    await sendDraft(db, id, new Date(second.getTime() + 60_000));
    await db.run("DELETE FROM link WHERE quote_id = ?", id);
    return id;
  });
}
