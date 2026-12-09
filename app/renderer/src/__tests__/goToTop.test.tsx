import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { GoToTopButton } from "../components/GoToTopButton";

function mountContent(): HTMLElement {
  const root = document.createElement("main");
  root.className = "content";
  document.body.append(root);
  return root;
}

describe("GoToTopButton", () => {
  beforeEach(() => {
    document.querySelectorAll("main.content").forEach((node) => node.remove());
  });

  it("stays hidden until the browse content is scrolled down", () => {
    const root = mountContent();
    render(<GoToTopButton />);
    expect(screen.queryByRole("button", { name: "Back to top" })).toBeNull();

    root.scrollTop = 600;
    fireEvent.scroll(root);
    expect(screen.getByRole("button", { name: "Back to top" })).toBeTruthy();
  });

  it("scrolls the app content back to the top", () => {
    const root = mountContent();
    let applied: ScrollToOptions | undefined;
    root.scrollTo = (options) => { applied = options as ScrollToOptions; root.scrollTop = 0; };
    render(<GoToTopButton />);
    root.scrollTop = 800;
    fireEvent.scroll(root);

    fireEvent.click(screen.getByRole("button", { name: "Back to top" }));
    expect(applied?.top).toBe(0);
    expect(root.scrollTop).toBe(0);
  });
});
