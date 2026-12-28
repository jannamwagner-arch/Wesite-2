import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../lib/app.mts";
import { FriendlyError, type Ai, type Post, type Result } from "../lib/types.mts";
import { memoryStore } from "./memory-store.mts";

const PASS = "blue-denim-42";
const result: Result = {
  name: "Sarah Coventry brooch", confidence: "medium", confidence_reason: "Readable mark",
  price_low: 12, price_high: 25, price_basis: "asking", price_reason: "r", about: "a", facts: [], check_next: [], sources: [],
};
const post: Post = { platform: "eBay", title: "t", price: 20, description: "d", facts: [], hashtags: [], fill_in: [] };
const jpeg = { type: "image/jpeg", data: "/9j/4AAQSkZJRg==" };

function setup(over: Partial<Ai> = {}, passcode: string | undefined = PASS) {
  const { store, data } = memoryStore();
  const calls: any[] = [];
  const clock = { now: 1_800_000_000_000 };
  const ai: Ai = {
    async lookUpItem(input) { calls.push(input); return { result, cost: 0.2 }; },
    async writePost(input) { calls.push(input); return post; },
    ...over,
  };
  const models: (string | undefined)[] = [];
  const app = createApp({ store, ai: (model) => { models.push(model); return ai; }, passcode, now: () => clock.now });
  let cookie = "";
  const req = (method: string, path: string, body?: unknown) => new Request(`https://x.test${path}`, {
    method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await app.handleApi(req(method, path, body));
    return { status: res.status, body: await res.json() as any };
  };
  const login = async (given = PASS) => {
    const res = await app.handleLogin(req("POST", "/api/login", { passcode: given }));
    cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
    return res.status;
  };
  const run = (id: string) => app.handleRun(req("POST", `/api/run/${id}`));
  return { app, api, login, run, calls, models, data, clock, req, signOut: () => { cookie = ""; } };
}

test("everything needs the passcode, including starting a paid search", async () => {
  const t = setup();
  assert.equal((await t.api("GET", "/api/lookups")).status, 401);
  assert.equal(await t.login("wrong"), 401);
  assert.equal(await t.login(), 200);
  const { body } = await t.api("POST", "/api/lookups", { description: "brooch" });
  t.signOut();
  await t.run(body.id);
  assert.equal(t.calls.length, 0);
});

test("a missing passcode setting locks the app", async () => {
  const { store } = memoryStore();
  const app = createApp({ store, ai: () => assert.fail(), passcode: undefined });
  assert.equal((await app.handleApi(new Request("https://x.test/api/lookups"))).status, 503);
  assert.equal((await app.handleLogin(new Request("https://x.test/api/login", { method: "POST", body: '{"passcode":""}' }))).status, 503);
});

test("forged and expired cookies are refused", async () => {
  const t = setup();
  await t.login();
  t.clock.now += 91 * 86_400_000;
  assert.equal((await t.api("GET", "/api/lookups")).status, 401);
  const forged = new Request("https://x.test/api/lookups", { headers: { cookie: "hangtag=9999999999999.abcd" } });
  assert.equal((await t.app.handleApi(forged)).status, 401);
});

test("photo lookup from upload to saved result", async () => {
  const t = setup();
  await t.login();
  const { status, body } = await t.api("POST", "/api/lookups", { description: "", photos: [jpeg] });
  assert.equal(status, 201);
  await t.run(body.id);
  assert.deepEqual(t.calls[0].photos, [jpeg]);
  const shown = (await t.api("GET", `/api/lookups/${body.id}`)).body;
  assert.equal(shown.status, "done");
  assert.equal(shown.result.name, result.name);
  assert.equal(shown.cost, 0.2);
  assert.equal((await t.api("GET", "/api/lookups")).body.items[0].price_high, 25);
  const photo = await t.app.handleApi(t.req("GET", `/api/lookups/${body.id}/photos/0`));
  assert.equal(photo.headers.get("content-type"), "image/jpeg");
});

test("starting the same lookup twice only searches once", async () => {
  const t = setup();
  await t.login();
  const { body } = await t.api("POST", "/api/lookups", { description: "brooch" });
  await Promise.all([t.run(body.id), t.run(body.id)]);
  await t.run(body.id);
  assert.equal(t.calls.length, 1);
});

test("bad uploads are refused", async () => {
  const t = setup();
  await t.login();
  const send = async (b: unknown) => (await t.api("POST", "/api/lookups", b)).status;
  assert.equal(await send({}), 400);
  assert.equal(await send({ photos: [{ type: "image/svg+xml", data: "/9j/" }] }), 400);
  assert.equal(await send({ photos: [{ type: "image/jpeg", data: "PHNjcmlwdD4=" }] }), 400);
  assert.equal(await send({ photos: Array(5).fill(jpeg) }), 400);
  assert.equal(await send([1]), 400);
});

test("a failed search keeps a readable error and can be retried with a detail", async () => {
  let fail = true;
  const t = setup({ async lookUpItem(i) { if (fail) throw new FriendlyError("Busy"); assert.deepEqual(i.details, ["marked 925"]); return { result, cost: null }; } });
  await t.login();
  const { body } = await t.api("POST", "/api/lookups", { description: "ring" });
  await t.run(body.id);
  assert.equal((await t.api("GET", `/api/lookups/${body.id}`)).body.error, "Busy");
  fail = false;
  await t.api("POST", `/api/lookups/${body.id}/again`, { detail: "marked 925" });
  await t.run(body.id);
  assert.equal((await t.api("GET", `/api/lookups/${body.id}`)).body.status, "done");
});

test("internal errors are not shown to the user", async () => {
  const t = setup({ async lookUpItem() { throw new Error("secret-key-123"); } });
  await t.login();
  const { body } = await t.api("POST", "/api/lookups", { description: "ring" });
  const log = console.error; console.error = () => {};
  await t.run(body.id);
  console.error = log;
  assert.doesNotMatch((await t.api("GET", `/api/lookups/${body.id}`)).body.error, /secret/);
});

test("a search that died shows as an error, and one in progress can't be doubled", async () => {
  const t = setup();
  await t.login();
  const { body } = await t.api("POST", "/api/lookups", { description: "ring" });
  assert.equal((await t.api("POST", `/api/lookups/${body.id}/again`, {})).status, 409);
  t.clock.now += 11 * 60_000;
  assert.equal((await t.api("GET", `/api/lookups/${body.id}`)).body.status, "error");
  assert.equal((await t.api("POST", `/api/lookups/${body.id}/again`, {})).status, 200);
});

test("posts need a result, are saved, and carry the request", async () => {
  const t = setup();
  await t.login();
  const { body } = await t.api("POST", "/api/lookups", { description: "ring" });
  assert.equal((await t.api("POST", `/api/lookups/${body.id}/posts`, { platform: "eBay" })).status, 409);
  await t.run(body.id);
  assert.equal((await t.api("POST", `/api/lookups/${body.id}/posts`, { platform: "eBay", request: "shorter" })).status, 201);
  assert.equal(t.calls[1].request, "shorter");
  assert.equal((await t.api("GET", `/api/lookups/${body.id}`)).body.posts.length, 1);
});

test("deleting removes photos and posts, and a running search can't bring it back", async () => {
  let release = () => {};
  const t = setup({ lookUpItem: () => new Promise((r) => { release = () => r({ result, cost: 0 }); }) });
  await t.login();
  const { body } = await t.api("POST", "/api/lookups", { photos: [jpeg] });
  const running = t.run(body.id);
  await new Promise((r) => setTimeout(r, 10));
  await t.api("DELETE", `/api/lookups/${body.id}`);
  release();
  await running;
  assert.equal(t.data.size, 0);
});

test("history is newest first and pages", async () => {
  const t = setup();
  await t.login();
  for (let i = 0; i < 35; i++) { t.clock.now += 1000; await t.api("POST", "/api/lookups", { description: `item ${i}` }); }
  const first = (await t.api("GET", "/api/lookups")).body;
  assert.equal(first.items[0].name, "item 34");
  const second = (await t.api("GET", `/api/lookups?before=${first.next}`)).body;
  assert.deepEqual([first.items.length, second.items.length, second.next], [30, 5, null]);
});

test("a lookup can name a known AI model, and anything else uses the usual one", async () => {
  const t = setup();
  await t.login();
  for (const model of ["claude-sonnet-5-6", "made-up", undefined]) {
    const { body } = await t.api("POST", "/api/lookups", { description: "brooch", model });
    await t.run(body.id);
    await t.api("POST", `/api/lookups/${body.id}/posts`, { platform: "eBay" });
  }
  assert.deepEqual(t.models, ["claude-sonnet-5-6", "claude-sonnet-5-6", undefined, undefined, undefined, undefined]);
});

test("a lot keeps its details for the search, a retry and the post", async () => {
  const t = setup();
  await t.login();
  const lot = { weight: " 3 lbs ", pieces: "60", brands: "Monet, Napier", condition: "Mostly wearable" };
  const { status, body } = await t.api("POST", "/api/lookups", { description: "", lot });
  assert.equal(status, 201);
  await t.run(body.id);
  await t.api("POST", `/api/lookups/${body.id}/again`, { detail: "all clip-ons" });
  await t.run(body.id);
  await t.api("POST", `/api/lookups/${body.id}/posts`, { platform: "eBay" });
  assert.deepEqual(t.calls.map((c) => c.lot), Array(3).fill({ ...lot, weight: "3 lbs" }));
});

test("a lot needs a photo, a description or brands, and a single item has no lot", async () => {
  const t = setup();
  await t.login();
  assert.equal((await t.api("POST", "/api/lookups", { lot: { weight: "3 lbs" } })).status, 400);
  const { body } = await t.api("POST", "/api/lookups", { description: "ring" });
  assert.ok(!("lot" in body));
});
