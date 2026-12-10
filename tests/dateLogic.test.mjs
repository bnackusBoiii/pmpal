// Unit tests for the PM date logic in pmpal/index.html.
//
// The date functions are pure calendar math: they only look at the "YYYY-MM"
// prefix of the date string — no Date objects, no timezones. These tests
// extract the REAL addMonths() and anchorNextDue() from index.html at runtime
// (brace-balanced source extraction + vm sandbox), so they test shipped code.
//
// Run:  node tests/dateLogic.test.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import assert from "node:assert";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "..", "index.html"), "utf8");

// --- extract a function by name from index.html, brace-balanced ---
function extractFn(name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notStrictEqual(start, -1, `function ${name} not found in index.html`);
  let i = src.indexOf("{", start);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces extracting ${name}`);
}

// Sandbox both real functions; anchorNextDue calls addMonths, so eval together.
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(
  extractFn("addMonths") + "\n" + extractFn("anchorNextDue") +
    "\nthis.addMonths = addMonths; this.anchorNextDue = anchorNextDue;",
  sandbox
);
const { addMonths, anchorNextDue } = sandbox;

// --- tiny test runner ---
let passed = 0, failed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL  ${name}: ${e.message}`);
  }
}
console.log("\n== dateLogic tests ==");

// =====================================================================
// addMonths — pure calendar math
// =====================================================================

t("addMonths: Dec + 1 rolls the year", () =>
  assert.strictEqual(addMonths("2027-12-01", 1), "2028-01-01"));

t("addMonths: Nov + 1 stays in year", () =>
  assert.strictEqual(addMonths("2026-11-01", 1), "2026-12-01"));

t("addMonths: Dec + 12 = same month next year", () =>
  assert.strictEqual(addMonths("2026-12-01", 12), "2027-12-01"));

t("addMonths: +0 is identity", () =>
  assert.strictEqual(addMonths("2026-12-01", 0), "2026-12-01"));

t("addMonths: Dec + 6", () =>
  assert.strictEqual(addMonths("2026-12-01", 6), "2027-06-01"));

t("addMonths: two 12-month cycles chain", () =>
  assert.strictEqual(addMonths(addMonths("2026-01-01", 12), 12), "2028-01-01"));

t("addMonths: negative months goes back across year boundary", () =>
  assert.strictEqual(addMonths("2027-01-01", -1), "2026-12-01"));

t("addMonths: large interval +36", () =>
  assert.strictEqual(addMonths("2026-12-01", 36), "2029-12-01"));

t("addMonths: full timestamp input treated the same as date-only (time ignored)", () =>
  assert.strictEqual(addMonths("2026-12-08T23:30:00.000Z", 12), "2027-12-01"));

t("addMonths: result always ends in -01", () => {
  for (const [iso, n] of [["2026-05-17", 3], ["2026-12-31", 1], ["2027-02-28", 7]])
    assert.ok(addMonths(iso, n).endsWith("-01"), addMonths(iso, n));
});

// =====================================================================
// anchorNextDue — the user's scenario first
// =====================================================================

t("user scenario: anchor Dec, PM done 2026-12-08, 12-mo cycle -> due 2027-12", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T18:00:00.000Z", 12, "2026-12"), "2027-12-01"));

t("user scenario end-to-end: due 2027-12 -> expire 2028-01 (expire next month)", () =>
  assert.strictEqual(addMonths(anchorNextDue("2026-12-08T18:00:00.000Z", 12, "2026-12"), 1), "2028-01-01"));

t("anchor Apr, PM done Dec 2026 -> due Apr 2027", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 12, "2026-04"), "2027-04-01"));

t("PM done in the anchor month lands on the NEXT cycle, not this month", () =>
  assert.strictEqual(anchorNextDue("2026-04-15T00:00:00.000Z", 12, "2026-04"), "2027-04-01"));

t("late PM does not shift the due month (anchor Apr, done Sep)", () =>
  assert.strictEqual(anchorNextDue("2026-09-20T00:00:00.000Z", 12, "2026-04"), "2027-04-01"));

