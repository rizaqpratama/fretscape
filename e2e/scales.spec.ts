import { expect, test, type Page } from "@playwright/test";

async function boot(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("fretboard").locator("canvas")).toBeVisible();
  await page.waitForFunction(() => (window.__fretscape?.frame().frames ?? 0) > 5);
}
const primaryMarkers = (page: Page) => page.evaluate(() => window.__fretscape!.frame().markers);

test("scale library shows positions on the neck and turns them into practice runs", async ({ page }) => {
  await boot(page);
  await page.getByTestId("open-scale-library").click();
  await expect(page.getByTestId("scale-explorer")).toBeVisible();
  await expect(page.getByTestId("scale-title")).toHaveText("A minor pentatonic");
  await expect(page.getByTestId("scale-notes")).toHaveText("A C D E G");

  // Position 1 = the classic box at frets 5–8: 12 notes lit on the neck.
  await page.waitForFunction(() => window.__fretscape!.frame().overlay);
  await expect.poll(async () => (await primaryMarkers(page)).length).toBe(12);
  expect(await primaryMarkers(page)).toContain("scale-5-5");

  // Blues adds the ♭5 (two of them in this box).
  await page.getByTestId("scale-select").click();
  await page.getByRole("option", { name: "Blues" }).click();
  await expect(page.getByTestId("scale-notes")).toHaveText("A C D Eb E G");
  await expect.poll(async () => (await primaryMarkers(page)).length).toBe(14);

  // Whole neck: only roots are drawn bright.
  await page.getByTestId("pattern-0").click();
  await expect(page.getByTestId("practice-scale")).toBeDisabled();
  await expect.poll(async () => (await primaryMarkers(page)).length).toBeGreaterThan(5);

  // Back to position 1 and practice it in the player.
  await page.getByTestId("pattern-1").click();
  await page.getByTestId("practice-scale").click();
  await expect(page.getByTestId("project-title")).toHaveValue("A blues — position 1");
  await expect(page.getByTestId("exercise-banner")).toBeVisible();
  await expect(page.getByTestId("tablature")).toBeVisible();
  const notes = await page.evaluate(() => window.__fretscape!.notes("exercise"));
  expect(notes.length).toBe((14 + 12) * 2 + 1); // 2 repeats of up & down, plus the final root
  expect(notes[0]!.midi).toBe(45); // A2 on the low E string

  // It plays like any song, with the fretboard in sync.
  await page.getByTestId("play-button").click();
  await page.waitForFunction(() => window.__fretscape!.position().status === "playing");
  await page.waitForTimeout(3500); // count-in (one bar at 80 bpm = 3 s), then notes
  const r = await page.evaluate(() => {
    const f = window.__fretscape!.frame();
    return { f, expected: window.__fretscape!.expectedActive(f.trackId, f.time) };
  });
  expect(r.f.overlay).toBe(false);
  expect(new Set(r.f.markers)).toEqual(new Set(r.expected));
  expect(r.f.markers.length).toBeGreaterThan(0);

  // Return to the original song.
  await page.getByTestId("exercise-return").click();
  await expect(page.getByTestId("project-title")).toHaveValue("Etude in A Minor");
  await expect(page.getByTestId("exercise-banner")).toHaveCount(0);
  await expect(page.getByTestId("track-lead")).toBeVisible();
});
