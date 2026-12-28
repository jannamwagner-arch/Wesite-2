import type { Config } from "@netlify/functions";
import { app } from "../../lib/netlify.mts";

export default (req: Request) => app().handleApi(req);

export const config: Config = { path: ["/api/lookups", "/api/lookups/*"] };
