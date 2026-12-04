import React from "react";
import { render, waitFor } from "@testing-library/react";
import { App } from "../App";

it("renders the installed startup screen", async () => {
  const asyncNoop = async () => undefined;
  window.desktopApi = new Proxy({
    getAppState: async () => ({ themeMode: "dark", gentleUnlocked: false, roots: { normal: [], gentle: [] }, version: "2.4.1", organizationSettings: {}, metadataSettings: {} }),
    listMovies: async () => [],
    countMoviesByMode: async () => ({ total: 0, normal: 0, gentle: 0 }),
    getGentleShortcut: async () => "Ctrl+Alt+D",
    librarySummary: async () => ({ cataloged: 0, available: 0, missing: 0, normal: 0, gentle: null, scope: "normal" }),
    onGentleUnlockResult: () => () => {},
    onScanProgress: () => () => {}
  }, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      if (String(prop).startsWith("on")) return () => () => {};
      return asyncNoop;
    }
  }) as never;
  render(<App />);
  await waitFor(() => expect(document.body.textContent).toContain("Library"));
});
