import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { PageSlot } from "../components/PageSlot";

describe("PageSlot", () => {
  it("does not render a panel that was never visited", () => {
    render(<PageSlot active={false} name="home"><p>Home body</p></PageSlot>);
    expect(screen.queryByText("Home body")).toBeNull();
  });

  it("keeps a visited panel mounted but hidden while inactive", () => {
    const { rerender } = render(
      <PageSlot active name="library"><p>Library body</p></PageSlot>,
    );
    const slot = screen.getByText("Library body").closest(".page-slot") as HTMLElement;
    expect(slot.style.display).toBe("contents");
    expect(slot.getAttribute("aria-hidden")).toBe("false");

    rerender(<PageSlot active={false} name="library"><p>Library body</p></PageSlot>);
    // Still in the DOM: internal state and scroll survive, only rendering is skipped.
    expect(screen.getByText("Library body")).toBeTruthy();
    const hidden = screen.getByText("Library body").closest(".page-slot") as HTMLElement;
    expect(hidden.style.display).toBe("none");
    expect(hidden.getAttribute("aria-hidden")).toBe("true");
  });
});
