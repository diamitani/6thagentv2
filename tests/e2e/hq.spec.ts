import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

test("HQ shows every business and its org on one screen", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  const seed = path.resolve(import.meta.dirname, "../../scripts/hq-setup.mjs");
  const run = () => execFileSync("node", [seed], { env: { ...process.env, PAPERCLIP_API_URL: baseURL }, encoding: "utf8" });
  console.log(run());
  // A second run must not add anyone.
  expect(run()).toContain("Artispreneur: 34 employees");

  const companies = await (await page.request.get("/api/companies")).json();
  const company = companies.find((c: { name: string }) => c.name === "Artispreneur");
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`/${company.issuePrefix}/hq`);
  for (const name of ["Artispreneur", "SalesGency", "LetsVibeAI"]) {
    const board = page.getByRole("region", { name });
    await expect(board.getByText("Chief of Staff").first()).toBeVisible();
    await expect(board.getByRole("button", { name: /Prospecting/ })).toBeVisible();
  }
  await page.screenshot({ path: "test-results/hq-shots/1-hq.png", fullPage: true });

  const board = page.getByRole("region", { name: "Artispreneur" });
  await board.getByRole("button", { name: /Social/ }).click();
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await page.getByLabel("Give a task").fill("Draft this week's posting calendar");
  await page.getByRole("button", { name: "Assign" }).click();
  await expect(page.getByRole("status")).toHaveText("Task assigned");
  await expect(page.locator("aside").getByText("Draft this week's posting calendar")).toBeVisible();
  await page.screenshot({ path: "test-results/hq-shots/2-panel.png" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Close" }).click();
  await page.screenshot({ path: "test-results/hq-shots/3-phone.png" });
});
