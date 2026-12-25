import { expect, test } from "vitest";
import { ago, dayLabel, duration, initials, until } from "./format";

const now = new Date(2026, 11, 24, 1, 0);
const at = (...a: [number, number, number, number, number]) => new Date(...a).toISOString();
test("relative times use calendar days, not 24-hour blocks", () => {
  expect(ago(at(2026, 11, 24, 0, 48), now)).toBe("12 min");
  expect(ago(at(2026, 11, 23, 23, 0), now)).toBe("Yesterday");
  expect(ago(at(2025, 2, 14, 9, 0), now)).toContain("2025");
  expect(dayLabel(at(2026, 11, 23, 23, 0), now)).toBe("Yesterday");
  expect(until(at(2026, 11, 25, 0, 5), now)).toBe("Tomorrow");
});
test("durations", () => { expect(duration(65)).toBe("1:05"); expect(duration(3725)).toBe("1:02:05"); });
test("initials keep Indic letters whole", () => {
  expect(initials("Ananya Suresh")).toBe("AS");
  expect(initials("கீதா")).toBe("கீ");
});
