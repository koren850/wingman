// Which words the speech service is told to expect, how many of them fit, and how they change while a call runs. No network: a small local server plays Deepgram.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { createRequire } from "node:module";
import { estimateTokens, fitKeyterms, KEYTERM_TOKENS, namesInText, nameParts } from "./providers/stt/keyterms.ts";
import { effectiveKeyterms } from "./providers/stt/index.ts";
import { DeepgramStream } from "./providers/stt/deepgram.ts";
import { loadSettings } from "./settings.ts";

const S = (...set: string[]) => loadSettings({ env: {}, userFile: "/nonexistent/x.yaml", argv: set.flatMap((x) => ["--set", x]) }).settings;

test("names in a Hebrew note: every English word in it, neighbours as one term", () => {
  assert.deepEqual(namesInText(["נעבור ל-Cloudflare ונחבר את Google Analytics. גם Cloudflare עולה כסף"]), ["Cloudflare", "Google Analytics"]);
  assert.deepEqual(namesInText(["לבדוק את ה-staging לפני call"]), ["staging"]);
});

test("names in an English note: by shape or by a capital inside a sentence, never the first word, a heading or a weekday", () => {
  assert.deepEqual(namesInText(["Discuss the HubSpot move with Globex on Monday. Their SLA ends in March."]), ["HubSpot", "Globex", "SLA"]);
  assert.deepEqual(namesInText(["Quarterly Business Review", "BACKGROUND", "Budget: open. They want it soon."]), []);
});

test("numbers, addresses and secrets are never sent as terms", () => {
  const got = namesInText([
    "Mail dana@globex.example or see https://Globex.example/Plan, key sk-Ab3dEf6hIj9kLmN2pQ, ref AB12345",
    "מפתח xY1zW2vU3tS4 וגם 050-1234567",
  ]);
  assert.deepEqual(got, []);
});

test("people: both words of a name, in both scripts, without roles in small letters", () => {
  assert.deepEqual(nameParts(["Dana Levi", "דנה כהן", "the office", "Dr. A Katz", ""]), ["Dana", "Levi", "דנה", "כהן", "Katz"]);
});

test("the list stays inside the token limit, keeps the order, and repeats nothing", () => {
  const long = Array.from({ length: 100 }, (_, i) => `מונח ארוך מאוד ${i}`);
  const fit = fitKeyterms(["Dana", "dana", ...long], 100);
  assert.equal(fit[0], "Dana");
  assert.ok(fit.length < 60 && fit.reduce((n, t) => n + estimateTokens(t), 0) <= KEYTERM_TOKENS, String(fit.length));
  assert.equal(fit.filter((t) => t.toLowerCase() === "dana").length, 1);
});

test("a call sends people first, then what was typed, then the notes, then the user's list; off sends nothing", () => {
  const meeting = { names: ["Noa Bar"], typed: ["They also use Fastly"], texts: ["We talk about HubSpot"] };
  const got = effectiveKeyterms(S(), { who: "Dana Levi" }, meeting);
  assert.deepEqual(got.slice(0, 6), ["Noa", "Bar", "Dana", "Levi", "Fastly", "HubSpot"]);
  assert.ok(got.includes("DNS"), "the list of the pack is still there");
  assert.deepEqual(effectiveKeyterms(S("stt.keyterms.enabled=off"), { who: "Dana Levi" }, meeting), []);
});

