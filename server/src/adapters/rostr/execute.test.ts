import { describe, expect, it } from "vitest";
import { buildRostrInput, execute, parseRostrEvents } from "./execute.js";

describe("rostr adapter", () => {
  it("parses server-sent events and skips junk", () => {
    const body = 'data: {"type":"thought","text":"a"}\n\ndata: nope\n\ndata: {"type":"reply","text":"done"}\n\n';
    expect(parseRostrEvents(body).map((e) => e.type)).toEqual(["thought", "reply"]);
  });

  it("passes the assigned task through", () => {
    expect(buildRostrInput({ name: "Social" }, { paperclipTaskMarkdown: "Draft a post" })).toContain("Draft a post");
  });

  it("fails clearly when Rostr is not configured", async () => {
    delete process.env.ROSTR_API_URL;
    const result = await execute({ config: {}, agent: { name: "x" }, context: {} } as never);
    expect(result.exitCode).toBe(1);
    expect(result.errorMessage).toContain("not connected");
  });
});
