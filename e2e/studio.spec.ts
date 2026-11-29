import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const FIXTURES = path.join(__dirname, "../src/tests/fixtures");

async function boot(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("fretboard").locator("canvas")).toBeVisible();
  await expect(page.getByTestId("measure-1")).toBeVisible();
  await page.waitForFunction(() => (window.__fretscape?.frame().frames ?? 0) > 5);
}

/** Assert the fretboard shows exactly the notes that sound at the frame's clock time. */
async function expectFretboardInSync(page: Page, samples = 12) {
  let nonEmpty = 0;
  for (let i = 0; i < samples; i++) {
    const r = await page.evaluate(() => {
      const f = window.__fretscape!.frame();
      return { f, expected: window.__fretscape!.expectedActive(f.trackId, f.time) };
    });
    expect(new Set(r.f.markers)).toEqual(new Set(r.expected));
    if (r.f.markers.length) nonEmpty++;
    await page.waitForTimeout(137);
  }
  expect(nonEmpty).toBeGreaterThan(samples / 3);
}

test("boots with the original demo song", async ({ page }) => {
  await boot(page);
  await expect(page.getByTestId("project-title")).toHaveValue("Etude in A Minor");
  await expect(page.getByTestId("track-lead")).toBeVisible();
  await expect(page.getByTestId("track-rhythm")).toBeVisible();
  await expect(page.getByTestId("measure-8")).toBeVisible();
  await expect(page.getByTestId("export-video")).toBeEnabled();
});

test("plays audio and keeps fretboard, tab and clock in sync", async ({ page }) => {
  await boot(page);
  await page.getByTestId("play-button").click();
  await page.waitForFunction(() => window.__fretscape!.position().status === "playing");
  await page.waitForTimeout(400);
  const stats = await page.evaluate(() => window.__fretscape!.stats());
  expect(stats.audio).toBe(true);
  expect(stats.scheduledNotes).toBeGreaterThan(0);
  await expectFretboardInSync(page);

  // The tab cursor sits in the measure the clock is in.
  const { measure, expected } = await page.evaluate(() => {
    const t = window.__fretscape!.position().time;
    let m = 0;
    while (!Number.isNaN(window.__fretscape!.measureStart(m + 1)) && window.__fretscape!.measureStart(m + 1) <= t) m++;
    return { measure: document.querySelector<HTMLElement>("[data-testid=tab-cursor]")!.dataset.measure, expected: String(m) };
  });
  expect(measure).toBe(expected);

  // Pause holds position.
  await page.getByTestId("play-button").click();
  const p1 = await page.evaluate(() => window.__fretscape!.position().time);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__fretscape!.position().time)).toBeCloseTo(p1, 5);
});

test("playback speed scales time", async ({ page }) => {
  await boot(page);
  await page.getByTestId("speed-select").selectOption("0.5");
  await page.getByTestId("play-button").click();
  await page.waitForTimeout(500);
  const a = await page.evaluate(() => ({ t: window.__fretscape!.position().time, w: performance.now() }));
  await page.waitForTimeout(1500);
  const b = await page.evaluate(() => ({ t: window.__fretscape!.position().time, w: performance.now() }));
  const rate = (b.t - a.t) / ((b.w - a.w) / 1000);
  expect(rate).toBeGreaterThan(0.4);
  expect(rate).toBeLessThan(0.6);
  await expectFretboardInSync(page, 6);
});

test("seeks to measures from the tab and the transport", async ({ page }) => {
  await boot(page);
  await page.getByTestId("measure-5").click();
  const m5 = await page.evaluate(() => window.__fretscape!.measureStart(4));
  expect(await page.evaluate(() => window.__fretscape!.position().time)).toBeCloseTo(m5, 5);
  await page.getByRole("button", { name: "Next measure" }).click();
  expect(await page.evaluate(() => window.__fretscape!.position().time)).toBeCloseTo(await page.evaluate(() => window.__fretscape!.measureStart(5)), 5);
  await page.getByRole("button", { name: "Previous measure" }).click();
  expect(await page.evaluate(() => window.__fretscape!.position().time)).toBeCloseTo(m5, 5);
});

