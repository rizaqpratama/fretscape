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

test("files are parsed in the import worker", async ({ page }) => {
  await boot(page);
  await page.getByTestId("file-input").setInputFiles(path.join(FIXTURES, "fixture-basic.gp"));
  await expect(page.getByTestId("project-title")).toHaveValue("Fixture Basic");
  expect(await page.evaluate(() => window.__fretscape!.importPath())).toBe("worker");
  await page.getByTestId("file-input").setInputFiles(path.join(FIXTURES, "fixture-melody.mid"));
  await expect(page.getByTestId("project-title")).toHaveValue("fixture-melody");
  expect(await page.evaluate(() => window.__fretscape!.importPath())).toBe("worker");
});

test("repeats and endings: tab marks, performance order, bar counter and sync", async ({ page }) => {
  await boot(page);
  await page.getByTestId("file-input").setInputFiles(path.join(FIXTURES, "fixture-repeats.gp"));
  await expect(page.getByTestId("project-title")).toHaveValue("Fixture Repeats");
  // Repeat start on bar 2, closing repeat + "1." on bar 3, "2." on bar 4.
  for (const bar of [2, 3, 4]) await expect(page.getByTestId(`repeat-${bar}`)).toBeVisible();
  await expect(page.getByTestId("repeat-3")).toContainText("1.");
  await expect(page.getByTestId("repeat-4")).toContainText("2.");

  // 6 performed bars × 2 s at 120 bpm; at 200 % the repeat pass of bar 2 sounds at 3–4 s.
  await page.getByTestId("speed-select").selectOption("2");
  await page.getByTestId("play-button").click();
  await page.waitForFunction(() => {
    const p = window.__fretscape!.position();
    return p.time > 6.3 && p.time < 7.6;
  });
  await expect(page.getByTestId("bar-beat")).toContainText("(×2)");
  await expect(page.getByTestId("bar-beat")).toContainText(/^2\./);
  expect(await page.getByTestId("tab-cursor").getAttribute("data-measure")).toBe("1"); // written bar 2
  await expectInSync(page);

  // Then the 2nd ending (written bar 4), skipping the 1st ending.
  await page.waitForFunction(() => {
    const p = window.__fretscape!.position();
    return p.time > 8.3 && p.time < 9.6;
  });
  expect(await page.getByTestId("tab-cursor").getAttribute("data-measure")).toBe("3");
  await expectInSync(page);
});

test("pasted ASCII tab with bends, vibrato, harmonics and slides plays without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await boot(page);
  await page.getByTestId("paste-tab").click();
  await page.getByTestId("paste-tab-text").fill(
    [
      "e|--7b9~----<12>---5h7p5--|--10b12--12~~~--x--x--|",
      "B|------8~------------7/9-|-----------------------|",
      "G|------------------------|--------------------7--|",
      "D|------------------------|-----------------------|",
      "A|------------------------|-----------------------|",
      "E|--0pm-------------------|-----------------------|",
    ].join("\n"),
  );
  await page.getByTestId("paste-tab-import").click();
  await expect(page.getByTestId("project-title")).toHaveValue("Pasted tab");
  await expect(page.getByText(/ASCII tab has no rhythm/)).toBeVisible();
  const notes = await page.evaluate(() => window.__fretscape!.notes("ascii"));
  expect(notes.length).toBeGreaterThan(10);

  await page.getByTestId("play-button").click();
  await page.waitForTimeout(4000);
  await expectInSync(page);
  const stats = await page.evaluate(() => window.__fretscape!.stats());
  expect(stats.scheduledNotes).toBeGreaterThan(8);
  expect(errors).toEqual([]);
});
