import { getStore } from "@netlify/blobs";
import { createAi } from "./ai.mts";
import { createApp } from "./app.mts";
import type { Store } from "./types.mts";

export const app = () => createApp({
  store: getStore({ name: "hangtag", consistency: "strong" }) as unknown as Store,
  ai: (model) => createAi(undefined, model),
  passcode: process.env.APP_PASSCODE,
});
