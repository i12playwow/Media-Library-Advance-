import React from "react";
import { PageSlot } from "./PageSlot";

/**
 * Backwards-compatible alias for PageSlot used by the library panel. Both
 * wrappers must behave identically: a page that is cached differently from its
 * siblings is the one that quietly loses its scroll position or a11y state.
 */
export function BrowsePageMemory({ active, name = "library", children }: { active: boolean; name?: string; children: React.ReactNode }) {
  return <PageSlot active={active} name={name}>{children}</PageSlot>;
}
