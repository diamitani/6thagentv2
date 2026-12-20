// Vercel serves /api/* from this JavaScript handler. A plain `api/[...path]`
// function matches only one path segment, so nested Harness Capture routes
// rewrite here. The TypeScript sources and workspace packages are compiled
// into server/vercel-api during the Vercel build.
export { default } from "../server/vercel-api/index.js";
