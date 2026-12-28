const main = document.getElementById("main");
const toastBox = document.getElementById("toast");
const PLATFORMS = ["eBay", "Vinted", "Poshmark", "Mercari", "Etsy", "Depop", "Facebook", "Other"];
const MAX_PHOTOS = 4;
const POLL_MS = 3000;

/** Builds elements. Children are always inserted as text, so web content can't run as code. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false || value === null) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== "list" && key !== "form") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const dollars = (n) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: n < 10 && n % 1 ? 2 : 0 });
function range(low, high) {
  if (low === null || high === null) return null;
  const a = dollars(low), b = dollars(high);
  return a === b ? a : `${a} to ${b}`;
}

let toastTimer;
function toast(message) {
  toastBox.textContent = message;
  toastBox.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove("on"), 2200);
}

class SignedOut extends Error {}
async function api(path, method = "GET", body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers: body && { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  } catch {
    throw new Error("Can't connect. Check your signal and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "login") throw new SignedOut();
  if (res.status === 429) throw new Error("Too many tries. Wait a minute.");
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

const errorBox = (message) => h("p", { className: "error", role: "alert" }, message);

/** Disables a button while its work runs and shows any failure beside it. */
async function busy(button, label, work) {
  const before = button.textContent;
  button.parentElement.querySelectorAll(":scope > .error").forEach((e) => e.remove());
  button.disabled = true;
  button.textContent = label;
  try {
    await work();
  } catch (error) {
    if (error instanceof SignedOut) return showLogin();
    button.after(errorBox(error.message));
  }
  button.disabled = false;
  button.textContent = before;
}

/* ---------- Photos ---------- */

async function shrink(source, size, quality) {
  const scale = Math.min(1, size / Math.max(source.width, source.height));
  const canvas = h("canvas", { width: Math.round(source.width * scale), height: Math.round(source.height * scale) });
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

async function readPhoto(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`"${file.name}" couldn't be opened. Try a JPG or PNG, or take a new photo.`);
  }
  let full = await shrink(bitmap, 1568, 0.85);
  if (full.length > 1_300_000) full = await shrink(bitmap, 1568, 0.6);
  if (full.length > 1_300_000) full = await shrink(bitmap, 1000, 0.6);
  const thumb = await shrink(bitmap, 160, 0.7);
  bitmap.close();
  return { full, thumb };
}

/* ---------- Screens ---------- */

let screen = 0; // Bumped on every navigation, so slow replies can't draw over a newer screen.

function show(...nodes) {
  main.replaceChildren(...nodes.filter(Boolean));
}

function showLogin() {
  screen++;
  const input = h("input", { type: "password", id: "passcode", autocomplete: "current-password", required: true });
  const button = h("button", { className: "main" }, "Open Hangtag");
  show(h("h1", {}, "Enter your passcode"),
    h("form", { onsubmit: (e) => {
      e.preventDefault();
      busy(button, "Checking…", async () => { await api("login", "POST", { passcode: input.value }); route(); });
    } }, h("label", { htmlFor: "passcode" }, "Passcode"), input, button));
  input.focus();
}

const emptyDraft = () => ({ photos: [], description: "", isLot: false, lot: { weight: "", pieces: "", brands: "", condition: "" } });
let draft = emptyDraft();

