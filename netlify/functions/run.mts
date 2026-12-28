import type { Config } from "@netlify/functions";
import { app } from "../../lib/netlify.mts";

export default (req: Request) => app().handleRun(req);

export const config: Config = { path: "/api/run/:id", method: "POST", background: true };
