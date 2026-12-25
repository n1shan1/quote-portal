import { describe, expect, test } from "vitest";
import { hundredths, lineCents, money, quantity, shortMoney, totals } from "@/lib/money";
import { ago, dateOf, daysBetween, endOfDay, showDay, showExact } from "@/lib/time";

describe("money", () => {
  const lines = [
    { id: "a", hundredths: 2650, unitCents: 9999, optional: false },
    { id: "b", hundredths: 100, unitCents: 50000, optional: true },
  ];
  test("a line is quantity times price, in whole cents", () => expect(lineCents(lines[0])).toBe(264974));
  test("options count only when they are chosen", () => {
    expect(totals(lines, [], 30)).toEqual({ base: 264974, options: 0, total: 264974, deposit: 79492, rest: 185482 });
    expect(totals(lines, ["b"], 30).total).toBe(314974);
  });
  test("unknown and required lines among the chosen change nothing", () => expect(totals(lines, ["a", "a", "x"], 30).total).toBe(264974));
  test("the deposit and the rest always add up", () => {
    for (let cents = 1; cents < 400; cents++) for (const percent of [5, 30, 33, 50, 100]) {
      const sum = totals([{ id: "a", hundredths: 100, unitCents: cents, optional: false }], [], percent);
      expect(sum.deposit + sum.rest).toBe(cents);
    }
  });
  test("amounts are written the American way", () => {
    expect(money(1486000)).toBe("$14,860.00");
    expect(shortMoney(1486000)).toBe("$14,860");
    expect(shortMoney(1486050)).toBe("$14,860.50");
    expect(quantity(2650)).toBe("26.5");
  });
  test.each([["26", 2600], ["26.5", 2650], ["1,250.05", 125005], ["$95", 9500], [" 3 ", 300]])("reads %s", (text, value) => expect(hundredths(text)).toBe(value));
  test.each(["", "-5", "1.234", "1,2", "1e3", "abc", "12.", "0x10", "9999999999"])("refuses %j", (text) => expect(hundredths(text)).toBeNull());
});

describe("time", () => {
  test("a day ends at midnight in Ohio, in winter and in summer", () => {
    expect(endOfDay("2026-12-25").toISOString()).toBe("2026-12-26T04:59:59.999Z");
    expect(endOfDay("2026-07-04").toISOString()).toBe("2026-07-05T03:59:59.999Z");
  });
  test("days with a clock change end right too", () => {
    expect(endOfDay("2026-03-08").toISOString()).toBe("2026-03-09T03:59:59.999Z");
    expect(endOfDay("2026-11-01").toISOString()).toBe("2026-11-02T04:59:59.999Z");
  });
  test("a day that doesn't exist is refused or rolls over in the calendar", () => expect(() => endOfDay("nonsense")).toThrow());
  test("dates are shown in the time zone of the office", () => {
    expect(showDay("2026-12-26T04:00:00Z")).toBe("December 25, 2026");
    expect(dateOf("2026-12-26T04:00:00Z")).toBe("2026-12-25");
    expect(showExact("2026-12-25T15:00:00Z")).toBe("December 25, 2026 at 10:00:00 AM EST");
  });
  test("days are counted as calendar days", () => {
    expect(daysBetween("2026-12-25T04:00:00Z", "2026-12-25T06:00:00Z")).toBe(1);
    expect(ago("2026-12-24T15:00:00Z", new Date("2026-12-25T15:00:00Z"))).toBe("yesterday");
  });
});
