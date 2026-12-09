import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TrimMovieDialog } from "../components/TrimMovieDialog";
import type { MovieRecord } from "../../../shared/contracts";

function makeMovie(overrides: Partial<MovieRecord> = {}): MovieRecord {
  return {
    id: "m1",
    title: "Trim Test",
    displayName: null,
    titleEn: null,
    titleZh: null,
    year: 2024,
    videoId: "TEST-001",
    sourcePath: "C:/library/TEST-001.mp4",
    folderPath: "C:/library",
    libraryMode: "normal",
    resolution: "1080p",
    posterUrl: null,
    posterSource: "local",
    actresses: [],
    keywords: [],
    subtitles: [],
    updatedAt: new Date().toISOString(),
    ...overrides
  };
}

describe("TrimMovieDialog", () => {
  it("warns before cutting the start when the movie has subtitles", () => {
    const movie = makeMovie({ subtitles: [{} as MovieRecord["subtitles"][number]] });
    render(<TrimMovieDialog movie={movie} onClose={() => {}} onTrim={vi.fn()} />);

    expect(screen.queryByText(/Subtitles are not retimed/)).toBeNull();
    const startInput = screen.getByLabelText(/Trim start/);
    fireEvent.change(startInput, { target: { value: "12" } });
    expect(screen.getByText(/Subtitles are not retimed/)).toBeInTheDocument();
  });

  it("does not warn when there are no subtitles", () => {
    render(<TrimMovieDialog movie={makeMovie()} onClose={() => {}} onTrim={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Trim start/), { target: { value: "12" } });
    expect(screen.queryByText(/Subtitles are not retimed/)).toBeNull();
  });

  it("passes the parsed options and shows the saved-space result", async () => {
    const onTrim = vi.fn().mockResolvedValue({
      ok: true,
      oldBytes: 1024 * 1024,
      newBytes: 512 * 1024,
      durationSeconds: 40
    });
    render(<TrimMovieDialog movie={makeMovie()} onClose={() => {}} onTrim={onTrim} />);

    fireEvent.change(screen.getByLabelText(/Trim start/), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/Trim end/), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText(/Output quality/), { target: { value: "28" } });
    fireEvent.click(screen.getByRole("button", { name: "Trim and replace" }));

    await waitFor(() => expect(onTrim).toHaveBeenCalledWith({ startSeconds: 10, endSeconds: 50, crf: 28 }));
    expect(await screen.findByText(/Trimmed: 1\.0 MB → 0\.5 MB \(saved 0\.5 MB\)/)).toBeInTheDocument();
  });
});
