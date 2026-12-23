// Edge cases of the context readers (calendar, repeating events, lookups). No network.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readSource } from "./session/inputs.ts";

const require_ = createRequire(import.meta.url);
const inputs = require_("../shared/inputs.cjs") as {
  expandRepeats: (ev: Record<string, unknown>, from: number, to: number) => { startMs: number; endMs: number }[];
  nearestEvent: (evs: Record<string, unknown>[], now: number) => { startMs: number; title?: string } | null;
};
const catalog = require_("../tray/settings-catalog.cjs") as { toStored: (item: unknown, v: unknown) => unknown; BY_KEY: Map<string, unknown> };

const H = 3600_000;
const D = 24 * H;
const ev = (o: Record<string, unknown>) => ({
  title: "x",
  startMs: 0,
  endMs: 0,
  allDay: false,
  attendees: [],
  organizer: null,
  location: "",
  description: "",
  recurring: false,
  cancelled: false,
  ...o,
});

test("a lookup that never answers is stopped at the time limit (the 8 s covers the name lookup too)", async () => {
  const never = () => new Promise<never>(() => {});
  const t0 = Date.now();
  await assert.rejects(
    readSource({ type: "url", url: "https://slow.example.com/" }, { lookup: never as never, fetch: (async () => new Response("x")) as never, timeoutMs: 80 }),
    /did not answer/,
  );
  assert.ok(Date.now() - t0 < 2000);
});

test("repeating events: weekly with BYDAY, daily with COUNT, UNTIL, EXDATE and a short month", () => {
  const start = new Date(2026, 0, 5, 9, 0).getTime(); // Monday 5 Jan 2026, 09:00 local
  const weekly = ev({ startMs: start, endMs: start + H, recurring: true, rrule: "FREQ=WEEKLY;BYDAY=MO,WE" });
  const now = new Date(2026, 10, 9, 10, 0).getTime(); // Monday 9 Nov, after 09:00
  const r = inputs.expandRepeats(weekly, now - D, now + 7 * D);
  assert.deepEqual(
    r.map((x) => new Date(x.startMs).getDay() + ":" + new Date(x.startMs).getHours()),
    ["1:9", "3:9", "1:9"].slice(0, r.length),
  );
  assert.equal(new Date(r[0].startMs).getDate(), 9);
  assert.equal(r[0].endMs - r[0].startMs, H);
  const counted = ev({ startMs: start, endMs: start + H, recurring: true, rrule: "FREQ=DAILY;COUNT=3" });
  assert.equal(inputs.expandRepeats(counted, 0, start + 30 * D).length, 3);
  const ended = ev({ startMs: start, endMs: start + H, recurring: true, rrule: "FREQ=DAILY;UNTIL=20260103T000000Z" });
  assert.equal(inputs.expandRepeats(ended, 0, start + 30 * D).length, 0);
  const skipped = ev({ startMs: start, endMs: start + H, recurring: true, rrule: "FREQ=DAILY;COUNT=3", exdates: [start + D] });
  assert.equal(inputs.expandRepeats(skipped, 0, start + 30 * D).length, 2);
  const m31 = ev({ startMs: new Date(2026, 0, 31, 9).getTime(), recurring: true, rrule: "FREQ=MONTHLY" });
  const months = inputs.expandRepeats(m31, 0, new Date(2026, 5, 30).getTime()).map((x) => new Date(x.startMs).getMonth());
  assert.deepEqual(months, [0, 2, 4]);
  assert.deepEqual(inputs.expandRepeats(ev({ startMs: start, recurring: true, rrule: "FREQ=MONTHLY;BYSETPOS=1;BYDAY=MO" }), 0, start + 90 * D), []);
  assert.deepEqual(inputs.expandRepeats(ev({ startMs: start, recurring: true, rrule: "FREQ=SECONDLY" }), 0, start + D), []);
});

test("nearest event: a weekly meeting that started months ago is found at its next date, not its first", () => {
  const start = new Date(2026, 0, 5, 9, 0).getTime();
  const now = new Date(2026, 10, 9, 10, 30).getTime(); // Monday after the 09:00-10:00 slot
  const weekly = ev({ title: "Weekly sync", startMs: start, endMs: start + H, recurring: true, rrule: "FREQ=WEEKLY" });
  const once = ev({ title: "Old one-off", startMs: start - 30 * D, endMs: start - 30 * D + H });
  const r = inputs.nearestEvent([once, weekly], now);
  assert.equal(r?.title, "Weekly sync");
  assert.equal(new Date(r!.startMs).getDate(), 16); // next Monday
});

