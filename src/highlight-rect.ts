import type { PlacementRect } from "./full-width-placement";
import type { AnchoredPopover, EngineOptions } from "./types";

/** Fallback outset (px) when the --coachmarks-ring-width CSS var is unavailable. */
const DEFAULT_RING_WIDTH = 2;

/** Read the themed ring stroke width (px) from the :root `--coachmarks-ring-width` var.
 *  The ring is offset by exactly this width so its `border-box` stroke sits flush just
 *  outside the target (inner edge on the target edge) regardless of theme (hazbot = 3px). */
export function ringWidth(): number {
  if (typeof getComputedStyle === "undefined") return DEFAULT_RING_WIDTH;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(
    "--coachmarks-ring-width",
  );
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : DEFAULT_RING_WIDTH;
}

/** The ring target of an anchored popover: `ringElement`, or else `element`. */
export function ringTargetOf(spec: AnchoredPopover): HTMLElement {
  return spec.ringElement ?? spec.element;
}

/** The rectangle the library highlights for an anchored popover, in viewport
 *  coordinates: the ring target, outset by the ring width when the outline ring is drawn,
 *  then adjusted by the step's `ringRect`. Full-width placement keeps the card clear of it. */
export function highlightRect(
  spec: AnchoredPopover,
  opts: EngineOptions,
): PlacementRect {
  const r = ringTargetOf(spec).getBoundingClientRect();
  const outset = (opts.showOutlineRing ?? true) ? ringWidth() : 0;
  const base = new DOMRect(
    r.left - outset,
    r.top - outset,
    r.width + outset * 2,
    r.height + outset * 2,
  );
  if (!spec.ringRect) return base;
  const { top, left, width, height } = spec.ringRect(base);
  return { top, left, width, height };
}
