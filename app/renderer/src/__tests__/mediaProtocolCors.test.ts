// @vitest-environment node
// The `mla-media:` protocol feeds the player's <video>, and the player routes
// that element through Web Audio (usePlayer.ts) so volume can exceed 100%.
// Those two facts are coupled, and the coupling is what broke sound:
//
//   A custom `standard` scheme is CROSS-ORIGIN to the renderer. Handing a
//   cross-origin element to createMediaElementSource() builds a graph that
//   outputs SILENCE — video plays, no audio, no error. Web Audio requires the
//   response to carry an explicit CORS header before the element is considered
//   untainted.
//
// The old handler was registerFileProtocol, which cannot send headers at all,
// so the player was mute by construction. This lint pins the contract that keeps
// it audible, in both directions:
//   1. main.ts serves media through protocol.handle (the only API able to set
//      the headers) and sets Access-Control-Allow-Origin;
//   2. it still honours Range (seeking) and answers OPTIONS;
//   3. it knows the MIME of the formats the player can open — a wrong or
//      missing Content-Type makes the element reject the source;
//   4. usePlayer.ts releases its Web Audio claims on failure instead of
//      leaving the element detached.
// Reads files only: no Electron, no DOM.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../..");
const mainSource = fs.readFileSync(path.join(repoRoot, "app", "main", "main.ts"), "utf8");
const usePlayerSource = fs.readFileSync(
  path.join(repoRoot, "app", "renderer", "src", "hooks", "usePlayer.ts"),
  "utf8"
);
const playerPageSource = fs.readFileSync(
  path.join(repoRoot, "app", "renderer", "src", "components", "PlayerPage.tsx"),
  "utf8"
);

// Comments are stripped so a doc comment explaining the hazard cannot satisfy
// the very assertions that guard against it.
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const mainCode = stripComments(mainSource);

// The protocol handler's own body, sliced so assertions cannot be satisfied by
// an unrelated part of main.ts.
function protocolHandlerBody(): string {
  const start = mainCode.indexOf('protocol.handle("mla-media"');
  expect(start, "main.ts registers the mla-media handler via protocol.handle").toBeGreaterThan(-1);
  // Slice to the next top-level statement after the handler closes.
  const rest = mainCode.slice(start);
  const end = rest.indexOf("registerHandlers();");
  expect(end, "the handler is followed by registerHandlers()").toBeGreaterThan(-1);
  return rest.slice(0, end);
}