// ---- against a local server ----
const { WebSocketServer } = createRequire(createRequire(import.meta.url).resolve("@deepgram/sdk"))("ws");
type Srv = { url: string; asks: URLSearchParams[]; got: any[]; sockets: any[]; close: () => void };
/** Plays Deepgram: refuses an open (HTTP 400) when `refuse` says so, and answers Configure. */
async function server(refuse: (q: URLSearchParams) => boolean, answer = "ConfigureSuccess"): Promise<Srv> {
  const http = createServer();
  const wss = new WebSocketServer({ noServer: true });
  const s: Srv = { url: "", asks: [], got: [], sockets: [], close: () => (s.sockets.forEach((x) => x.terminate()), http.close()) };
  http.on("upgrade", (req, sock, head) => {
    const q = new URL(req.url!, "http://x").searchParams;
    s.asks.push(q);
    if (refuse(q)) return void sock.end("HTTP/1.1 400 Bad Request\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
    wss.handleUpgrade(req, sock, head, (ws: any) => {
      s.sockets.push(ws);
      ws.on("message", (d: Buffer, bin: boolean) => {
        if (bin) return;
        const m = JSON.parse(d.toString());
        s.got.push(m);
        if (m.type === "Configure") setTimeout(() => ws.send(JSON.stringify({ type: answer, request_id: "r", code: "X" })), 20);
      });
    });
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  s.url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}`;
  return s;
}
const stream = (s: Srv, o: object = {}) => {
  const d = new DeepgramStream({ apiKey: "k", channel: "them", language: "multi", baseUrl: s.url, keyterms: ["Dana", "DNS"], ...o });
  d.on("error", () => {});
  return d;
};
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(ok(), "did not happen in time");
};

test("open: mixed mode asks for Hebrew and English, one language sends no hint", async () => {
  const s = await server(() => false);
  for (const language of ["multi", "auto", "he"]) {
    const d = stream(s, { language });
    await d.open();
    await d.close();
  }
  assert.deepEqual(
    s.asks.map((q) => [q.get("language"), q.getAll("language_hint").join()]),
    [
      ["multi", "he,en"],
      ["multi", "he,en"],
      ["he", ""],
    ],
  );
  assert.deepEqual(s.asks[0].getAll("keyterm"), ["Dana", "DNS"]);
  s.close();
});

test("open: when the long list is refused the most important words are kept", async () => {
  const s = await server((q) => q.getAll("keyterm").length > 20);
  const d = stream(s, { keyterms: Array.from({ length: 60 }, (_, i) => `T${i}`) });
  const events: any[] = [];
  d.on("open_reduced", (e) => events.push(e));
  d.on("keyterms_off", () => events.push("off"));
  await d.open();
  assert.deepEqual(events, [{ keyterms: 20, hints: 2 }]);
  assert.equal(s.asks.at(-1)!.getAll("keyterm")[0], "T0");
  d.setKeyterms(["New", ...Array.from({ length: 60 }, (_, i) => `T${i}`)]); // the service took 20: an update stays inside that
  await until(() => s.got.some((m) => m.type === "Configure"));
  assert.deepEqual([s.got.find((m) => m.type === "Configure").keyterms.length, s.got.find((m) => m.type === "Configure").keyterms[0]], [20, "New"]);
  await d.close();
  s.close();
});

test("open: refused hints cost no words, and refused words cost no hints", async () => {
  const s = await server((q) => q.has("language_hint"));
  const d = stream(s);
  await d.open();
  assert.deepEqual([s.asks.at(-1)!.getAll("keyterm").length, d.keytermsDropped], [2, false]);
  await d.close();
  s.close();
  const s2 = await server((q) => q.has("keyterm"));
  const d2 = stream(s2);
  let off = 0;
  d2.on("keyterms_off", () => off++);
  await d2.open();
  assert.deepEqual([s2.asks.at(-1)!.getAll("language_hint"), off, d2.keytermsDropped], [["he", "en"], 1, true]);
  await d2.close();
  s2.close();
});

test("open: a request that is refused whatever it asks for ends in the error", async () => {
  const s = await server(() => true);
  await assert.rejects(stream(s).open(), (e: any) => e.kind === "bad_request");
  assert.ok(s.asks.length >= 4);
  s.close();
});

test("during the call: new words are sent once, the newest list wins, and they come back after a reconnect", async () => {
  const s = await server(() => false);
  const d = stream(s);
  await d.open();
  const sent = () => s.got.filter((m) => m.type === "Configure").map((m) => m.keyterms.join());
  d.setKeyterms(["Dana", "DNS"]); // nothing new
  d.setKeyterms(["A"]);
  d.setKeyterms(["B"]); // waits for the answer to A
  d.setKeyterms(["C"]);
  await until(() => sent().length === 2);
  assert.deepEqual(sent(), ["A", "C"]);
  const dropped = performance.now();
  s.sockets[0].terminate();
  await until(() => sent().length === 3);
  // The channel keeps 2 s of audio while it is down. The SDK alone waits 1 to 5 s before it connects again, and what was said after the 2 s would be lost.
  assert.ok(performance.now() - dropped < 1000, `reconnected after ${Math.round(performance.now() - dropped)} ms`);
  assert.equal(sent()[2], "C");
  await d.close();
  s.close();
});

test("during the call: a refused update is reported once and does not loop", async () => {
  const s = await server(() => false, "ConfigureFailure");
  const d = stream(s);
  let refused = 0;
  d.on("keyterms_refused", () => refused++);
  await d.open();
  d.setKeyterms(["A"]);
  await until(() => refused === 1);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(s.got.filter((m) => m.type === "Configure").length, 1);
  await d.close();
  s.close();
});
