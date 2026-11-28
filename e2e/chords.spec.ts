import { expect, test, type Page } from "@playwright/test";

async function boot(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("fretboard").locator("canvas")).toBeVisible();
  await page.waitForFunction(() => (window.__fretscape?.frame().frames ?? 0) > 5);
}

test("chord library shows voicings on the neck, strums them, and returns to the song", async ({ page }) => {
  await boot(page);
  await page.getByTestId("open-chord-library").click();
  await expect(page.getByTestId("chord-explorer")).toBeVisible();
  await expect(page.getByTestId("panel-chords")).toHaveAttribute("aria-selected", "true");

  // Default: C major, easiest first = open C shape on the neck (A3 D2 G0 B1 e0, low E muted).
  await expect(page.getByTestId("chord-symbol")).toHaveText("C");
  await expect(page.getByTestId("voicing-0")).toContainText("Open C shape");
  await page.waitForFunction(() => window.__fretscape!.frame().overlay);
  const markers = await page.evaluate(() => window.__fretscape!.frame().markers);
  expect(new Set(markers)).toEqual(new Set(["chord-4-3", "chord-3-2", "chord-2-0", "chord-1-1", "chord-0-0"]));

  // Clicking a voicing strums it on the audio clock.
  const before = await page.evaluate(() => window.__fretscape!.stats().scheduledNotes);
  await page.getByTestId("voicing-0").click();
  await expect.poll(() => page.evaluate(() => window.__fretscape!.stats().scheduledNotes)).toBe(before + 5);

  // F major includes the E-shape barre; 1st inversions are all slash chords over the 3rd.
  await page.getByTestId("root-F").click();
  await expect(page.getByTestId("voicing-list")).toContainText("E-shape barre");
  await page.getByTestId("inv-first").click();
  const symbols = await page.getByTestId("voicing-list").locator("li span.font-medium").allTextContents();
  expect(symbols.length).toBeGreaterThan(0);
  for (const s of symbols) expect(s).toBe("F/A");

  // Quality picker: B minor's chord tones are spelled with F#.
  await page.getByTestId("inv-all").click();
  await page.getByTestId("root-B").click();
  await page.getByTestId("quality-select").click();
  await page.getByRole("option", { name: /^Minor \(/ }).click();
  await expect(page.getByTestId("chord-summary")).toContainText("B · D · F#");

  // Back to the song: the overlay disappears and the fretboard follows the tab again.
  await page.getByTestId("panel-tab").click();
  await page.waitForFunction(() => !window.__fretscape!.frame().overlay);
  await expect(page.getByTestId("tablature")).toBeVisible();
});
