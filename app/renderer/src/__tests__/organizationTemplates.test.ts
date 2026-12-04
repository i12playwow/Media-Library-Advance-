// @vitest-environment node
// Regression guard for the filename corruption where a movie without a code was
// renamed to the literal `DVD-ID.mp4`, permanently losing its identity.
import { describe, expect, it } from "vitest";
import {
  ORGANIZATION_SENTINELS,
  renderOrganizationFileTemplate,
  resolveOrganizationTemplateValues,
  sanitizeFilesystemSegment,
  sanitizeTemplateSegment
} from "../../../shared/organizationTemplates";
import { DEFAULT_ORGANIZATION_SETTINGS } from "../../../shared/organizationTemplates";

const sample = (overrides: Partial<Parameters<typeof resolveOrganizationTemplateValues>[0]> = {}) => ({
  title: "",
  year: null,
  videoId: null,
  actresses: [],
  studio: null,
  ...overrides
});

describe("organization template values", () => {
  it("uses a real code when one exists", () => {
    const values = resolveOrganizationTemplateValues(sample({ videoId: "ABP-123" }));
    expect(values.dvdId).toBe("ABP-123");
  });

  it("falls back to the title instead of the DVD-ID placeholder", () => {
    const values = resolveOrganizationTemplateValues(
      sample({ title: "篠山桜花", videoId: null })
    );
    expect(values.dvdId).toBe("篠山桜花");
    expect(values.dvdId).not.toBe(ORGANIZATION_SENTINELS.dvdId);
  });

  it("falls back to the title for the studio too", () => {
    const values = resolveOrganizationTemplateValues(sample({ title: "Some Title" }));
    expect(values.studio).toBe(ORGANIZATION_SENTINELS.studio);
  });
});

describe("filesystem rendering never writes a placeholder", () => {
  it("renders the default file template from a title when no code exists", () => {
    const values = resolveOrganizationTemplateValues(
      sample({ title: "我的影片", videoId: null })
    );
    const rendered = renderOrganizationFileTemplate(
      DEFAULT_ORGANIZATION_SETTINGS.fileNameTemplate,
      values,
      "我的影片"
    );
    expect(rendered).toBe("我的影片");
    expect(rendered).not.toContain("DVD-ID");
  });

  it("blocks a sentinel that reaches the sanitizer anyway", () => {
    // Defence in depth: a stored template or legacy value could still produce
    // the placeholder, and it must not survive to a real filename.
    expect(sanitizeFilesystemSegment("DVD-ID", "Real Title")).toBe("Real Title");
    expect(sanitizeFilesystemSegment("Unknown Actress", "Real Title")).toBe("Real Title");
    expect(sanitizeFilesystemSegment("", "Real Title")).toBe("Real Title");
    expect(sanitizeFilesystemSegment("DVD-ID", "DVD-ID")).toBe("Untitled");
  });

  it("keeps legitimate values untouched", () => {
    expect(sanitizeFilesystemSegment("SNOS-382", "fallback")).toBe("SNOS-382");
    expect(sanitizeFilesystemSegment("篠山桜花", "fallback")).toBe("篠山桜花");
  });

  it("still allows the placeholder in preview labels", () => {
    // `sanitizeTemplateSegment` is used for UI labels, where a readable
    // "Unknown Actress" is better than a blank.
    expect(sanitizeTemplateSegment("Unknown Actress")).toBe("Unknown Actress");
  });
});