test("loops a measure range seamlessly", async ({ page }) => {
  await boot(page);
  await page.getByTestId("measure-5").click();
  await page.getByTestId("measure-6").click({ modifiers: ["Shift"] });
  await expect(page.getByTestId("loop-button")).toContainText("m5–6");
  await page.getByTestId("speed-select").selectOption("2");
  const [start, end] = await page.evaluate(() => [window.__fretscape!.measureStart(4), window.__fretscape!.measureStart(6)]);
  await page.getByTestId("play-button").click();
  let wrapped = false;
  let last = -1;
  for (let i = 0; i < 40; i++) {
    const t = await page.evaluate(() => window.__fretscape!.position().time);
    expect(t).toBeGreaterThanOrEqual(start - 1e-6);
    expect(t).toBeLessThan(end + 1e-6);
    if (t < last - 1) wrapped = true;
    last = t;
    await page.waitForTimeout(100);
  }
  expect(wrapped).toBe(true);
  await expectFretboardInSync(page, 6);
});

test("imports a Guitar Pro file and plays the selected track", async ({ page }) => {
  await boot(page);
  await page.getByTestId("file-input").setInputFiles(path.join(FIXTURES, "fixture-basic.gp"));
  await expect(page.getByTestId("project-title")).toHaveValue("Fixture Basic");
  await expect(page.getByText('Imported "Fixture Basic" (2 tracks).')).toBeVisible();
  await page.getByTestId("track-t1").click();
  await expect(page.getByRole("img", { name: "Tablature for Bass" })).toBeVisible();
  await page.getByTestId("play-button").click();
  await page.waitForTimeout(300);
  const f = await page.evaluate(() => window.__fretscape!.frame());
  expect(f.trackId).toBe("t1");
  await expectFretboardInSync(page, 6);
});

test("reports unreadable files without losing the current song", async ({ page }) => {
  await boot(page);
  await page.getByTestId("file-input").setInputFiles({
    name: "broken.gp",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("definitely not a guitar pro file"),
  });
  await expect(page.getByRole("alert").filter({ hasText: "Could not read" })).toBeVisible();
  await expect(page.getByTestId("project-title")).toHaveValue("Etude in A Minor");
});

test("saves a project locally and reopens it", async ({ page }) => {
  await boot(page);
  await page.getByTestId("project-title").fill("E2E Practice");
  await page.getByTestId("speed-select").selectOption("0.75");
  await page.getByTestId("measure-3").click();
  await page.getByTestId("measure-4").click({ modifiers: ["Shift"] });
  await page.getByTestId("track-rhythm").click();
  await page.getByTestId("save-button").click();
  await expect(page.getByText('Saved "E2E Practice".')).toBeVisible();

  await page.reload();
  await boot(page);
  await expect(page.getByTestId("project-title")).toHaveValue("Etude in A Minor");
  await page.getByRole("button", { name: "Open" }).click();
  await page.getByTestId("open-E2E Practice").click();
  await expect(page.getByTestId("project-title")).toHaveValue("E2E Practice");
  await expect(page.getByTestId("speed-select")).toHaveValue("0.75");
  await expect(page.getByTestId("loop-button")).toContainText("m3–4");
  await expect(page.getByTestId("track-rhythm")).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => window.__fretscape!.position().speed)).toBe(0.75);
});

test("switches between all five view modes", async ({ page }) => {
  await boot(page);
  for (const mode of ["flat2d", "player", "instructor", "highway", "neck3d"]) {
    await page.getByTestId(`view-${mode}`).click();
    await expect(page.getByTestId(`view-${mode}`)).toHaveAttribute("data-state", "on");
    const before = await page.evaluate(() => window.__fretscape!.frame().frames);
    await page.waitForFunction((b) => window.__fretscape!.frame().frames > b + 3, before);
  }
});

test("switches the guitar body, finish and pickguard", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("combobox", { name: "Guitar body" })).toContainText("S-style");
  // Planned styles are listed but not selectable.
  await page.getByRole("combobox", { name: "Guitar body" }).click();
  await expect(page.getByRole("option", { name: /T-style.*planned/ })).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("option", { name: "Simple" }).click();
  await expect(page.getByRole("combobox", { name: "Body finish" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Guitar body" }).click();
  await page.getByRole("option", { name: /S-style/ }).click();
  await page.getByRole("combobox", { name: "Body finish" }).click();
  await page.getByRole("option", { name: /Midnight/ }).click();
  await page.getByRole("radio", { name: "Black" }).click();
  await page.keyboard.press("Escape");
  // The scene keeps rendering after the swaps.
  const before = await page.evaluate(() => window.__fretscape!.frame().frames);
  await page.waitForFunction((n) => window.__fretscape!.frame().frames > n + 5, before);
  // …and the choice is remembered.
  await page.reload();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("combobox", { name: "Body finish" })).toContainText("Midnight");
});
