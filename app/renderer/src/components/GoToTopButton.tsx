import React, { useEffect, useRef, useState } from "react";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

const SHOW_AFTER = 400;

/**
 * Floating back-to-top control for the app's one scroll container.
 * It appears only after the operator has moved well into the grid, so the
 * top of a freshly opened library is not covered by a stray button.
 */
export function GoToTopButton() {
  const { uiLanguage } = useUiPreferences();
  const rootRef = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>("main.content");
    rootRef.current = root;
    if (!root) return;
    const update = () => setVisible(root.scrollTop > SHOW_AFTER);
    update();
    root.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      root.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  if (!visible) return null;
  const label = t("dock.goToTop", uiLanguage);
  const goTop = () => {
    const root = rootRef.current;
    if (!root) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    root.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <button
      aria-label={label}
      className="go-to-top"
      onClick={goTop}
      title={label}
      type="button"
    >
      <span aria-hidden="true">↑</span>
    </button>
  );
}
