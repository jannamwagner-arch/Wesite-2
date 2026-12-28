import { randomBytes } from "node:crypto";
import { isSignedIn, makeCookie, passcodeMatches } from "./auth.mts";
import { isKnownModel } from "./ai.mts";
import { FriendlyError, type Ai, type Lookup, type Lot, type Photo, type PhotoType, type Post, type Store } from "./types.mts";

const PAGE_SIZE = 30;
const MAX_PHOTOS = 4;
const MAX_PHOTO_CHARS = 1_400_000;
const MAX_TEXT = 1_000;
/** Longer than any lookup is allowed to run, so past this it has died. */
const STALE_MS = 10 * 60_000;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const problem = (message: string, status: number) => json({ error: message }, status);

const START: Record<PhotoType, string> = { "image/jpeg": "/9j/", "image/png": "iVBORw0KGgo", "image/webp": "UklGR" };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const cleanText = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Null unless the seller said it is a lot, so single items are stored exactly as before. */
const cleanLot = (v: unknown): Lot | null => (isObject(v)
  ? { weight: cleanText(v.weight, 100), pieces: cleanText(v.pieces, 100), brands: cleanText(v.brands), condition: cleanText(v.condition) }
  : null);
const isPhoto = (v: unknown): v is Photo =>
  isObject(v) && typeof v.type === "string" && Object.hasOwn(START, v.type) && typeof v.data === "string" &&
  v.data.length <= MAX_PHOTO_CHARS && v.data.startsWith(START[v.type as PhotoType]) && /^[A-Za-z0-9+/]+={0,2}$/.test(v.data);

const isBusy = (l: Lookup, now: number) =>
  (l.status === "queued" || l.status === "searching") && now - l.updatedAt < STALE_MS;

