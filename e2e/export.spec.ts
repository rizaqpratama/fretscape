import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";

async function boot(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("fretboard").locator("canvas")).toBeVisible();
  await page.waitForFunction(() => (window.__fretscape?.frame().frames ?? 0) > 5);
}

async function openExport(page: Page) {
  await page.getByTestId("export-video").click();
  await expect(page.getByTestId("export-dialog")).toBeVisible();
  await page.waitForFunction(() => window.__fretscape!.exported().caps !== null);
  return page.getByTestId("export-dialog");
}

/** Demux the file in Node (independent of the browser that wrote it). */
async function inspect(path: string) {
  const input = new Input({ source: new BufferSource(await readFile(path)), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  return {
    format: (await input.getFormat()).name,
    duration: await input.computeDuration(),
    video: video ? { codec: video.codec, width: video.displayWidth, height: video.displayHeight } : null,
    audio: audio ? { codec: audio.codec, channels: audio.numberOfChannels, rate: audio.sampleRate } : null,
  };
}

/** Decode the export's soundtrack in the page and find when it first becomes audible. */
async function firstOnset(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const url = window.__fretscape!.exported().url!;
    const bytes = await (await fetch(url)).arrayBuffer();
    const ctx = new OfflineAudioContext(1, 48000, 48000);
    const buf = await ctx.decodeAudioData(bytes);
    const x = buf.getChannelData(0);
    for (let i = 0; i < x.length; i++) if (Math.abs(x[i]!) > 0.01) return i / buf.sampleRate;
    return -1;
  });
}

test.describe("video export", () => {
  test.setTimeout(240_000);

  test("exports a loop as MP4 (WebCodecs) with audio in sync with the picture", async ({ page }) => {
    await boot(page);
    // Loop bars 2–3 and export just that, at 75 % speed.
    await page.getByTestId("measure-2").click();
    await page.getByTestId("measure-3").click({ modifiers: ["Shift"] });
    const span = await page.evaluate(() => window.__fretscape!.measureStart(3) - window.__fretscape!.measureStart(1));
    const dlg = await openExport(page);
    const caps = (await page.evaluate(() => window.__fretscape!.exported().caps))!;
    test.skip(!caps.webCodecs || !caps.video.includes("avc"), "This browser has no H.264 WebCodecs encoder");

    await expect(page.getByTestId("range-loop")).toHaveAttribute("data-state", "on");
    await dlg.getByRole("radio", { name: "720p" }).click();
    await dlg.getByRole("slider", { name: "Export speed" }).focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft"); // 100 % → 75 %
    await expect(dlg.getByText("Speed 75%")).toBeVisible();

    const download = page.waitForEvent("download", { timeout: 200_000 });
    await page.getByTestId("export-start").click();
    await expect(page.getByTestId("export-progress")).toBeVisible();
    const file = await download;
    await expect(page.getByTestId("export-result")).toBeVisible();
    expect(file.suggestedFilename()).toMatch(/16x9-720p\.mp4$/);

    const info = await page.evaluate(() => window.__fretscape!.exported());
    expect(info.error).toBeNull();
    expect(info.encoder).toBe("webcodecs");
    expect(info.codecs).toMatch(/^mp4:avc\+(aac|opus)$/);
    const expected = 1 + span / 0.75 + 2; // lead-in + loop at 75 % + tail
    expect(info.duration).toBeCloseTo(expected, 3);
    expect(info.frames).toBe(Math.ceil(expected * 30 - 1e-9));

    // The file as another program sees it.
    const meta = await inspect((await file.path())!);
    expect(meta.format).toMatch(/MP4/i);
    expect(meta.video).toEqual({ codec: "avc", width: 1280, height: 720 });
    expect(meta.audio).toMatchObject({ channels: 2, rate: 48000 });
    expect(meta.duration).toBeGreaterThan(expected - 0.05);
    expect(meta.duration).toBeLessThan(expected + 0.1);

    // Sync: the loop's first note is at its downbeat, which the picture shows at τ = lead-in (1 s).
    const onset = await firstOnset(page);
    expect(onset).toBeGreaterThan(0.99);
    expect(onset).toBeLessThan(1.03);
  });

  test("vertical 9:16 WebM, then the real-time MediaRecorder fallback, and cancelling", async ({ page }) => {
    await boot(page);
    await page.getByTestId("measure-1").click();
    await page.getByTestId("measure-1").click({ modifiers: ["Shift"] });
    const dlg = await openExport(page);
    const caps = (await page.evaluate(() => window.__fretscape!.exported().caps))!;
    await dlg.getByRole("radio", { name: "9:16" }).click();
    await dlg.getByRole("radio", { name: "720p" }).click();
    await expect(dlg.getByText("720×1280")).toBeVisible();

    if (caps.webCodecs && caps.video.includes("vp9")) {
      await page.getByTestId("container-webm").click();
      await expect(dlg.getByText(/VP9 video \+ Opus audio/)).toBeVisible();
      const download = page.waitForEvent("download", { timeout: 200_000 });
      await page.getByTestId("export-start").click();
      const file = await download;
      const meta = await inspect((await file.path())!);
      expect(meta.format).toMatch(/WebM/i);
      expect(meta.video).toEqual({ codec: "vp9", width: 720, height: 1280 });
      expect(meta.audio?.codec).toBe("opus");
      const onset = await firstOnset(page);
      expect(Math.abs(onset - 1)).toBeLessThan(0.03);
    }

    // Cancel a run part-way: no file, a clear message, and the dialog stays usable.
    await dlg.getByRole("radio", { name: "1080p" }).click();
    await page.getByTestId("export-start").click();
    await expect(page.getByTestId("export-progress")).toBeVisible();
    await page.waitForFunction(() => /\d+%/.test(document.querySelector('[data-testid="export-progress"]')?.textContent ?? ""));
    await page.getByTestId("export-progress").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByTestId("export-error")).toHaveText(/cancelled/i);
    await expect(page.getByTestId("export-start")).toBeEnabled();

    // Real-time fallback (what browsers without WebCodecs use).
    test.skip(!caps.mediaRecorder, "No MediaRecorder WebM support");
    await dlg.getByRole("radio", { name: "720p" }).click();
    await dlg.getByRole("combobox", { name: "Encoder" }).click();
    await page.getByRole("option", { name: /Real-time/ }).click();
    const download = page.waitForEvent("download", { timeout: 120_000 });
    await page.getByTestId("export-start").click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/9x16-720p\.webm$/);
    const meta = await inspect((await file.path())!);
    expect(meta.video?.width).toBe(720);
    expect(meta.video?.height).toBe(1280);
    expect(meta.audio).not.toBeNull();
    expect((await page.evaluate(() => window.__fretscape!.exported())).encoder).toBe("mediarecorder");
  });
});