t("early PM does not shift the due month (anchor Apr, done Jan)", () =>
  assert.strictEqual(anchorNextDue("2026-01-05T00:00:00.000Z", 12, "2026-04"), "2026-04-01"));

t("anchor Jan, PM done Dec -> due next Jan", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 12, "2026-01"), "2027-01-01"));

t("3-month cycle from Dec anchor -> due Mar", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 3, "2026-12"), "2027-03-01"));

t("6-month cycle chains Dec -> Jun -> Dec", () => {
  const d1 = anchorNextDue("2026-12-08T00:00:00.000Z", 6, "2026-12");
  const d2 = anchorNextDue(d1, 6, "2026-12");
  assert.strictEqual(d1, "2027-06-01");
  assert.strictEqual(d2, "2027-12-01");
});

t("24-month cycle -> due two years later", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 24, "2026-12"), "2028-12-01"));

t("Dec 31 completion with Apr anchor -> due Apr next year", () =>
  assert.strictEqual(anchorNextDue("2026-12-31T23:00:00.000Z", 12, "2026-04"), "2027-04-01"));

t("future anchor year (anchor 2027-04, done Dec 2026) -> due 2027-04", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 12, "2027-04"), "2027-04-01"));

t("10 chained 12-month cycles: each lands exactly 12 months later", () => {
  let d = "2026-12-08T00:00:00.000Z";
  const seen = [];
  for (let i = 0; i < 10; i++) {
    d = anchorNextDue(d, 12, "2026-12");
    seen.push(d);
  }
  assert.strictEqual(seen[0], "2027-12-01");
  assert.strictEqual(seen[9], "2036-12-01");
  seen.forEach(x => assert.ok(x.endsWith("-12-01"), x));
});

// --- fallbacks: no/invalid anchor behaves like plain addMonths ---

t("fallback: undefined anchor -> done + interval", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 12, undefined), "2027-12-01"));

t("fallback: empty anchor -> done + interval", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 6, ""), "2027-06-01"));

t("fallback: garbage anchor -> done + interval", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 3, "april"), "2027-03-01"));

t("fallback: month-13 anchor rejected -> done + interval", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 12, "2026-13"), "2027-12-01"));

t("fallback: interval 0 -> plain addMonths (identity)", () =>
  assert.strictEqual(anchorNextDue("2026-12-08T00:00:00.000Z", 0, "2026-12"), "2026-12-01"));

// =====================================================================
// Sticker formatters (string-based, same as index.html showLabelPrompt)
// =====================================================================

// Mirror of the sticker pipeline: due MM/YY and expire MM/DD/YY.
function stickerDue(nextDue) {
  const [y, m] = nextDue.split("-").map(Number);
  return String(m).padStart(2, "0") + "/" + String(y).toString().slice(-2);
}
function stickerExpire(nextDue) {
  const [y, m] = addMonths(nextDue, 1).split("-").map(Number);
  return String(m).padStart(2, "0") + "/01/" + String(y).slice(-2);
}

t("sticker: due Dec 2027 prints 12/27", () =>
  assert.strictEqual(stickerDue("2027-12-01"), "12/27"));

t("sticker: expire of Dec 2027 due prints 01/01/28", () =>
  assert.strictEqual(stickerExpire("2027-12-01"), "01/01/28"));

t("sticker: expire of Jan 2027 due prints 02/01/27 (no year rollover)", () =>
  assert.strictEqual(stickerExpire("2027-01-01"), "02/01/27"));

t("sticker: 10 chained cycles always expire one month after due", () => {
  let d = "2026-12-08T00:00:00.000Z";
  for (let i = 0; i < 10; i++) {
    d = anchorNextDue(d, 12, "2026-12");
    // Dec anchor + 12-mo cycle: due always December, expire always January next year
    assert.ok(stickerDue(d).startsWith("12/"), `due ${stickerDue(d)}`);
    assert.ok(stickerExpire(d).startsWith("01/"), `expire ${stickerExpire(d)}`);
  }
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);