function homeScreen() {
  const mine = screen;
  const shots = h("div", { className: "shots" });
  const problem = h("div");
  const drawShots = () => {
    shots.hidden = draft.photos.length === 0;
    shots.replaceChildren(...draft.photos.map((p, i) => h("figure", {},
      h("img", { src: p.full, alt: `Photo ${i + 1}` }),
      h("button", { type: "button", "aria-label": `Remove photo ${i + 1}`, onclick: () => { draft.photos.splice(i, 1); drawShots(); } }, h("span", {}, "×")))));
  };
  const add = async (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    main.querySelectorAll("form > .error").forEach((e) => e.remove());
    problem.replaceChildren();
    for (const file of files) {
      if (draft.photos.length >= MAX_PHOTOS) { problem.replaceChildren(errorBox(`Up to ${MAX_PHOTOS} photos. The rest were left out.`)); break; }
      try { draft.photos.push(await readPhoto(file)); } catch (e) { problem.replaceChildren(errorBox(e.message)); }
    }
    drawShots();
  };
  const description = h("textarea", { id: "description", value: draft.description, maxLength: 1000,
    placeholder: "Silver-tone brooch, marked Sarah Cov, about 2 inches", oninput: (e) => { draft.description = e.target.value; } });
  const lotField = (key, label, placeholder) => [h("label", { htmlFor: `lot-${key}` }, label),
    h("input", { type: "text", id: `lot-${key}`, value: draft.lot[key], maxLength: key === "brands" || key === "condition" ? 1000 : 100, placeholder,
      oninput: (e) => { draft.lot[key] = e.target.value; } })];
  const lotBox = h("div", { className: "lot" },
    h("div", { className: "pair" }, h("div", {}, lotField("weight", "Total weight", "3 lbs")), h("div", {}, lotField("pieces", "How many pieces", "About 60"))),
    lotField("brands", "Brands in it", "Monet, Napier, Avon, Zara"),
    lotField("condition", "Condition", "Mostly wearable, a few need repair"));
  const kind = (label, isLot) => h("label", {}, h("input", { type: "radio", name: "kind", value: isLot ? "lot" : "one", checked: draft.isLot === isLot,
    onchange: () => { draft.isLot = isLot; drawKind(); } }), h("span", {}, label));
  const drawKind = () => {
    lotBox.hidden = !draft.isLot;
    description.placeholder = draft.isLot ? "Vintage and modern costume jewelry: necklaces, brooches, clip-on earrings" : "Silver-tone brooch, marked Sarah Cov, about 2 inches";
  };
  const button = h("button", { className: "main" }, "Find out what it's worth");
  const history = h("div");

  show(h("h1", {}, "What have you got?"),
    h("form", { onsubmit: (e) => {
      e.preventDefault();
      busy(button, "Sending…", async () => {
        if (!draft.photos.length && !draft.description.trim() && !(draft.isLot && draft.lot.brands.trim()))
          throw new Error(draft.isLot ? "Add a photo, a description or the brands first." : "Add a photo or a description first.");
        const lookup = await api("lookups", "POST", {
          description: draft.description,
          photos: draft.photos.map((p) => ({ type: "image/jpeg", data: p.full.split(",")[1] })),
          thumb: draft.photos[0]?.thumb,
          ...(draft.isLot && { lot: draft.lot }),
        });
        draft = emptyDraft();
        location.hash = `#/item/${lookup.id}`;
      });
    } },
      h("fieldset", { className: "chips kind" }, h("legend", {}, "What are you selling?"), kind("One item", false), kind("A lot of pieces", true)),
      h("div", { className: "picks" },
        h("label", { className: "pick" }, "Take a photo", h("input", { type: "file", accept: "image/*", capture: "environment", onchange: add })),
        h("label", { className: "pick" }, "Choose from your photos", h("input", { type: "file", accept: "image/*", multiple: true, onchange: add }))),
      problem, shots, lotBox,
      h("label", { htmlFor: "description" }, "Describe it"), description, button),
    history);
  drawShots();
  drawKind();
  drawHistory(history, mine);
}

async function drawHistory(box, mine) {
  const list = h("ul", { className: "history" });
  const load = async (before) => {
    const { items, next } = await api(`lookups${before ? `?before=${before}` : ""}`);
    if (mine !== screen) return;
    list.append(...items.map((l) => h("li", {}, h("a", { href: `#/item/${l.id}` },
      l.thumb ? h("img", { src: l.thumb, alt: "" }) : h("span", { className: "blank" }),
      h("span", {}, h("strong", {}, l.name), h("small", {}, new Date(l.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }))),
      h("span", { className: "price" }, l.status === "done" ? range(l.price_low, l.price_high) ?? "No price" : l.status === "error" ? "Try again" : "Searching")))));
    more.hidden = !next;
    more.onclick = () => busy(more, "Loading…", () => load(next));
  };
  const more = h("button", { className: "quiet", hidden: true }, "Show older");
  try {
    await load();
    if (mine === screen && list.children.length) box.append(h("h2", {}, "Looked up before"), list, more);
  } catch (error) {
    if (mine !== screen) return;
    if (error instanceof SignedOut) showLogin(); else box.append(errorBox(error.message));
  }
}

