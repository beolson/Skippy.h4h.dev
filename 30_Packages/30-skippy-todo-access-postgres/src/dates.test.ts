import { expect, test } from "vite-plus/test";
import { addMonths, firstOn, fromBits, intervalDays, nextAfter, toBits } from "./dates";

test("weekdays repeat on the chosen days, starting from the first one on or after the date (FR-28)", () => {
  const rule = { kind: "weekdays" as const, weekdays: [1, 4], every: 1 }; // Monday, Thursday
  expect(firstOn(rule, "2026-12-20")).toBe("2026-12-21"); // a Sunday, so the Monday
  expect(nextAfter(rule, "2026-12-21", "2026-12-21")).toBe("2026-12-24");
  expect(nextAfter(rule, "2026-12-21", "2026-12-24")).toBe("2026-12-28");
  expect(intervalDays(rule)).toBe(3);
});

test("every few weeks counts from the first one", () => {
  const rule = { kind: "weeks" as const, weekdays: [], every: 2 };
  expect(nextAfter(rule, "2026-12-01", "2026-12-01")).toBe("2026-12-15");
  expect(nextAfter(rule, "2026-12-01", "2026-12-20")).toBe("2026-12-29");
  expect(intervalDays(rule)).toBe(14);
});

test("monthly keeps its day, or the month's last, and comes back to it after a short month", () => {
  const rule = { kind: "monthly" as const, weekdays: [], every: 1 };
  expect(nextAfter(rule, "2027-01-31", "2027-01-31")).toBe("2027-02-28");
  expect(nextAfter(rule, "2027-01-31", "2027-02-28")).toBe("2027-03-31");
  expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
});

test("yearly", () => {
  const rule = { kind: "yearly" as const, weekdays: [], every: 1 };
  expect(nextAfter(rule, "2026-06-01", "2026-06-01")).toBe("2027-06-01");
});

test("after done has no date of its own: it comes from when it is done (FR-31)", () => {
  expect(
    nextAfter({ kind: "after_done", weekdays: [], every: 3 }, "2026-12-01", "2026-12-01"),
  ).toBeUndefined();
});

test("weekdays are stored as bits", () => {
  expect(fromBits(toBits([0, 6, 3]))).toEqual([0, 3, 6]);
  expect(fromBits(null)).toEqual([]);
});
