import React, { useRef } from "react";

interface PageSlotProps {
  active: boolean;
  /** Tagged on the wrapper for tests and debugging. */
  name?: string;
  children: React.ReactNode;
}

/**
 * Keeps a panel mounted once it has been visited, so switching back is instant:
 * no unmount/refetch/remount of a 200-tile grid and no player teardown.
 *
 * Hidden slots use `display: none` rather than unmounting. CSS still applies,
 * so internal component state and scroll offsets survive, while the browser
 * skips layout and paint for the hidden subtree.
 */
export function PageSlot({ active, name, children }: PageSlotProps) {
  const visitedRef = useRef(false);
  if (active) visitedRef.current = true;
  if (!visitedRef.current) return null;

  return (
    <div
      className="page-slot"
      data-page-slot={name}
      data-active={active ? "true" : "false"}
      // `display: contents` keeps the original grid layout of `.content`.
      style={{ display: active ? "contents" : "none" }}
      aria-hidden={!active}
      // `inert` keeps a hidden panel out of the tab order and the a11y tree.
      {...(active ? {} : { inert: true })}
    >
      {children}
    </div>
  );
}
