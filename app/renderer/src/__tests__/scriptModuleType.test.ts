// @vitest-environment node
// Classic <script> tags in index.html run as plain scripts, so any file they
// point at must not use ESM syntax. device-share/desktop.js shipped with
// `import QRCode from "qrcode"` behind a tag with no type="module", which made
// the browser abort the whole file with "Cannot use import statement outside a
// module" — the device-share dialog silently lost its QR code while every
// other script on the page kept working.
//
// This lint walks every <script src> in index.html, reads the target, and fails
// when the file carries ESM syntax without the module type that legalises it.
// It reads files only: no DOM, no bundler, no network.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../..");
const rendererRoot = path.join(repoRoot, "app", "renderer");
const indexHtml = fs.readFileSync(path.join(rendererRoot, "index.html"), "utf8");

type ScriptTag = { src: string; isModule: boolean };

function scriptTags(html: string): ScriptTag[] {
  const tags: ScriptTag[] = [];
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!src) continue;
    tags.push({ src, isModule: /\btype\s*=\s*["']module["']/i.test(tag) });
  }
  return tags;
}

// Comments are stripped first: a doc comment that mentions `import` must not
// be mistaken for real ESM syntax.
function hasEsmSyntax(source: string): boolean {
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  return /^\s*(?:import|export)\s/m.test(stripped);
}

describe("index.html — script tags match their files' module-ness", () => {
  it("finds the scripts it is supposed to police", () => {
    const tags = scriptTags(indexHtml);
    // Guard against the regex silently matching nothing, which would make the
    // assertion below pass on an empty list (docs/testing.md rule 2).
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.some((tag) => tag.src.includes("src/main.tsx"))).toBe(true);
  });

  it("never loads an ESM file through a classic script tag", () => {
    const offenders = scriptTags(indexHtml)
      .filter((tag) => !tag.isModule)
      .map((tag) => ({ tag, file: path.join(rendererRoot, tag.src) }))
      .filter(({ file }) => fs.existsSync(file))
      .filter(({ file }) => hasEsmSyntax(fs.readFileSync(file, "utf8")))
      .map(({ tag }) => `index.html loads ${tag.src} as a classic script, but it uses ESM syntax — add type="module"`);

    expect(offenders).toEqual([]);
  });

  it("detects ESM syntax in the file that regressed", () => {
    // The detector itself must bite, otherwise the check above proves nothing.
    expect(hasEsmSyntax(fs.readFileSync(path.join(rendererRoot, "device-share", "desktop.js"), "utf8"))).toBe(true);
    const classic = fs.readFileSync(path.join(rendererRoot, "browse-memory", "desktop.js"), "utf8");
    expect(hasEsmSyntax(classic)).toBe(false);
  });
});
