import { _electron as electron, expect, test } from "@playwright/test";
import fs from "node:fs/promises";
import { closeApp, createProfile, toggleGentle } from "./helpers/profile";

test("Electron app smoke flow covers library, video format filter, gentle toggle, player, and theme persistence", async () => {
  const profile = await createProfile();
  const launchEnv = {
    ...process.env,
    MLA_USER_DATA_DIR: profile.userDataDir
  };

  const app = await electron.launch({
    args: [process.cwd()],
    env: launchEnv
  });

  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("MLA+");
    const libraryButton = page.getByRole("button", { name: "Library", exact: true });
    await expect(libraryButton).toBeEnabled();

    await libraryButton.click();
    const alphaTile = page.locator(".movie-tile").filter({ hasText: "Alpha Feature" });
    const betaTile = page.locator(".movie-tile").filter({ hasText: "Beta Feature" });
    const zetaTile = page.locator(".movie-tile").filter({ hasText: "Zeta Feature" });
    await expect(alphaTile.first()).toBeVisible();
    await expect(betaTile.first()).toBeVisible();
    await expect(zetaTile.first()).toBeVisible();
    await expect(page.locator(".movie-tile").filter({ hasText: "Gentle Feature" })).toHaveCount(0);

    // Video format filter: MP4 hides the .mkv movie, Non-MP4 shows only it,
    // and All formats brings the whole normal library back.
    const formatGroup = page.getByRole("group", { name: "Video format" });
    const formatButton = (name: "All formats" | "MP4" | "Non-MP4") =>
      formatGroup.getByRole("button", { name, exact: true });
    await formatButton("MP4").click();
    await expect(formatButton("MP4")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Video format: MP4", { exact: true })).toBeVisible();
    await expect(alphaTile.first()).toBeVisible();
    await expect(zetaTile.first()).toBeVisible();
    await expect(betaTile).toHaveCount(0);
    await formatButton("Non-MP4").click();
    await expect(betaTile.first()).toBeVisible();
    await expect(alphaTile).toHaveCount(0);
    await expect(zetaTile).toHaveCount(0);
    await formatButton("All formats").click();
    await expect(alphaTile.first()).toBeVisible();
    await expect(betaTile.first()).toBeVisible();
    await expect(zetaTile.first()).toBeVisible();

    // Gentle starts locked; the Ctrl+Alt+D shortcut toggles it for this session.
    await expect(page.getByLabel("Gentle off")).toBeVisible();
    await toggleGentle(page);
    await expect(page.getByLabel("Gentle on")).toBeVisible();
    // Unlocking alone is not enough: the library shows one mode at a time
    // (Normal/Gentle switch), so the Gentle view must be selected explicitly.
    // The switch also appears in the dock as a compact copy ("Switch library"
    // group) sharing one state; scope to the header switch's own group.
    const headerSwitch = page.getByRole("group", { name: "Library switch" });
    await headerSwitch.getByRole("button", { name: "Gentle library" }).click();
    await expect(page.locator(".movie-tile").filter({ hasText: "Gentle Feature" }).first()).toBeVisible();
    await headerSwitch.getByRole("button", { name: "Normal library" }).click();
    await expect(page.locator(".movie-tile").filter({ hasText: "Zeta Feature" }).first()).toBeVisible();

    await page.locator(".movie-tile").filter({ hasText: "Zeta Feature" }).first().click({ button: "right" });
    await page.getByRole("button", { name: "Open in built-in player" }).click();
    // Opening from the context menu launches the detached player window; the
    // movie title is asserted on that window's now-playing header.
    const playerWindow = await app.waitForEvent("window");
    await expect(playerWindow.locator(".player-pick-title")).toHaveText("Zeta Feature");
    // The frameless player hides its chrome (opacity 0, pointer-events: none)
    // until the mouse is over it, and Playwright hit-tests before moving the
    // mouse — so hover first to reveal the topbar, then click.
    await playerWindow.locator(".player-page").hover();
    await playerWindow.getByRole("button", { name: "Subtitles", exact: true }).click();
    await expect(playerWindow.locator("#player-sub-search-query")).toHaveValue("ZZZ-001");

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const themeToggle = page.getByLabel("Use light theme");
    await themeToggle.check();
    await page.getByRole("button", { name: "Save theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    // Leave the MP4 filter active so the relaunch can prove it is restored.
    await libraryButton.click();
    await expect(alphaTile.first()).toBeVisible();
    await formatButton("MP4").click();
    await expect(formatButton("MP4")).toHaveAttribute("aria-pressed", "true");
    await expect(betaTile).toHaveCount(0);
  } finally {
    await closeApp(app);
  }

  const relaunched = await electron.launch({
    args: [process.cwd()],
    env: launchEnv
  });

  try {
    const page = await relaunched.firstWindow();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: "Library", exact: true }).click();
    // The saved MP4 format filter is restored from localStorage.
    const relaunchedFormatGroup = page.getByRole("group", { name: "Video format" });
    await expect(relaunchedFormatGroup.getByRole("button", { name: "MP4", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Video format: MP4", { exact: true })).toBeVisible();
    await expect(page.locator(".movie-tile").filter({ hasText: "Alpha Feature" }).first()).toBeVisible();
    await expect(page.locator(".movie-tile").filter({ hasText: "Beta Feature" })).toHaveCount(0);
    // Gentle unlock is per-session: a relaunch starts locked again.
    await expect(page.locator(".movie-tile").filter({ hasText: "Gentle Feature" })).toHaveCount(0);
    await expect(page.getByLabel("Gentle off")).toBeVisible();
  } finally {
    await closeApp(relaunched);
    profile.database.close();
    await fs.rm(profile.userDataDir, { recursive: true, force: true });
  }
});