test("calendar link: a repeating meeting through the parser and the reader", async () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "SUMMARY:Weekly sync",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T100000Z",
    "RRULE:FREQ=WEEKLY",
    "EXDATE:20260112T090000Z",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const f = (async () => new Response(ics, { headers: { "content-type": "text/calendar" } })) as unknown as typeof fetch;
  const now = Date.UTC(2026, 0, 11, 12, 0); // the 12 Jan slot is skipped, so the 19th is next
  const r = await readSource(
    { type: "calendar", url: "https://calendar.example.com/x.ics" },
    { fetch: f, lookup: (async () => [{ address: "93.184.216.34", family: 4 }]) as never, now },
  );
  assert.equal(r.when, Date.UTC(2026, 0, 19, 9, 0));
  assert.doesNotMatch(r.text, /Only the first date/);
});

test("settings: webcal:// becomes https:// for the calendar address; other schemes are refused", () => {
  const item = catalog.BY_KEY.get("context.calendarUrl");
  assert.equal(catalog.toStored(item, "webcal://calendar.example.com/p/a.ics"), "https://calendar.example.com/p/a.ics");
  assert.throws(() => catalog.toStored(item, "http://calendar.example.com/a.ics"), /https/);
  assert.throws(() => catalog.toStored(item, "ftp://x/a.ics"), /https/);
  assert.equal(catalog.toStored(item, ""), "");
});

// ---- the next calendar event in ordinary calendars. Now = Tuesday 9 March 2027, 08:30 local time.
const NOW = new Date(2027, 2, 9, 8, 30).getTime();
const vcal = (...events: string[][]) => ["BEGIN:VCALENDAR", ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
const MEETING = ["SUMMARY:Lumen pricing", "DTSTART:20270309T110000", "DTEND:20270309T120000"];
const WEEKLY = ["UID:w1", "SUMMARY:Weekly Orbit", "DTSTART:20270202T100000", "DTEND:20270202T110000", "RRULE:FREQ=WEEKLY"];
const old = (n: number) => Array.from({ length: n }, (_, i) => [`SUMMARY:Past ${i}`, `DTSTART:2026${String(1 + (i % 12)).padStart(2, "0")}10T100000`]);
const next = (body: string, o: object = {}) =>
  (require_("../shared/inputs.cjs") as typeof import("../shared/inputs.d.cts")).readCalendarUrl("https://calendar.example.com/x.ics", {
    fetch: (async () => new Response(body, { headers: { "content-type": "text/calendar" } })) as unknown as typeof fetch,
    lookup: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
    now: NOW,
    ...o,
  });
const at = (day: number, hour: number) => new Date(2027, 2, day, hour).getTime();

test("calendar link: the next meeting is found behind thousands of old events, and behind more than 1 MB of them", async () => {
  const many = await next(vcal(...old(3000), MEETING));
  assert.deepEqual([many.label, many.when, many.truncated], ["Lumen pricing", at(9, 11), false]);
  const big = await next(vcal(["SUMMARY:Long notes", "DTSTART:20260110T100000", "DESCRIPTION:" + "a ".repeat(700_000)], MEETING));
  assert.deepEqual([big.label, big.truncated], ["Lumen pricing", false]);
});

test("calendar link: a calendar that is cut says so, with a meeting and without one", async () => {
  const cut = await next(vcal(MEETING, ...old(200)), { maxBytes: 3000 });
  assert.deepEqual([cut.label, cut.truncated], ["Lumen pricing", true]);
  await assert.rejects(next(vcal(["SUMMARY:Long", "DESCRIPTION:" + "a".repeat(5000)], MEETING), { maxBytes: 3000 }), /too long/);
});

test("calendar link: an all-day event does not take the place of a meeting with a time; alone, it is still offered", async () => {
  const holiday = ["SUMMARY:Office closed", "DTSTART;VALUE=DATE:20270309", "DTEND;VALUE=DATE:20270310"];
  assert.equal((await next(vcal(holiday, MEETING))).label, "Lumen pricing");
  assert.equal((await next(vcal(holiday))).label, "Office closed");
});

test("calendar link: one date of a repeating meeting that was moved or cancelled does not count at its old time", async () => {
  const change = (...x: string[]) => ["UID:w1", "RECURRENCE-ID:20270309T100000", ...x];
  assert.equal((await next(vcal(WEEKLY))).when, at(9, 10));
  const moved = change("SUMMARY:Weekly Orbit (moved)", "DTSTART:20270311T140000", "DTEND:20270311T150000");
  for (const c of [vcal(WEEKLY, moved), vcal(moved, WEEKLY)]) assert.equal((await next(c)).when, at(11, 14));
  const off = change("SUMMARY:Weekly Orbit", "STATUS:CANCELLED", "DTSTART:20270309T100000", "DTEND:20270309T110000");
  assert.equal((await next(vcal(WEEKLY, off, MEETING))).label, "Lumen pricing");
  assert.equal((await next(vcal(WEEKLY, off))).when, at(16, 10), "its next date");
  const other = ["UID:w2", ...off.slice(1)];
  assert.equal((await next(vcal(WEEKLY, other))).when, at(9, 10), "a change of another meeting changes nothing here");
});
