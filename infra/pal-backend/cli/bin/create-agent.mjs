#!/usr/bin/env node
import { main } from "../src/create-agent.mjs";

main(process.argv.slice(2)).catch((err) => {
  console.error(`create-agent: ${err?.message ?? err}`);
  process.exit(1);
});
