// Local preview. Uses made-up sample answers and forgets everything when it stops.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createApp } from "../lib/app.mts";
import type { Ai } from "../lib/types.mts";
import { memoryStore } from "../test/memory-store.mts";

const port = Number(process.env.PORT ?? 8888);
const passcode = process.env.APP_PASSCODE ?? "preview";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ai: Ai = {
  async lookUpItem({ lot }) {
    await wait(4000);
    return { cost: 0.18, result: {
      ...(lot && { pull_first: ["SAMPLE: gold-tone brooch, top left of photo 1. Check the back for a signature."] }),
      name: "SAMPLE: Sarah Coventry flower brooch, 1960s", confidence: "medium", confidence_reason: "The maker's mark on the back is readable, but the exact design name isn't confirmed.",
      price_low: 12, price_high: 25, price_basis: "asking",
      price_reason: "This is a made-up sample answer for the local preview. Similar brooches are listed at $15 to $30, and sale prices usually land a little under that.",
      about: "A silver-tone costume brooch from a company that sold jewelry through home parties. Condition and complete stones matter most to buyers.",
      facts: [{ label: "Maker", value: "Sarah Coventry" }, { label: "Era", value: "1960s" }, { label: "Material", value: "Appears to be silver-tone metal" }],
      check_next: ["Test the pin and clasp", "Look for missing or cloudy stones"],
      sources: [{ title: "Example page", url: "https://example.com/", note: "Sample link." }],
    } };
  },
  async writePost({ platform, request }) {
    await wait(1200);
    return { platform: platform || "Your post", title: "Vintage Sarah Coventry Flower Brooch Silver Tone 1960s Pin", price: 24,
      description: `SAMPLE for the local preview.${request ? ` You asked: ${request}.` : ""}\n\nVintage flower brooch marked Sarah Coventry.\n\nSize: [ADD SIZE]`,
      facts: [{ label: "Brand", value: "Sarah Coventry" }], hashtags: ["vintagejewelry", "brooch"], fill_in: ["Measure the width and height", "Confirm the clasp works"] };
  },
};
const { store } = memoryStore();
const app = createApp({ store, ai: () => ai, passcode });
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };

createServer(async (req, res) => {
  const url = new URL(req.url!, `http://localhost:${port}`);
  if (url.pathname.startsWith("/api/")) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(url, { method: req.method, headers: { cookie: req.headers.cookie ?? "" }, body: chunks.length ? Buffer.concat(chunks) : undefined });
    let out: Response;
    if (url.pathname.startsWith("/api/run/")) { void app.handleRun(request); out = new Response(null, { status: 202 }); }
    else out = await (url.pathname === "/api/login" ? app.handleLogin(request) : app.handleApi(request));
    res.writeHead(out.status, Object.fromEntries(out.headers)).end(Buffer.from(await out.arrayBuffer()));
    return;
  }
  const path = normalize(url.pathname === "/" ? "/index.html" : url.pathname);
  try {
    const file = await readFile(join(import.meta.dirname, "../public", path));
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream",
      "content-security-policy": "default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'" }).end(file);
  } catch { res.writeHead(404).end("Not found"); }
}).listen(port, () => console.log(`Preview: http://localhost:${port}  passcode: ${passcode}`));