async function itemScreen(id) {
  const mine = screen;
  let started = 0;
  let drawnAttempt = null;
  show(h("p", {}, "Loading…"));
  const tick = async () => {
    if (mine !== screen) return;
    try {
      const lookup = await api(`lookups/${id}`);
      if (mine !== screen) return;
      if (lookup.status === "queued" && started !== lookup.attempt) {
        started = lookup.attempt;
        // Safe to send twice: the server runs each attempt once.
        fetch(`/api/run/${id}`, { method: "POST" }).catch(() => { started = 0; });
      }
      const waiting = lookup.status === "queued" || lookup.status === "searching";
      if (!waiting) return drawItem(lookup, tick);
      if (drawnAttempt !== lookup.attempt) { drawnAttempt = lookup.attempt; drawWaiting(lookup); }
    } catch (error) {
      if (mine !== screen) return;
      if (error instanceof SignedOut) return showLogin();
      if (drawnAttempt === null) return show(errorBox(error.message), h("a", { href: "#/" }, "Back to the start"));
    }
    setTimeout(tick, POLL_MS);
  };
  tick();
}

const photoStrip = (l) => l.photoTypes.length > 0 && h("div", { className: "photos" },
  l.photoTypes.map((_, n) => h("img", { src: `/api/lookups/${l.id}/photos/${n}`, alt: `Your photo ${n + 1}` })));

function drawWaiting(lookup) {
  show(h("div", { className: "wait" }, h("div", { className: "stitches" }),
    h("h1", {}, "Searching the web"),
    h("p", {}, "This can take a few minutes. You can close the app or look up something else; the answer will be saved for you.")),
    photoStrip(lookup));
}

const BASIS = {
  sold: "Based on prices these actually sold for",
  asking: "Based on asking prices, which often run higher than what things sell for",
  mixed: "Based on a mix of sold and asking prices",
  estimate: "An estimate. No direct price match was found",
  none: "",
};
const SURE = { high: "Very sure what this is.", medium: "Fairly sure what this is.", low: "Not sure what this is." };
const listOf = (title, items) => items.length > 0 && [h("h3", {}, title), h("ul", {}, items.map((i) => h("li", {}, i)))];
const factsOf = (items) => items.length > 0 && h("dl", {}, items.map((f) => h("div", {}, h("dt", {}, f.label), h("dd", {}, f.value))));

