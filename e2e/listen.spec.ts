import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { writePluckWav } from "./helpers/wav";

// A fake microphone: open A string (A2) plucked every 0.6 s = quarter notes at 100 bpm.
// Generated with Fretscape's own plucked-string synth (original audio).
const WAV = path.join(__dirname, "../test-results/fake-mic-a2.wav");
mkdirSync(path.dirname(WAV), { recursive: true });
writePluckWav(WAV, { midi: 45, period: 0.6, seconds: 6 });

test.use({
  launchOptions: {
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--autoplay-policy=no-user-gesture-required",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${WAV}`,
    ],
  },
});

async function boot(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("fretboard").locator("canvas")).toBeVisible();
  await page.waitForFunction(() => (window.__fretscape?.frame().frames ?? 0) > 5);
}

test("microphone: tuner hears A2 and calibration measures the click latency", async ({ page }) => {
  await boot(page);
  await page.getByTestId("panel-listen").click();
  await page.getByTestId("mic-on").click();
  await expect.poll(() => page.evaluate(() => window.__fretscape!.listen().status)).toBe("on");
  await expect(page.getByTestId("tuner-note")).toHaveText("A2", { timeout: 10_000 });
  await page.getByTestId("calibrate").click();
  // 8 clicks 0.6 s apart; the fake mic plucks on the same period, so every click "hears" one.
  await expect(page.getByTestId("calibration-message")).toContainText(/Measured \d+ ms|Heard \d of 8/, { timeout: 15_000 });
});

test("play along: notes played on the beat are scored correct and coloured in the tab", async ({ page }) => {
  await boot(page);
  // The part to play: open A string, quarter notes (ASCII tab imports at 100 bpm).
  await page.getByTestId("paste-tab").click();
  await page.getByTestId("paste-tab-text").fill(
    ["e|----------------|----------------|----------------|", "B|----------------|----------------|----------------|", "G|----------------|----------------|----------------|", "D|----------------|----------------|----------------|", "A|0---0---0---0---|0---0---0---0---|0---0---0---0---|", "E|----------------|----------------|----------------|"].join("\n"),
  );
  await page.getByTestId("paste-tab-import").click();
  await expect(page.getByTestId("project-title")).toHaveValue("Pasted tab");

  await page.getByTestId("panel-listen").click();
  await page.getByTestId("mic-on").click();
  await expect.poll(() => page.evaluate(() => window.__fretscape!.listen().status)).toBe("on");

  // "Calibrate" against the song's beat grid: the fake mic loops independently of playback, so
  // measure its phase relative to the beats of THIS playback (stopping and restarting would
  // re-anchor the grid) and use it as the latency, which is what calibration measures.
  await page.getByTestId("play-button").click();
  await page.waitForTimeout(2000);
  const onsets = await page.evaluate(() => window.__fretscape!.listen().onsetSongTimes);
  expect(onsets.length).toBeGreaterThan(2);
  const phases = onsets.slice(-3).map((t) => ((t % 0.6) + 0.6) % 0.6).sort((a, b) => a - b);
  const phase = phases[1]!;
  // Changing the latency starts a new take; clear the old results and keep playing.
  await page.evaluate((ms) => window.__fretscape!.setLatencyMs(ms), Math.round(phase * 1000));
  const clear = page.getByRole("button", { name: "Clear", exact: true });
  if (await clear.count()) await clear.click();
  await page.waitForTimeout(4300);
  await page.getByTestId("play-button").click(); // pause: the take ends here

  const l = await page.evaluate(() => window.__fretscape!.listen());
  expect(l.scored).toBeGreaterThanOrEqual(5);
  expect(l.score).toBeGreaterThanOrEqual(75);
  const verdicts = Object.values(l.verdicts);
  expect(verdicts.filter((v) => v === "correct").length).toBeGreaterThanOrEqual(5);
  await expect(page.getByTestId("feedback-score")).toBeVisible();
  await expect(page.locator(".tab-note.fb-correct").first()).toBeVisible();
  await expect(page.getByTestId("takes")).toBeVisible();
});
