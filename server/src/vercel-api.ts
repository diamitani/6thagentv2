import type { IncomingMessage, ServerResponse } from "node:http";
import type { Express } from "express";
import type { Db } from "@paperclipai/db/client";

let appPromise: Promise<Express> | null = null;

function databaseUrl(): string | null {
  const value = process.env.DATABASE_URL?.trim();
  return value ? value : null;
}

async function harnessApp(db: Db) {
  const { default: express } = await import("express");
  const { errorHandler } = await import("./middleware/error-handler.js");
  const { actorMiddleware } = await import("./middleware/auth.js");
  const { harnessCaptureRoutes } = await import("./routes/harness-capture.js");
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));
  app.get(["/api/health", "/health"], (_req, res) => {
    res.json({ status: "ok", hosting: "vercel" });
  });
  app.use(actorMiddleware(db, { deploymentMode: "authenticated" }));
  app.use("/api", harnessCaptureRoutes(db));
  app.use(harnessCaptureRoutes(db));
  app.use(errorHandler);
  return app;
}

export function vercelApp(): Promise<Express> {
  const url = databaseUrl();
  if (!url) return Promise.reject(new Error("DATABASE_URL is not set"));
  appPromise ??= import("@paperclipai/db/client").then(({ createDb }) => harnessApp(createDb(url)));
  return appPromise;
}

export async function handleVercelApi(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = req.url?.split("?")[0] ?? "/";
  if (path === "/api/health" || path === "/health") {
    res.statusCode = 200;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ status: "ok", hosting: "vercel" }));
    return;
  }
  if (!databaseUrl()) {
    res.statusCode = 503;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({
      error: "DATABASE_URL is required before the Vercel API can read Harness Capture.",
    }));
    return;
  }
  const app = await vercelApp();
  app(req, res);
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleVercelApi(req, res);
}
