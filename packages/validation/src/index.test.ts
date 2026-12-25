import { expect, test } from "vitest";
import { tidyUsername, usernameProblem, birthDateProblem, fileProblem, identifierProblem, MB, passwordProblem } from "./index";

test("identifiers", () => {
  for (const good of ["a@b.co", "98765 43210", "+91 98765-43210", "+14155550123"]) expect(identifierProblem(good)).toBeNull();
  for (const bad of ["", "a@b", "12345", "0987654321"]) expect(identifierProblem(bad)).not.toBeNull();
});
test("passwords", () => {
  expect(passwordProblem("short")).not.toBeNull();
  expect(passwordProblem("long enough now")).toBeNull();
});
test("birth dates", () => {
  const now = new Date(2026, 11, 24);
  expect(birthDateProblem("2013-12-24", now)).toBeNull();
  for (const bad of ["2013-12-25", "2030-01-01", "1850-01-01", "", "x"]) expect(birthDateProblem(bad, now)).not.toBeNull();
});
test("files", () => {
  expect(fileProblem("audio/webm;codecs=opus", MB)).toBeNull();
  expect(fileProblem("image/svg+xml", 10)).not.toBeNull();
  expect(fileProblem("image/png", 16 * MB)).toContain("15 MB");
});

test("checks usernames the way the API does", () => {
  for (const ok of ["asha", "@Asha.Rao_1", "a_b", "abc.12345"]) expect(usernameProblem(ok)).toBeNull();
  for (const bad of ["ab", "9lives", "two..dots", "ends.", "sp ace", "நந்தினி", "x".repeat(31)]) expect(usernameProblem(bad)).toBeTruthy();
  expect(tidyUsername(" @Asha ")).toBe("asha");
});
