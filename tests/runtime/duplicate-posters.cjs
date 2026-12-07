const { _electron } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");

async function main() {
  const root = path.resolve(process.argv[2] || ".");
  const profile = path.join(root, "diagnostics", "poster-actions-" + Date.now());
  fs.mkdirSync(profile, { recursive: true });
  const env = { ...process.env, MLA_USER_DATA_DIR: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_RENDERER_URL;
  const app = await _electron.launch({
    executablePath: process.env.MLA_TEST_EXECUTABLE || require("electron"),
    args: [root], env,
  });
  try {
    const page = await app.firstWindow();
    const rendererErrors = [];
    page.on("pageerror", error => rendererErrors.push(error.message));
    await page.setViewportSize({ width: 1440, height: 880 });
    // Keep pagination deterministic: the off-page fixtures must stay unloaded
    // until the test deliberately asks for them.
    await page.addInitScript(() => {
      window.IntersectionObserver = class {
        root = null;
        rootMargin = "0px";
        thresholds = [0];
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() { return []; }
      };
    });
    await app.evaluate(({ ipcMain }) => {
      globalThis.posterRecords = ["a", "b", "c"].map((id, index) => ({
        id, title: index === 2 ? "Different movie" : "Repeated movie", displayName: null,
        videoId: index === 2 ? "XYZ-999" : "ABC-123", sourcePath: "X:/" + id + ".mp4",
        folderPath: "X:/", libraryMode: "normal", posterUrl: null, posterSource: "none",
        year: 2020, resolution: "1080p", subtitles: [], actresses: [], keywords: [],
        updatedAt: "2026-11-30T00:00:00.000Z",
      }));
      globalThis.posterFixtureUrl = "data:image/svg+xml," + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="#e5d4b0"/></svg>'
      );
      globalThis.posterRefreshCalls = [];
      const filtered = (query = "") => globalThis.posterRecords.filter(record =>
        record.title.toLowerCase().includes(query.toLowerCase())
      );
      const handlers = {
        "movies:list": (_event, { query = "", limit = 200, offset = 0 } = {}) => filtered(query).slice(offset, offset + limit),
        "movies:listAll": () => globalThis.posterRecords,
        "movies:count": (_event, { query = "" } = {}) => filtered(query).length,
        "movies:modeCounts": (_event, { query = "" } = {}) => ({ total: filtered(query).length, normal: filtered(query).length, gentle: 0 }),
        "movies:ensurePosters": () => ({ requested: 0, updated: 0, skipped: 0, errors: [] }),
        "movies:sweepMissing": () => [],
        "movies:refreshPosters": (_event, ids) => {
          globalThis.posterRefreshCalls.push(ids);
          const selected = new Set(ids);
          let updated = 0;
          globalThis.posterRecords = globalThis.posterRecords.map(record => {
            if (!selected.has(record.id)) return record;
            updated++;
            return { ...record, posterUrl: globalThis.posterFixtureUrl, posterSource: "local" };
          });
          return { requested: ids.length, updated, skipped: ids.length - updated, errors: [] };
        },
      };
      for (const [name, handler] of Object.entries(handlers)) {
        ipcMain.removeHandler(name);
        ipcMain.handle(name, handler);
      }
    });
    await page.reload();
    await page.getByRole("button", { name: "Library", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".movie-grid > article").length === 2);
    // The filter dock is a dropdown when no scan panel is present — open it.
    await page.locator(".browse-filter-trigger").click();
    await page.locator(".browse-dock-check").waitFor();
    // "Group duplicate copies" checkbox is checked by default (grouped = 2).
    // Uncheck to reveal all copies (3).
    await page.locator(".browse-dock-check input[type=checkbox]").uncheck();
    assert.equal(await page.locator(".movie-grid > article").count(), 3);
    await page.locator(".browse-dock-check input[type=checkbox]").check();
    assert.equal(await page.locator(".movie-grid > article").count(), 2);

    await app.evaluate(() => {
      globalThis.posterRecords = Array.from({ length: 205 }, (_, index) => ({
        id: "poster-" + index, title: "Poster fixture " + index, displayName: null, videoId: null,
        sourcePath: "X:/poster-" + index + ".mp4", folderPath: "X:/", libraryMode: "normal",
        posterUrl: index === 0 || index === 204 ? null : globalThis.posterFixtureUrl,
        posterSource: index === 0 || index === 204 ? "none" : "local",
        year: 2026, resolution: "1080p", subtitles: [], actresses: [], keywords: [],
        updatedAt: "2026-11-30T00:00:00.000Z",
      }));
    });
    await page.reload();
    await page.getByRole("button", { name: "Library", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".movie-grid > article").length === 200);
    assert.equal(await page.locator('[data-movie-id="poster-204"]').count(), 0);
    await page.getByRole("button", { name: "Select missing posters", exact: true }).click();
    await page.getByText("2 titles without posters selected across the library.", { exact: true }).waitFor();
    assert.equal(await page.locator('.movie-grid > article.selected').count(), 1);
    await page.getByRole("button", { name: "Regenerate selected posters", exact: true }).click();
    await page.getByText("Poster regeneration finished. 2 posters refreshed, 0 skipped.", { exact: true }).waitFor();
    assert.deepEqual(await app.evaluate(() => globalThis.posterRefreshCalls), [["poster-0", "poster-204"]]);
    await page.locator('[data-movie-id="poster-0"] img.poster-image').waitFor();
    assert.equal(await app.evaluate(() => globalThis.posterRecords.find(record => record.id === "poster-204").posterUrl !== null), true);

    await page.getByRole("button", { name: "Select missing posters", exact: true }).click();
    await page.getByText("Every title already has a poster.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Regenerate selected posters", exact: true }).isDisabled(), true);
    assert.equal(await page.locator('.movie-grid > article.selected').count(), 0);
    assert.deepEqual(rendererErrors, []);
    console.log(JSON.stringify({
      duplicateGrouping: true, loadedTitles: 200, fixtureTitles: 205,
      missingSelectionIncludesUnloaded: true, exactRegenerationIds: true,
      refreshedTileVisible: true, selectionClearedWhenComplete: true, rendererErrors: 0,
    }));
  } finally {
    await app.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