export function createApp({ store, ai, passcode, now = Date.now }: {
  store: Store; ai: (model?: string) => Ai; passcode: string | undefined; now?: () => number;
}) {
  const load = (id: string): Promise<Lookup | null> => store.get(`lookups/${id}`, { type: "json" });
  const save = (l: Lookup) => store.setJSON(`lookups/${l.id}`, l);

  async function loadInput(l: Lookup) {
    const photos = await Promise.all(l.photoTypes.map(async (type, n) => {
      const bytes = await store.get(`photos/${l.id}/${n}`, { type: "arrayBuffer" });
      return bytes && { type, data: Buffer.from(bytes).toString("base64") };
    }));
    return { photos: photos.filter((p) => p !== null), description: l.description, details: l.details, lot: l.lot };
  }

  function gate(req: Request): Response | null {
    if (!passcode) return problem("This app isn't set up yet: the APP_PASSCODE setting is missing.", 503);
    if (!isSignedIn(req.headers.get("cookie"), passcode, now())) return problem("Enter your passcode.", 401);
    return null;
  }

  /** What the page sees: a run that died is reported as an error it can retry. */
  function present(l: Lookup) {
    const died = (l.status === "queued" || l.status === "searching") && !isBusy(l, now());
    return died ? { ...l, status: "error" as const, error: "The search stopped before finishing. Try again." } : l;
  }

  async function list(before: string | null) {
    const { blobs } = await store.list({ prefix: "lookups/" });
    const ids = blobs.map((b) => b.key.slice("lookups/".length)).sort().reverse().filter((id) => !before || id < before);
    const page = await Promise.all(ids.slice(0, PAGE_SIZE).map(load));
    const items = page.filter((l) => l !== null).map(present).map((l) => ({
      id: l.id, createdAt: l.createdAt, status: l.status, thumb: l.thumb,
      name: l.result?.name || l.description || (l.lot ? "Lot" : "Photo lookup"),
      price_low: l.result?.price_low ?? null, price_high: l.result?.price_high ?? null,
    }));
    return json({ items, next: ids.length > PAGE_SIZE ? ids[PAGE_SIZE - 1] : null });
  }

  async function create(body: Record<string, unknown>) {
    const description = cleanText(body.description);
    const photos = Array.isArray(body.photos) ? body.photos : [];
    const lot = cleanLot(body.lot);
    if (!description && photos.length === 0 && !lot?.brands) return problem(lot ? "Add a photo, a description or the brands first." : "Add a photo or a description first.", 400);
    if (photos.length > MAX_PHOTOS) return problem(`Use up to ${MAX_PHOTOS} photos.`, 400);
    if (!photos.every(isPhoto)) return problem("One of those photos couldn't be read. Try another.", 400);
    const thumb = typeof body.thumb === "string" && body.thumb.length < 60_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.thumb) ? body.thumb : null;
    const time = now();
    const lookup: Lookup = {
      id: `${time.toString(36).padStart(9, "0")}-${randomBytes(6).toString("hex")}`,
      createdAt: time, updatedAt: time, attempt: 1, status: "queued", description, details: [],
      photoTypes: photos.map((p) => p.type), thumb, result: null, error: null, cost: null,
      ...(lot && { lot }),
      ...(isKnownModel(body.model) && { model: body.model }),
    };
    await Promise.all(photos.map((p, n) => store.set(`photos/${lookup.id}/${n}`, new Uint8Array(Buffer.from(p.data, "base64")).buffer)));
    await save(lookup);
    return json(lookup, 201);
  }

  async function searchAgain(l: Lookup, body: Record<string, unknown>) {
    if (isBusy(l, now())) return problem("Still searching. Give it a moment.", 409);
    const detail = cleanText(body.detail);
    const next: Lookup = {
      ...l, details: detail ? [...l.details, detail].slice(-20) : l.details,
      attempt: l.attempt + 1, status: "queued", error: null, updatedAt: now(),
    };
    await save(next);
    return json(next);
  }

  async function makePost(l: Lookup, body: Record<string, unknown>) {
    if (!l.result) return problem("Look the item up first.", 409);
    const post = await ai(l.model).writePost({
      ...(await loadInput(l)), result: l.result, platform: cleanText(body.platform, 40), request: cleanText(body.request),
    });
    await store.setJSON(`posts/${l.id}/${now().toString(36).padStart(9, "0")}-${randomBytes(3).toString("hex")}`, post);
    return json(post, 201);
  }

  async function show(l: Lookup) {
    const { blobs } = await store.list({ prefix: `posts/${l.id}/` });
    const keys = blobs.map((b) => b.key).sort().reverse();
    const posts: (Post | null)[] = await Promise.all(keys.slice(0, 20).map((k) => store.get(k, { type: "json" })));
    return json({ ...present(l), posts: posts.filter((p) => p !== null) });
  }

  async function remove(id: string) {
    await store.delete(`lookups/${id}`);
    for (const prefix of [`photos/${id}/`, `posts/${id}/`, `claims/${id}/`]) {
      const { blobs } = await store.list({ prefix });
      await Promise.all(blobs.map((b) => store.delete(b.key)));
    }
    return json({ ok: true });
  }

  async function handleApi(req: Request): Promise<Response> {
    const blocked = gate(req);
    if (blocked) return blocked;
    const url = new URL(req.url);
    const [, , root, id, action, extra] = url.pathname.split("/");
    if (root !== "lookups") return problem("Not found.", 404);
    try {
      let body: Record<string, unknown> = {};
      if (req.method === "POST") {
        const parsed: unknown = await req.json().catch(() => null);
        if (!isObject(parsed)) return problem("That request couldn't be read.", 400);
        body = parsed;
      }
      if (!id) {
        if (req.method === "GET") return await list(url.searchParams.get("before"));
        if (req.method === "POST") return await create(body);
        return problem("Not found.", 404);
      }
      const lookup = /^[0-9a-z]+-[0-9a-f]+$/.test(id) ? await load(id) : null;
      if (!lookup) return problem("That lookup isn't here any more.", 404);
      const route = `${req.method} ${action ?? ""}`;
      if (route === "GET ") return await show(lookup);
      if (route === "DELETE ") return await remove(id);
      if (route === "POST again") return await searchAgain(lookup, body);
      if (route === "POST posts") return await makePost(lookup, body);
      if (route === "GET photos") {
        const type = /^\d$/.test(extra ?? "") ? lookup.photoTypes[Number(extra)] : undefined;
        const bytes = type && await store.get(`photos/${id}/${extra}`, { type: "arrayBuffer" });
        if (!type || !bytes) return problem("Not found.", 404);
        return new Response(bytes, { headers: { "content-type": type, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" } });
      }
      return problem("Not found.", 404);
    } catch (error) {
      if (error instanceof FriendlyError) return problem(error.message, 502);
      console.error(error);
      return problem("Something went wrong. Try again.", 500);
    }
  }

  async function handleLogin(req: Request): Promise<Response> {
    if (!passcode) return gate(req)!;
    const body: unknown = await req.json().catch(() => null);
    const given = isObject(body) && typeof body.passcode === "string" ? body.passcode.trim() : "";
    if (!passcodeMatches(given, passcode)) return problem("That passcode didn't match.", 401);
    return json({ ok: true }, 200, { "set-cookie": makeCookie(passcode, now()) });
  }

  /** Runs in the background, so failures are saved on the lookup rather than returned. */
  async function handleRun(req: Request): Promise<void> {
    if (gate(req)) return;
    const id = new URL(req.url).pathname.split("/").pop()!;
    const lookup = await load(id);
    if (lookup?.status !== "queued") return;
    const claim = await store.set(`claims/${id}/${lookup.attempt}`, "1", { onlyIfNew: true });
    if (!claim.modified) return;

    const finish = async (change: Partial<Lookup>) => {
      const current = await load(id);
      if (current?.attempt === lookup.attempt) await save({ ...current, ...change, updatedAt: now() });
    };
    await finish({ status: "searching" });
    try {
      const { result, cost } = await ai(lookup.model).lookUpItem(await loadInput(lookup));
      await finish({ status: "done", result, cost, error: null });
    } catch (error) {
      console.error(error);
      await finish({ status: "error", error: error instanceof FriendlyError ? error.message : "Something went wrong with that lookup. Try again." });
    }
  }

  return { handleApi, handleLogin, handleRun };
}
