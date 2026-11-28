import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const FIXTURES = path.join(__dirname, "../src/tests/fixtures");

async function boot(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("fretboard").locator("canvas")).toBeVisible();
  await page.waitForFunction(() => (window.__fretscape?.frame().frames ?? 0) > 5);
}

async function expectInSync(page: Page) {
  const r = await page.evaluate(() => {
    const f = window.__fretscape!.frame();
    return { f, expected: window.__fretscape!.expectedActive(f.trackId, f.time) };
  });
  expect(new Set(r.f.markers)).toEqual(new Set(r.expected));
}

test("D.S. al Coda: markings in the tab and the jumps are followed", async ({ page }) => {
  await boot(page);
  await page.getByTestId("file-input").setInputFiles(path.join(FIXTURES, "fixture-jumps.gp"));
  await expect(page.getByTestId("project-title")).toHaveValue("Fixture Jumps");
  await expect(page.getByTestId("direction-2")).toHaveText("Segno");
  await expect(page.getByTestId("direction-3")).toHaveText("To Coda");
  await expect(page.getByTestId("direction-4")).toHaveText("D.S. al Coda");
  await expect(page.getByTestId("direction-5")).toHaveText("Coda");
  // No "not supported" warning any more.
  await expect(page.getByText(/does not follow yet/)).toHaveCount(0);

  // Performed: 1 2 3 4 | 2 3 | 5 — seven 2-second bars, at 200 % 1 s each.
  await page.getByTestId("speed-select").selectOption("2");
  await page.getByTestId("play-button").click();
  // 5th performed bar (song time 8–10 s) is written bar 2 again, after the D.S.
  await page.waitForFunction(() => {
    const p = window.__fretscape!.position();
    return p.time > 8.3 && p.time < 9.6;
  });
  expect(await page.getByTestId("tab-cursor").getAttribute("data-measure")).toBe("1");
  await expect(page.getByTestId("bar-beat")).toContainText("(×2)");
  await expectInSync(page);
  // 7th performed bar (12–14 s) is the Coda (written bar 5): bar 4 is not played again.
  await page.waitForFunction(() => {
    const p = window.__fretscape!.position();
    return p.time > 12.3 && p.time < 13.6;
  });
  expect(await page.getByTestId("tab-cursor").getAttribute("data-measure")).toBe("4");
  await expectInSync(page);
});

test("standard notation is engraved, follows playback and seeks on click", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await boot(page);
  await page.getByTestId("panel-notation").click();
  const status = page.getByTestId("notation-status");
  await expect(status).toContainText("Click a note", { timeout: 20_000 });
  const svg = page.getByTestId("notation").locator("svg").first();
  await expect(svg).toBeVisible();
  // alphaTab draws its "♪ alphaTab.net" attribution as vector outlines (not text) on scores longer
  // than 10 bars; nothing in Fretscape hides or crops it (verified visually, see DECISIONS D31).
  await expect(page.getByTestId("notation")).toContainText("Etude in A Minor");

  // The cursor follows the transport clock.
  await page.getByTestId("play-button").click();
  await page.waitForTimeout(600);
  const t1 = await page.getByTestId("notation-cursor").evaluate((el) => (el as HTMLElement).style.transform);
  await page.waitForTimeout(1200);
  const t2 = await page.getByTestId("notation-cursor").evaluate((el) => (el as HTMLElement).style.transform);
  expect(t1).toMatch(/translate/);
  expect(t2).not.toBe(t1);
  await page.getByTestId("play-button").click();

  // Clicking a note later in the score seeks there.
  const before = await page.evaluate(() => window.__fretscape!.position().time);
  const box = (await page.getByTestId("notation").locator("svg").first().boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.8, box.y + 80);
  await expect.poll(() => page.evaluate(() => window.__fretscape!.position().time)).not.toBe(before);

  // Notation only re-engraves.
  await page.getByTestId("notation-score").click();
  await expect(status).toContainText("Click a note", { timeout: 20_000 });
  expect(errors).toEqual([]);
});

test("notation works for imported files with repeats", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await boot(page);
  await page.getByTestId("file-input").setInputFiles(path.join(FIXTURES, "fixture-repeats.gp"));
  await expect(page.getByTestId("project-title")).toHaveValue("Fixture Repeats");
  await page.getByTestId("panel-notation").click();
  await expect(page.getByTestId("notation-status")).toContainText("Click a note", { timeout: 20_000 });
  expect(errors).toEqual([]);
});
