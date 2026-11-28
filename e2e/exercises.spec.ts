import { expect, test, type Page } from "@playwright/test";

async function boot(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("fretboard").locator("canvas")).toBeVisible();
  await page.waitForFunction(() => (window.__fretscape?.frame().frames ?? 0) > 5);
}

test("technique exercises: preview on the neck, progressive tempo, practice log", async ({ page }) => {
  await boot(page);
  await page.getByTestId("open-exercises").click();
  await expect(page.getByTestId("exercise-panel")).toBeVisible();
  await expect(page.getByTestId("practice-log")).toContainText("No sessions yet");

  // Chromatic 1-2-3-4 at fret 5: the neck previews frets 5–8 on every string.
  await page.getByTestId("exercise-chromatic").click();
  await page.waitForFunction(() => window.__fretscape!.frame().overlay);
  await expect.poll(async () => (await page.evaluate(() => window.__fretscape!.frame().markers)).length).toBe(24);
  await expect(page.getByTestId("exercise-summary")).toContainText("5 tempo rounds: 70 → 90 bpm");

  await page.getByTestId("start-exercise").click();
  await expect(page.getByTestId("project-title")).toHaveValue(/Chromatic — 1-2-3-4 \(70→90 bpm\)/);
  await expect(page.getByTestId("exercise-banner")).toBeVisible();
  const notes = await page.evaluate(() => window.__fretscape!.notes("exercise"));
  expect(notes.length).toBe(48 * 2 * 5); // cycle × repetitions × tempo rounds
  expect(notes.slice(0, 4).map((n) => n.finger)).toEqual([1, 2, 3, 4]);

  // Practice at double speed for a few seconds: the transport plays, the session is tracked.
  await page.getByTestId("speed-select").selectOption("2");
  await page.getByTestId("play-button").click();
  await page.waitForFunction(() => window.__fretscape!.position().status === "playing");
  await page.waitForTimeout(6500);
  const r = await page.evaluate(() => {
    const f = window.__fretscape!.frame();
    return { f, expected: window.__fretscape!.expectedActive(f.trackId, f.time) };
  });
  expect(new Set(r.f.markers)).toEqual(new Set(r.expected));
  await page.getByTestId("play-button").click();

  // Returning ends the session and records it in the log.
  await page.getByTestId("exercise-return").click();
  await expect(page.getByTestId("project-title")).toHaveValue("Etude in A Minor");
  await page.getByTestId("panel-exercises").click();
  const entry = page.getByTestId("practice-entry").first();
  await expect(entry).toContainText("Chromatic — 1-2-3-4");
  await expect(entry).toContainText(/up to 1[0-9]0 bpm/); // 70+ bpm × 2 speed
  await expect(entry).toContainText(/Continue from/);

  // The log survives a reload (IndexedDB).
  await page.reload();
  await boot(page);
  await page.getByTestId("open-exercises").click();
  await expect(page.getByTestId("practice-entry").first()).toContainText("Chromatic — 1-2-3-4");
});

test("every exercise type previews and starts", async ({ page }) => {
  await boot(page);
  await page.getByTestId("open-exercises").click();
  for (const t of ["alternate-picking", "chromatic", "finger-independence", "string-skipping", "legato", "pentatonic-runs", "sweep-picking"]) {
    await page.getByTestId(`exercise-${t}`).click();
    for (const d of [1, 3]) {
      await page.getByTestId(`difficulty-${d}`).click();
      await expect(page.getByTestId("start-exercise")).toBeEnabled();
    }
  }
  await page.getByTestId("exercise-legato").click();
  await page.getByTestId("start-exercise").click();
  await expect(page.getByTestId("project-title")).toHaveValue(/Legato/);
  await expect(page.getByTestId("sidebar")).toContainText("Hammer-on");
});
