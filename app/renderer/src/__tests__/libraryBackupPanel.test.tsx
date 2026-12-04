import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryBackupSection } from "../components/LibraryBackupSection";

const summary = vi.fn(async () => ({ total: 12, gentleUnlocked: true }));
let resolveRun: ((value: unknown) => void) | null = null;
const run = vi.fn(
  () =>
    new Promise((resolve) => {
      resolveRun = resolve;
    })
);
let progressHandler: ((progress: unknown) => void) | null = null;

const finishedResult = {
  ok: true,
  cancelled: false,
  destination: "D:/Backup",
  total: 12,
  copied: 10,
  skipped: 2,
  missing: 0,
  failed: [],
  bytesCopied: 1024 * 1024,
  startedAt: "2026-12-03T00:00:00.000Z",
  finishedAt: "2026-12-03T00:01:00.000Z",
  message: "Backup finished."
};

beforeEach(() => {
  window.desktopApi = {
    backupSummary: summary,
    backupPickDestination: vi.fn(async () => "D:/Backup"),
    backupRun: run,
    backupExportManifest: vi.fn(async () => ({
      ok: true,
      path: "D:/Backup/mla-library-manifest.json",
      movies: 12,
      bytes: 2048,
      error: null
    })),
    backupCancel: vi.fn(async () => ({ cancelled: true })),
    onBackupProgress: (handler: (progress: unknown) => void) => {
      progressHandler = handler;
      return () => {
        progressHandler = null;
      };
    }
  } as unknown as typeof window.desktopApi;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  progressHandler = null;
  resolveRun = null;
});

async function chooseDestination() {
  fireEvent.click(screen.getByRole("button", { name: /choose folder/i }));
  await waitFor(() => expect(screen.getByText(/^Destination: D:\/Backup$/)).toBeTruthy());
}

describe("LibraryBackupSection", () => {
  it("requires a destination before the backup can start", async () => {
    render(<LibraryBackupSection />);
    await waitFor(() => expect(screen.getByText(/whole library \(12 movies\)/i)).toBeTruthy());
    expect((screen.getByRole("button", { name: /back up now/i }) as HTMLButtonElement).disabled).toBe(true);

    await chooseDestination();
    expect((screen.getByRole("button", { name: /back up now/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows progress while running and the final counts afterwards", async () => {
    render(<LibraryBackupSection />);
    await chooseDestination();

    fireEvent.click(screen.getByRole("button", { name: /back up now/i }));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    act(() => {
      progressHandler?.({
        phase: "copying",
        processed: 6,
        total: 12,
        copied: 6,
        skipped: 0,
        missing: 0,
        failed: 0,
        currentTitle: "ABC-123",
        bytesCopied: 512
      });
    });
    expect(screen.getByText(/6 of 12 movies \(50%\)/)).toBeTruthy();
    expect(screen.getByText(/ABC-123/)).toBeTruthy();

    act(() => resolveRun?.(finishedResult));
    await waitFor(() => expect(screen.getByText(/10 copied, 2 already up to date/i)).toBeTruthy());
  });

  it("offers the catalog-only export and reports the saved file", async () => {
    render(<LibraryBackupSection />);
    await chooseDestination();

    fireEvent.click(screen.getByRole("button", { name: /export catalog only/i }));
    await waitFor(() => expect(screen.getByText(/^Catalog saved/)).toBeTruthy());
    // The heavy copy is never triggered by the catalog export.
    expect(run).not.toHaveBeenCalled();
  });
});