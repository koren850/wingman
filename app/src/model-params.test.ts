// What is really sent for each supported Claude model, captured from the provider package with a fake network. A model that cannot stop thinking
// must not be told to, and needs room for it; a model without a price still counts against the caps.
import "./test-setup.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateText, streamText, Output } from "ai";
import { z } from "zod";
import { createAnthropic } from "@ai-sdk/anthropic";
import { ModelRegistry, providerOptionsFor, THINKING_HEADROOM } from "./providers/llm.ts";
import { CostMeter } from "./cost.ts";
import { loadSettings } from "./settings.ts";
import { generateSummary, summaryOutputTokens } from "./summary.ts";

type Body = {
  model: string;
  max_tokens: number;
  thinking?: { type: string };
  output_config?: { effort?: string; format?: unknown };
  tool_choice?: { type: string };
  temperature?: number;
};

async function sent(model: string, o: { thinking?: boolean; max?: number; stream?: boolean; object?: boolean } = {}): Promise<Body> {
  let body: Body | undefined;
  const fetch = (async (_url: unknown, init: { body: string }) => {
    body = JSON.parse(init.body) as Body;
    return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "captured" } }), { status: 400 });
  }) as unknown as typeof globalThis.fetch;
  const registry = new ModelRegistry({ anthropic: "k" } as never, async () => ({ createAnthropic: (s: object) => createAnthropic({ ...s, fetch }) }));
  const ref = `anthropic:${model}`;
  const options = {
    model: await registry.resolve(ref),
    prompt: "hi",
    maxRetries: 0,
    maxOutputTokens: o.max ?? 200,
    providerOptions: providerOptionsFor(ref, { effort: "low", thinking: !!o.thinking }),
    ...(o.object ? { output: Output.object({ schema: z.object({ a: z.array(z.string()) }), name: "call_summary" }) } : {}),
  };
  if (o.stream) await streamText({ ...options, onError: () => {} }).consumeStream({ onError: () => {} });
  else await generateText(options).catch(() => {});
  assert.ok(body, "a request was made");
  return body;
}

test("request body per model: thinking off only where the model allows it, room for thinking where it does not", async () => {
  for (const m of ["claude-sonnet-5-6", "claude-opus-5-6", "claude-opus-5-5", "claude-fable-5-2"])
    for (const stream of [false, true]) {
      const b = await sent(m, { stream });
      assert.ok(!b.thinking || b.thinking.type === "adaptive", `${m}: ${JSON.stringify(b.thinking)}`);
      assert.equal(b.output_config?.effort, "low", m);
      assert.equal(b.max_tokens, 200 + THINKING_HEADROOM, m);
    }
  for (const m of ["claude-haiku-5-5", "claude-sonnet-5"]) {
    const b = await sent(m);
    assert.deepEqual([b.thinking?.type, b.output_config?.effort, b.max_tokens], ["disabled", "low", 200], m);
  }
  const old = await sent("claude-haiku-4-5", { thinking: true });
  assert.deepEqual([old.thinking, old.output_config?.effort], [undefined, undefined]);
  assert.notEqual((await sent("claude-sonnet-5-5")).thinking?.type, "disabled");
  assert.equal((await sent("claude-opus-5-6", { max: 1 })).max_tokens, 1, "a warm-up stays one token");
});

test("the summary's structured answer does not force a tool on models that refuse that", async () => {
  for (const m of ["claude-sonnet-5-6", "claude-opus-5-6", "claude-haiku-5-5"]) {
    const b = await sent(m, { object: true });
    assert.ok(!["any", "tool"].includes(b.tool_choice?.type ?? ""), `${m}: ${JSON.stringify(b.tool_choice)}`);
  }
});

test("every shipped Claude price is there, and a model without one counts against the cap instead of $0", () => {
  const { budget } = loadSettings({ userFile: "/nonexistent", env: {} }).settings;
  for (const m of ["haiku-5-5", "haiku-4-5", "sonnet-5-5", "sonnet-5-6", "opus-5-5", "opus-5-6", "fable-5-2"])
    assert.ok(budget.prices.llm[`anthropic:claude-${m}`], m);
  const cost = new CostMeter(budget.prices, { ...budget, maxUsdPerCall: 1 });
  cost.addLlm("moment", "anthropic:claude-unpriced-9", { inputTokens: 200_000, outputTokens: 1000 });
  assert.deepEqual([...cost.unpriced], ["anthropic:claude-unpriced-9"]);
  assert.equal(cost.llmState(), "capped");
  assert.equal(cost.addLlm("moment", "scripted:x", { inputTokens: 1000, outputTokens: 10 }).usd, 0);
});

test("a summary cut at the length limit is asked again with twice the room, booked, and named if it is cut again", async () => {
  const limits: number[] = [];
  const answer = JSON.stringify({ summary: ["a"], decisions: [], nextSteps: [], openQuestions: [], followUpEmail: "" });
  const run = (replies: { finishReason: string; text: string }[]) => {
    const cuts: unknown[] = [];
    const generate = (async (o: { maxOutputTokens: number }) => {
      limits.push(o.maxOutputTokens);
      return { ...replies.shift()!, usage: { outputTokens: 1 } };
    }) as never;
    const registry = { resolve: async () => ({}) } as never;
    const data = { lines: [{ ch: "them" as const, text: "נפגש ביום שלישי" }], contextNotes: [], aiNotes: [] };
    return {
      cuts,
      done: generateSummary({
        registry,
        model: "anthropic:m",
        data,
        signal: new AbortController().signal,
        timeoutMs: 5000,
        generate,
        onCut: (u) => cuts.push(u),
      }),
    };
  };
  const cut = { finishReason: "length", text: '{"summary":["a' };
  const good = run([cut, { finishReason: "stop", text: answer }]);
  assert.deepEqual((await good.done).fields.summary, ["a"]);
  assert.equal(good.cuts.length, 1);
  assert.equal(limits[1], limits[0]! * 2);
  assert.ok(limits[0]! >= 6000 && summaryOutputTokens(100_000) > limits[0]!);
  await assert.rejects(run([cut, cut]).done, /cut off/);
});
