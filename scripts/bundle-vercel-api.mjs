/**
 * Bundle the Vercel Harness Capture API into Node ESM JavaScript.
 *
 * Workspace packages export TypeScript source for local `tsx` dev. Vercel's
 * Node runtime cannot load those `.ts` files, which is why `/api/health`
 * crashed with ERR_MODULE_NOT_FOUND. This build compiles the handler and
 * `@paperclipai/*` sources into `server/vercel-api/` so the function can run.
 */
import { rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outdir = resolve(repoRoot, "server/vercel-api");

rmSync(outdir, { recursive: true, force: true });

const nodeBuiltins = new Set([
  "assert", "async_hooks", "buffer", "child_process", "crypto", "diagnostics_channel",
  "dns", "events", "fs", "http", "http2", "https", "module", "net", "os", "path",
  "perf_hooks", "process", "querystring", "readline", "sqlite", "stream",
  "string_decoder", "tls", "tty", "url", "util", "worker_threads", "zlib",
]);

// These packages are optional, native, or hostile to a single-file bundle.
// Keep them external so a missing install cannot crash health or dashboard reads.
const optionalExternals = [
  "@cursor/sdk",
  "@sentry/node",
  "@paperclipai/paperclip-runner",
  "@paperclipai/paperclip-runner/live",
  "embedded-postgres",
  "sharp",
  "bun:sqlite",
  "acpx/runtime",
  // pino locates worker files relative to its package directory. Bundling it
  // rewrites those paths into the Vercel output folder and crashes at import.
  "pino",
  "pino-http",
];

await build({
  absWorkingDir: repoRoot,
  entryPoints: ["server/src/vercel-api.ts"],
  outdir,
  entryNames: "index",
  chunkNames: "chunk-[hash]",
  bundle: true,
  splitting: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: false,
  logLevel: "info",
  external: optionalExternals,
  banner: {
    js: [
      "import { createRequire as __createRequire } from 'node:module';",
      "import { fileURLToPath as __fileURLToPath } from 'node:url';",
      "import { dirname as __pathDirname } from 'node:path';",
      "const require = __createRequire(import.meta.url);",
      "const __filename = __fileURLToPath(import.meta.url);",
      "const __dirname = __pathDirname(__filename);",
    ].join(""),
  },
  plugins: [
    {
      name: "vercel-api-resolve",
      setup(buildApi) {
        buildApi.onResolve({ filter: /^@paperclipai\/db$/ }, () => ({
          path: resolve(repoRoot, "packages/db/src/vercel-runtime.ts"),
        }));
        buildApi.onResolve({ filter: /.*/ }, (args) => {
          if (args.kind === "entry-point") return;
          const specifier = args.path;
          if (specifier.startsWith("node:")) return;
          const bare = specifier.split("/")[0] ?? specifier;
          if (nodeBuiltins.has(specifier) || nodeBuiltins.has(bare)) {
            return { path: `node:${specifier.replace(/^node:/, "")}`, external: true };
          }
        });
      },
    },
  ],
});