function drawItem(lookup, refresh) {
  const r = lookup.result;
  const price = r && range(r.price_low, r.price_high);
  show(
    lookup.error && errorBox(lookup.error),
    r ? h("article", {},
      h("div", { className: "tag" }, h("div", {},
        h("h1", {}, r.name),
        h("p", { className: price ? "worth" : "worth none" }, price ?? "No price found"),
        price && h("p", { className: "basis" }, BASIS[r.price_basis]),
        h("p", {}, r.price_reason),
        h("p", { className: "sure" }, h("strong", {}, SURE[r.confidence]), " ", r.confidence_reason))),
      h("div", { className: "sheet" },
        h("h3", {}, "About it"), h("p", {}, r.about), factsOf(r.facts),
        listOf("Worth pulling out first", r.pull_first ?? []),
        listOf("Check these in hand", r.check_next),
        h("h3", {}, "Where this came from"),
        r.sources.length ? h("ul", {}, r.sources.map((s) => h("li", {}, h("a", { href: /^https?:\/\//i.test(s.url) ? s.url : undefined, target: "_blank", rel: "noopener noreferrer" }, s.title || s.url), s.note && ` ${s.note}`)))
          : h("p", {}, "No web pages backed this up, so treat it as a rough guess."),
        lookup.cost !== null && h("p", { className: "fine" }, `This search used about $${lookup.cost.toFixed(2)} of AI service.`)))
      : h("h1", {}, lookup.description || (lookup.lot ? "Lot" : "Photo lookup")),
    photoStrip(lookup),
    r && postSection(lookup),
    againSection(lookup, refresh),
    h("p", { className: "foot" }, h("button", { className: "plain", onclick: async (e) => {
      if (confirm("Delete this lookup, its photos and its posts?"))
        busy(e.target, "Deleting…", async () => { await api(`lookups/${lookup.id}`, "DELETE"); location.hash = "#/"; });
    } }, "Delete this lookup")));
}

function againSection(lookup, refresh) {
  const detail = h("input", { type: "text", id: "detail", maxLength: 1000, placeholder: "Marked 925, small scratch on the back" });
  const button = h("button", { className: "quiet" }, "Search again");
  return h("section", {}, h("h2", {}, lookup.result ? "Know something more?" : "Try again"),
    lookup.details.length > 0 && h("p", {}, `Already added: ${lookup.details.join("; ")}`),
    h("form", { onsubmit: (e) => {
      e.preventDefault();
      busy(button, "Starting…", async () => {
        await api(`lookups/${lookup.id}/again`, "POST", { detail: detail.value });
        window.scrollTo(0, 0);
        refresh();
      });
    } }, h("label", { htmlFor: "detail" }, "Add a detail"), detail, h("p", {}), button));
}

function postSection(lookup) {
  const saved = (() => { try { return localStorage.getItem("platform"); } catch { return null; } })();
  const chosen = PLATFORMS.includes(saved) ? saved : PLATFORMS[0];
  const posts = h("div", {}, lookup.posts.map(postCard));
  const request = h("input", { type: "text", id: "request", maxLength: 1000, placeholder: "Make it short and fun" });
  const button = h("button", { className: "main" }, "Write my post");
  const form = h("form", { onsubmit: (e) => {
    e.preventDefault();
    const platform = new FormData(form).get("platform");
    try { localStorage.setItem("platform", platform); } catch {}
    busy(button, "Writing…", async () => {
      if (platform === "Other" && !request.value.trim()) throw new Error("Say where you're posting it, like \"a post for Instagram\".");
      const post = await api(`lookups/${lookup.id}/posts`, "POST", { platform: platform === "Other" ? "" : platform, request: request.value });
      const card = postCard(post);
      posts.prepend(card);
      card.scrollIntoView({ block: "start" });
    });
  } },
    h("fieldset", { className: "chips" }, h("legend", {}, "Where are you selling it?"),
      PLATFORMS.map((p) => h("label", {}, h("input", { type: "radio", name: "platform", value: p, checked: p === chosen }), h("span", {}, p)))),
    h("label", { htmlFor: "request" }, "Anything special?"), request, button);
  return h("section", {}, h("h2", {}, "Make a post"), form, posts);
}

let postCount = 0;
function postCard(post) {
  const n = ++postCount;
  const title = h("input", { type: "text", id: `title-${n}`, value: post.title });
  const tags = post.hashtags.length ? "\n\n" + post.hashtags.map((t) => `#${t}`).join(" ") : "";
  const body = h("textarea", { id: `body-${n}`, value: post.description + tags });
  const copy = (field, what) => h("button", { type: "button", className: "quiet", onclick: async () => {
    try { await navigator.clipboard.writeText(field.value); toast(`${what} copied`); }
    catch { field.select(); toast("Press and hold to copy"); }
  } }, `Copy ${what.toLowerCase()}`);
  return h("article", { className: "post" },
    h("h3", {}, post.platform || "Your post"),
    post.price !== null && h("p", {}, `Suggested asking price: ${dollars(post.price)}`),
    post.fill_in.length > 0 && h("div", { className: "todo" }, h("strong", {}, "Before you post"), h("ul", {}, post.fill_in.map((f) => h("li", {}, f)))),
    h("label", { htmlFor: title.id }, "Title"), title,
    h("label", { htmlFor: body.id }, "Description"), body,
    h("div", { className: "row" }, copy(title, "Title"), copy(body, "Description")),
    post.facts.length > 0 && [h("h3", {}, "Item details"), factsOf(post.facts)]);
}

function route() {
  screen++;
  window.scrollTo(0, 0);
  const id = location.hash.match(/^#\/item\/([0-9a-z-]+)$/)?.[1];
  if (id) itemScreen(id); else homeScreen();
}
addEventListener("hashchange", () => { route(); main.focus({ preventScroll: true }); });
route();
