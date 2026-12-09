// @vitest-environment node
// The main window uses titleBarStyle:"hidden" with a titleBarOverlay. The OS
// draws the caption buttons, but the top ~40px of the window is still renderer
// surface: without an explicit drag region the user cannot grab the window by
// its top edge (and therefore cannot move it to another monitor).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../..");
const appSource = fs.readFileSync(path.join(repoRoot, "app", "renderer", "src", "App.tsx"), "utf8");
const cssSource = fs.readFileSync(path.join(repoRoot, "app", "renderer", "src", "styles.css"), "utf8");

describe("hidden title bar drag region", () => {
  it("places a drag strip in the content area above the sticky topbar", () => {
    expect(appSource, "a real element is needed — pseudo-elements are not hit-tested as app regions")
      .toContain('<div className="window-drag-strip"');
    const rule = /\.window-drag-strip\s*\{([\s\S]*?)\}/.exec(cssSource);
    expect(rule, "the strip has a CSS rule").not.toBeNull();
    const body = rule![1];
    expect(body).toMatch(/-webkit-app-region:\s*drag/);
    expect(body).toMatch(/position:\s*absolute/);
    expect(body).toMatch(/height:\s*2\.75rem/); // matches .content's top padding
  });
});