describe("the mla-media protocol keeps player audio alive (Web Audio needs CORS)", () => {
  it("serves media through protocol.handle, not registerFileProtocol", () => {
    // protocol.handle is the only API that can attach response headers;
    // registerFileProtocol's callback accepts a path alone, which is exactly
    // why the player used to be silent.
    expect(mainCode).toContain('protocol.handle("mla-media"');
    expect(
      mainCode,
      "registerFileProtocol cannot send CORS headers — media must go through protocol.handle"
    ).not.toContain('registerFileProtocol("mla-media"');
  });

  it("sends Access-Control-Allow-Origin, which un-taints the element for Web Audio", () => {
    const body = protocolHandlerBody();
    expect(body).toMatch(/["']Access-Control-Allow-Origin["']\s*:/);
    // A wildcard is the honest value here: the renderer origin differs between
    // dev (http://127.0.0.1:5173) and production (app://), and the handler
    // already restricts what it will read to the requested path.
    expect(body).toMatch(/["']Access-Control-Allow-Origin["']\s*:\s*["']\*["']/);
  });

  it("honours Range requests and OPTIONS preflight", () => {
    const body = protocolHandlerBody();
    // Seeking and progressive buffering both ride on byte ranges.
    expect(body, "reads the Range header").toMatch(/headers\.get\(\s*["']range["']\s*\)/i);
    expect(body, "answers 206 Partial Content").toContain("206");
    expect(body, "returns a 416 for an unsatisfiable range").toContain("416");
    expect(body, "echoes the byte range back").toMatch(/Content-Range/i);
    expect(body, "answers the CORS preflight").toMatch(/OPTIONS/);
  });

  it("validates the range BEFORE creating the read stream (else 416 becomes a failed fetch)", () => {
    // Found by running the handler inside real Electron: createReadStream
    // throws synchronously when start > end, and a throw after the stream has
    // been handed to Response surfaces to the renderer as a NETWORK ERROR
    // instead of a 416 — the <video> then treats the source as broken rather
    // than retrying. So the satisfiability check must precede the stream.
    const body = protocolHandlerBody();
    const guardAt = body.search(/satisfiable/);
    const streamAt = body.search(/createReadStream\(\s*filePath\s*,\s*\{\s*start/);
    expect(guardAt, "a satisfiability guard exists").toBeGreaterThan(-1);
    expect(streamAt, "the ranged stream is created").toBeGreaterThan(-1);
    expect(guardAt, "the guard runs before the ranged stream is created").toBeLessThan(streamAt);
    // The guard must cover the two ways a range can be unsatisfiable.
    const guard = body.slice(guardAt, streamAt);
    expect(guard, "rejects a start at or past EOF").toMatch(/start\s*<\s*stat\.size/);
    expect(guard, "rejects an inverted range").toMatch(/start\s*<=\s*end/);
  });

  it("declares the content type of every format the player opens", () => {
    const body = protocolHandlerBody();
    expect(body, "sets Content-Type on the response").toMatch(/Content-Type/i);
    // The MIME table must exist and cover the containers the app imports.
    const tableMatch = /MEDIA_MIME_BY_EXT[^=]*=\s*\{([\s\S]*?)\};/.exec(mainCode);
    expect(tableMatch, "MEDIA_MIME_BY_EXT table exists").not.toBeNull();
    const table = tableMatch![1];
    for (const ext of [".mp4", ".mkv", ".webm", ".avi", ".mov", ".m4v", ".srt", ".vtt"]) {
      expect(table, `MEDIA_MIME_BY_EXT covers ${ext}`).toContain(`"${ext}"`);
    }
  });

  it("the player's <video> asks for CORS mode before Web Audio claims it", () => {
    // ACAO on the response is necessary but NOT sufficient. A media element
    // only performs a CORS request when crossOrigin is set; otherwise the
    // element is tainted and createMediaElementSource() silently outputs zero
    // samples. Measured in Electron: with crossOrigin the analyser sees audio
    // (peak 16/128), without it the same file reads peak 0 while playing fine.
    expect(playerPageSource).toMatch(/<video[\s\S]*?crossOrigin="anonymous"[\s\S]*?>/);
  });

  it("usePlayer releases the Web Audio graph instead of leaving the element mute", () => {
    // The failure path must undo a half-built graph. A previous version left
    // mediaSourceRef set after a throw, so the element stayed detached from its
    // native output while the "fallback" set a volume nobody honoured.
    // Slice by anchors rather than brace matching: the block contains nested
    // objects and template literals that defeat a naive regex.
    const code = stripComments(usePlayerSource);
    // Anchor on code, not on the explanatory comment: comments are stripped
    // above so a comment cannot satisfy an assertion.
    const effectStart = code.indexOf("new AudioCtor()");
    expect(effectStart, "the audio-graph effect is findable").toBeGreaterThan(-1);
    const effectEnd = code.indexOf("[playerVolume, playerMuted, playerFileUrl]", effectStart);
    expect(effectEnd, "the effect's dependency array closes it").toBeGreaterThan(effectStart);
    const effect = code.slice(effectStart - 900, effectEnd);

    // The catch must be inside this effect, and it must undo every claim.
    expect(effect, "the effect has a catch block").toMatch(/\}\s*catch\s*\{/);
    const catchAt = effect.search(/\}\s*catch\s*\{/);
    const failurePath = effect.slice(catchAt);
    expect(failurePath, "disconnects the source node").toContain("mediaSourceRef.current?.disconnect()");
    expect(failurePath, "disconnects the gain node").toContain("gainNodeRef.current?.disconnect()");
    expect(failurePath, "clears mediaSourceRef so the element is not left claimed").toContain(
      "mediaSourceRef.current = null"
    );
    expect(failurePath, "clears gainNodeRef").toContain("gainNodeRef.current = null");
    expect(failurePath, "closes the context it created").toContain("audioContextRef.current?.close()");
    // And it must actually fall back to native element volume, through the
    // helper that does it (the helper is the only place that writes
    // video.volume, so asserting the call is the honest check).
    expect(failurePath, "falls back to native volume").toContain("applyNativeVolume()");
    const helperAt = effect.indexOf("const applyNativeVolume");
    expect(helperAt, "the native-volume helper is defined in this effect").toBeGreaterThan(-1);
    const helper = effect.slice(helperAt, helperAt + 400);
    expect(helper, "the helper writes video.volume").toMatch(/video\.volume\s*=/);
    expect(helper, "the helper writes video.muted").toMatch(/video\.muted\s*=/);
  });

  it("never reuses a Web Audio graph whose element has been replaced", () => {
    // The refs outlive a remount (they belong to the hook, not the <video>),
    // so without an ownership record a new element would render the picture
    // while the old, detached one remained the only audio path — silent video
    // again, this time after navigating between movies.
    const code = stripComments(usePlayerSource);
    expect(code, "records which element the graph claims").toContain("claimedVideoRef");
    const effectStart = code.indexOf("new AudioCtor()");
    expect(effectStart, "the audio-graph effect is findable").toBeGreaterThan(-1);
    const effect = code.slice(effectStart - 1400, effectStart + 1600);
    // Adoption must be guarded by comparing the claimed element to the current
    // one, and must tear the old graph down rather than leak it.
    expect(effect, "compares the claimed element against the live one").toMatch(
      /claimedVideoRef\.current\s*!==\s*video/
    );
    expect(effect, "adopts the element only when it builds the graph").toMatch(
      /claimedVideoRef\.current\s*=\s*video/
    );
  });

  it("only inserts the Web Audio graph when it adds headroom above 100%", () => {
    // A gain node at unity buys nothing and costs something: two slightly
    // different resampling gains on the same signal can beat. At or below
    // 100% the element's native volume is both cleaner and keeps the browser's
    // mute semantics, so the graph must be bypassed there.
    const code = stripComments(usePlayerSource);
    const gainAt = code.indexOf("gainNodeRef.current.gain.value");
    expect(gainAt, "the gain is assigned").toBeGreaterThan(-1);
    const assignRegion = code.slice(gainAt - 500, gainAt + 900);
    expect(assignRegion, "branches on whether amplification is needed").toMatch(/playerVolume\s*>\s*1/);
    expect(assignRegion, "keeps native volume below the threshold").toMatch(
      /video\.volume\s*=\s*Math\.max\(0,\s*Math\.min\(1,\s*playerVolume\)\)/
    );
    expect(assignRegion, "keeps native mute below the threshold").toMatch(/video\.muted\s*=\s*playerMuted/);
  });
});
