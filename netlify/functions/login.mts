import type { Config } from "@netlify/functions";
import { app } from "../../lib/netlify.mts";

export default (req: Request) => app().handleLogin(req);

export const config: Config = {
  path: "/api/login",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 10 },
};
