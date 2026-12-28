import assert from "node:assert/strict";
import test from "node:test";
import { cleanResult, costOf, createAi, shortenTitle } from "../lib/ai.mts";
import type { Result } from "../lib/types.mts";

const raw: Result = {
  name: "n", confidence: "low", confidence_reason: "", price_low: 40, price_high: 20, price_basis: "sold", price_reason: "",
  about: "", facts: [], check_next: [],
  sources: [{ title: "real", url: "https://a.test/1", note: "" }, { title: "made up", url: "https://b.test/2", note: "" }],
};
const usage = { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 2 } };
const searched = { type: "web_search_tool_result", content: [{ url: "https://a.test/1" }] };
const recorded = { type: "tool_use", id: "t1", name: "record_result", input: raw };
const input = { photos: [], description: "ring", details: [] };

function fakeClient(replies: any[]) {
  const sent: any[] = [];
  const client = { messages: {
    stream(params: any) { sent.push(structuredClone(params)); return { finalMessage: async () => ({ usage, container: null, ...replies.shift() }) }; },
    async create(params: any) { sent.push(params); return replies.shift(); },
  } };
  return { ai: createAi(client as any, "claude-opus-5-6"), sent };
}

test("invented links are dropped and a reversed range is fixed", () => {
  const r = cleanResult(raw, new Set(["https://a.test/1"]));
  assert.deepEqual(r.sources.map((s) => s.title), ["real"]);
  assert.deepEqual([r.price_low, r.price_high, r.price_basis], [20, 40, "sold"]);
});

test("a price with no real page behind it is only an estimate", () => {
  assert.equal(cleanResult(raw, new Set()).price_basis, "estimate");
});

test("no basis means no price, and one number fills both ends", () => {
  const none = cleanResult({ ...raw, price_basis: "none" }, new Set());
  assert.deepEqual([none.price_low, none.price_high], [null, null]);
  const one = cleanResult({ ...raw, price_low: null }, new Set());
  assert.deepEqual([one.price_low, one.price_high], [20, 20]);
  assert.equal(cleanResult({ ...raw, price_low: null, price_high: null }, new Set()).price_basis, "none");
});

test("titles stop at a whole word within 80 characters", () => {
  const t = shortenTitle("word ".repeat(30));
  assert.ok(t.length <= 80 && t.endsWith("word"));
  assert.equal(shortenTitle("x".repeat(100)).length, 80);
});

test("cost adds tokens and searches", () => {
  assert.equal(costOf("claude-opus-5-6", [usage as any])!.toFixed(3), "0.026");
  assert.equal(costOf("something-else", [usage as any]), null);
  assert.equal(costOf("claude-haiku-5-5", [{ input_tokens: 100_000, output_tokens: 0 } as any])!.toFixed(3), "0.010");
  assert.equal(costOf("claude-haiku-5-5", [{ input_tokens: 200_000, output_tokens: 0 } as any])!.toFixed(3), "0.100");
});

test("a paused search is resumed in its container and costs are totalled", async () => {
  const { ai, sent } = fakeClient([
    { stop_reason: "pause_turn", content: [searched], container: { id: "c1" } },
    { stop_reason: "tool_use", content: [recorded] },
  ]);
  const { result, cost } = await ai.lookUpItem(input);
  assert.equal(result.sources.length, 1);
  assert.equal(sent[1].container, "c1");
  assert.equal(sent[1].messages.at(-1).role, "assistant");
  assert.equal(cost!.toFixed(3), "0.052");
});

test("if it forgets to save the result it is reminded once, then gives up", async () => {
  const forgot = { stop_reason: "end_turn", content: [{ type: "text", text: "done" }] };
  assert.ok(await fakeClient([forgot, { stop_reason: "tool_use", content: [recorded] }]).ai.lookUpItem(input));
  await assert.rejects(fakeClient([forgot, forgot]).ai.lookUpItem(input), /didn't finish/);
});

test("cut-off or declined answers are errors, never results", async () => {
  await assert.rejects(fakeClient([{ stop_reason: "max_tokens", content: [recorded] }]).ai.lookUpItem(input), /didn't finish/);
  await assert.rejects(fakeClient([{ stop_reason: "refusal", content: [] }]).ai.lookUpItem(input), /declined/);
  await assert.rejects(fakeClient([{ stop_reason: "max_tokens", content: [{ type: "text", text: "{" }] }]).ai
    .writePost({ ...input, result: raw, platform: "eBay", request: "" }), /didn't come out right/);
});

test("posts get a legal title and clean hashtags", async () => {
  const body = { platform: "eBay", title: "word ".repeat(30), price: 1, description: "", facts: [], hashtags: ["#vintage"], fill_in: [] };
  const post = await fakeClient([{ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(body) }] }]).ai
    .writePost({ ...input, result: raw, platform: "eBay", request: "" });
  assert.ok(post.title.length <= 80);
  assert.deepEqual(post.hashtags, ["vintage"]);
});

test("a lot gets its own instructions, details and pieces to pull out", async () => {
  const lot = { weight: "3 lbs", pieces: "", brands: "Monet", condition: "" };
  const reply = () => ({ stop_reason: "tool_use", content: [searched, { ...recorded, input: { ...raw, pull_first: ["Signed brooch"] } }] });
  const { ai, sent } = fakeClient([reply(), reply()]);
  const { result } = await ai.lookUpItem({ ...input, lot });
  await ai.lookUpItem(input);
  assert.deepEqual(result.pull_first, ["Signed brooch"]);
  const said = sent[0].messages[0].content.at(-1).text;
  assert.match(said, /Total weight: 3 lbs\nNumber of pieces: not given\nBrands in it: Monet/);
  const fields = sent.map((s) => "pull_first" in s.tools[1].input_schema.properties);
  assert.deepEqual(fields, [true, false]);
  assert.ok(sent[0].system.includes("This is a lot") && !sent[1].system.includes("This is a lot"));
});
