import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

/** How much of the next tab stays in view beside the selected one, so it is seen that the row goes on. */
const PEEK = 28;

/** Scrolls the row (and nothing else) until its selected tab is whole in view. */
function showSelected(row: HTMLElement): void {
  const tab = row.querySelector('[aria-selected="true"]');
  if (!tab) return;
  const at = tab.getBoundingClientRect();
  const view = row.getBoundingClientRect();
  if (at.left - PEEK < view.left) row.scrollLeft += at.left - PEEK - view.left;
  else if (at.right + PEEK > view.right) row.scrollLeft += at.right + PEEK - view.right;
}

/**
 * The row of level tabs, on the Map, the Build page and the 3D tab. A map with more levels than the window has room for
 * scrolls it: the selected level comes into view however it was picked (its tab, the keys, Show on a problem), and the
 * mouse wheel moves the row.
 */
export function LevelRow({ label, on, children }: { label: string; on: string | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) showSelected(ref.current);
  }, [on]);
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const wheel = (e: WheelEvent): void => {
      // (a touchpad's sideways swipe scrolls the row by itself)
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      row.scrollLeft += e.deltaY;
    };
    row.addEventListener("wheel", wheel, { passive: true });
    const ro =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            showSelected(row);
          });
    ro?.observe(row);
    return () => {
      row.removeEventListener("wheel", wheel);
      ro?.disconnect();
    };
  }, []);
  return (
    <div ref={ref} role="tablist" aria-label={label} className="stagebar__group stagebar__levels">
      {children}
    </div>
  );
}
