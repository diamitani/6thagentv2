/// <reference path="../server/src/types/express.d.ts" />
import { handleVercelApi } from "../server/src/vercel-api.js";

// Vercel invokes this for /api/*. Local `pnpm dev` does not load this file.
export default function handler(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) {
  return handleVercelApi(req, res);
}
