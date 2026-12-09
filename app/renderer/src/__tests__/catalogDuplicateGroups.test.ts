import path from "node:path";
import { describe, expect, it } from "vitest";
import { findCatalogDuplicateGroups } from "../../../services/duplicateResolution";

type Mode = "normal" | "gentle";
interface FakeMovie {
  id: string;
  title: string;
  sourcePath: string;
  videoId: string;
  libraryMode: Mode;
}

function fakeDatabase(movies: FakeMovie[]) {
  return {
    listMovies: () => movies,
    findMovieIdBySourcePath(sourcePath: string) {
      return movies.find((movie) => movie.sourcePath === sourcePath)?.id ?? null;
    },
    getMovie(id: string) {
      return movies.find((movie) => movie.id === id) ?? null;
    },
    deleteMovie() {},
    getRoots: () => ({ normal: [], gentle: [] }),
    getOrganizationSettings: () => ({ normalLibraryPath: "", gentleLibraryPath: "" })
  };
}

describe("findCatalogDuplicateGroups", () => {
  it("groups catalog rows by video code and keeps the untouched copy", () => {
    const movies: FakeMovie[] = [
      { id: "kept", title: "Kept", sourcePath: path.join("C:", "lib", "ABCD-001.mp4"), videoId: "ABCD-001", libraryMode: "normal" },
      { id: "renamed", title: "Renamed", sourcePath: path.join("C:", "lib", "ABCD-001 - Title.mp4"), videoId: "ABCD-001", libraryMode: "normal" }
    ];
    const groups = findCatalogDuplicateGroups(fakeDatabase(movies), ["renamed"]);
    expect(groups).toHaveLength(1);
    expect(groups[0].keepId).toBe("kept");
    expect(groups[0].deletePaths).toEqual([path.join("C:", "lib", "ABCD-001 - Title.mp4")]);
    expect(groups[0].samePathIds).toEqual([]);
  });

  it("reports extra catalog rows that share the same path without deleting the file", () => {
    const shared = path.join("C:", "lib", "EFGH-002.mp4");
    const movies: FakeMovie[] = [
      { id: "first", title: "First", sourcePath: shared, videoId: "EFGH-002", libraryMode: "normal" },
      { id: "duplicate-row", title: "Duplicate row", sourcePath: shared, videoId: "EFGH-002", libraryMode: "normal" }
    ];
    const groups = findCatalogDuplicateGroups(fakeDatabase(movies), ["duplicate-row"]);
    expect(groups).toHaveLength(1);
    expect(groups[0].deletePaths).toEqual([]);
    expect(groups[0].samePathIds).toEqual(["duplicate-row"]);
  });

  it("ignores unrelated groups when affected ids are supplied", () => {
    const movies: FakeMovie[] = [
      { id: "a", title: "A", sourcePath: path.join("C:", "lib", "ABCD-001.mp4"), videoId: "ABCD-001", libraryMode: "normal" },
      { id: "b", title: "B", sourcePath: path.join("C:", "lib", "ABCD-001 copy.mp4"), videoId: "ABCD-001", libraryMode: "normal" },
      { id: "c", title: "C", sourcePath: path.join("C:", "lib", "WXYZ-999.mp4"), videoId: "WXYZ-999", libraryMode: "normal" },
      { id: "d", title: "D", sourcePath: path.join("C:", "lib", "WXYZ-999 copy.mp4"), videoId: "WXYZ-999", libraryMode: "normal" }
    ];
    expect(findCatalogDuplicateGroups(fakeDatabase(movies), ["b"])).toHaveLength(1);
    expect(findCatalogDuplicateGroups(fakeDatabase(movies))).toHaveLength(2);
  });
});
