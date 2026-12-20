import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { handleVercelApi } from "../vercel-api.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const vercel = JSON.parse(readFileSync(path.join(root, "vercel.json"), "utf8")) as {
  buildCommand: string;
  outputDirectory: string;
  rewrites: Array<{ source: string; destination: string }>;
};

function matchesSpa(pathname: string): boolean {
  return vercel.rewrites.some((rewrite) => {
    if (rewrite.destination !== "/index.html") return false;
    if (!rewrite.source.includes("(?!")) {
      const pattern = `^${rewrite.source.replace(/:[A-Za-z]+/g, "[^/]+")}$`;
      return new RegExp(pattern).test(pathname);
    }
    return new RegExp(`^${rewrite.source}$`).test(pathname);
  });
}

function response() {
  let statusCode = 0;
  let body = "";
  const headers = new Map<string, string>();
  const res = {
    statusCode,
    setHeader(name: string, value: string) {
      headers.set(name, value);
    },
    end(chunk?: string) {
      body = chunk ?? "";
    },
  };
  return {
    res: res as unknown as ServerResponse,
    read() {
      return { statusCode: (res as { statusCode: number }).statusCode, body, headers };
    },
    assignStatus(code: number) {
      (res as { statusCode: number }).statusCode = code;
    },
  };
}

describe("Vercel hosting", () => {
  it("builds the UI and rewrites public and dashboard routes to the SPA shell", () => {
    expect(vercel.outputDirectory).toBe("ui/dist");
    expect(vercel.buildCommand).toContain("@paperclipai/ui build");
    expect(vercel.buildCommand).toContain("bundle-vercel-api.mjs");
    expect(vercel.buildCommand).toContain("rm -rf .claude");
    expect(matchesSpa("/landing")).toBe(true);
    expect(matchesSpa("/welcome")).toBe(true);
    expect(matchesSpa("/harness")).toBe(true);
    expect(matchesSpa("/PAP/harness")).toBe(true);
    expect(matchesSpa("/api/health")).toBe(false);
    expect(matchesSpa("/api/companies/1/harness-capture")).toBe(false);
    expect(matchesSpa("/assets/index.js")).toBe(false);
  });

  it("ships a JavaScript API handler and keeps the company-creator skill target available", () => {
    const handler = readFileSync(path.join(root, "api/index.js"), "utf8");
    expect(handler).toContain("../server/vercel-api/index.js");
    expect(vercel.rewrites.some((rewrite) => rewrite.source === "/api/(.*)" && rewrite.destination === "/api")).toBe(true);
    const ignored = spawnSync(
      "git",
      ["check-ignore", "--no-index", ".agents/skills/company-creator/SKILL.md"],
      { cwd: root, encoding: "utf8" },
    );
    expect(ignored.status).toBe(1);
  });

  it("bundles workspace TypeScript so the Vercel handler loads as Node ESM", async () => {
    const bundled = spawnSync("node", ["scripts/bundle-vercel-api.mjs"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(bundled.status).toBe(0);
    const entry = readFileSync(path.join(root, "server/vercel-api/index.js"), "utf8");
    expect(entry).not.toMatch(/@paperclipai\/db\/src\/.+\.ts/);
    const { default: handler } = await import(pathToFileURL(path.join(root, "api/index.js")).href);
    const previous = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const health = response();
      await handler({ url: "/api/health" } as IncomingMessage, health.res);
      expect(health.read().body).toContain("\"hosting\":\"vercel\"");

      const missing = response();
      await handler({ url: "/api/companies/co/harness-capture" } as IncomingMessage, missing.res);
      expect(missing.res.statusCode).toBe(503);
      expect(missing.read().body).toContain("DATABASE_URL");
    } finally {
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    }
  });

  it("answers the Vercel health check without a database and refuses other API calls", async () => {
    const previous = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const health = response();
      await handleVercelApi({ url: "/api/health" } as IncomingMessage, health.res);
      expect(health.read().body).toContain("\"hosting\":\"vercel\"");

      const missing = response();
      await handleVercelApi({ url: "/api/companies/co/harness-capture" } as IncomingMessage, missing.res);
      expect(missing.res.statusCode).toBe(503);
      expect(missing.read().body).toContain("DATABASE_URL");
    } finally {
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    }
  });
});