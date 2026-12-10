import type { PlacementRect } from "./full-width-placement";
import type { AnchoredPopover, EngineOptions } from "./types";

/** Fallback outset (px) when the --coachmarks-ring-width CSS var is unavailable. */
const DEFAULT_RING_WIDTH = 2;

/** Spotlight shape when `spotlight: true`. */
export const SPOTLIGHT_DEFAULTS = { padding: 6, radius: 10 };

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

/** Read a single computed corner radius (e.g. "8px" or "8px 4px") as a number, taking the
 *  first (horizontal) component; non-numeric / unset → 0. Elliptical corners degrade to a
 *  circular approximation, which is fine for the controls coach marks ring. */
function cornerRadius(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

/** The ring target of an anchored popover: `ringElement`, or else `element`. */
export function ringTargetOf(spec: AnchoredPopover): HTMLElement {
  return spec.ringElement ?? spec.element;
}

/** The spotlight's shape, or null when `spotlight` is off. */
export function spotlightOf(
  opts: EngineOptions,
): { padding: number; radius: number } | null {
  const s = opts.spotlight;
  if (!s) return null;
  if (s === true) return { ...SPOTLIGHT_DEFAULTS };
  return {
    padding: s.padding ?? SPOTLIGHT_DEFAULTS.padding,
    radius: s.radius ?? SPOTLIGHT_DEFAULTS.radius,
  };
}

export interface Highlight extends PlacementRect {
  /** Per-corner border-radius (TL, TR, BR, BL) in px. */
  radii: [number, number, number, number];
}

/** The corner radii the browser really draws. When two corners on one side add up to
 *  more than that side's length, CSS scales all four radii down by the same factor, the
 *  smallest of the side lengths divided by their two corners' sum. Radii that fit are
 *  returned unchanged. */
export function usedRadii(
  width: number,
  height: number,
  radii: Highlight["radii"],
): Highlight["radii"] {
  const [tl, tr, br, bl] = radii;
  let f = 1;
  for (const [length, sum] of [
    [width, tl + tr],
    [width, bl + br],
    [height, tl + bl],
    [height, tr + br],
  ]) {
    if (sum > length) f = Math.min(f, Math.max(0, length) / sum);
  }
  return f === 1 ? radii : [tl * f, tr * f, br * f, bl * f];
}

/** What the library draws around an anchored popover's ring target, in viewport
 *  coordinates:
 *  - the spotlight (primary popover with `spotlight` on): the target plus `padding` on each
 *    side, with the spotlight's `radius`;
 *  - otherwise the plain ring: the target outset by the ring width when the ring is drawn,
 *    following the target's own corner radii (each plus the outset).
 *  The step's `ringRect`, when set, receives that rect and returns the rect (and optional
 *  radius) to draw. */
export function measureHighlight(
  spec: AnchoredPopover,
  opts: EngineOptions,
  isPrimary: boolean,
): Highlight {
  const target = ringTargetOf(spec);
  const r = target.getBoundingClientRect();
  const spot = isPrimary ? spotlightOf(opts) : null;
  let outset: number;
  let radii: Highlight["radii"];
  if (spot) {
    outset = spot.padding;
    radii = [spot.radius, spot.radius, spot.radius, spot.radius];
  } else {
    outset = (opts.showOutlineRing ?? true) ? ringWidth() : 0;
    // Each corner follows the target's own radius, so the ring hugs pill- and tab-shaped
    // controls. Adding the outset keeps the stroke parallel to the target's corner.
    const cs = getComputedStyle(target);
    radii = [
      cornerRadius(cs.borderTopLeftRadius) + outset,
      cornerRadius(cs.borderTopRightRadius) + outset,
      cornerRadius(cs.borderBottomRightRadius) + outset,
      cornerRadius(cs.borderBottomLeftRadius) + outset,
    ];
  }
  const base = new DOMRect(
    r.left - outset,
    r.top - outset,
    r.width + outset * 2,
    r.height + outset * 2,
  );
  if (!spec.ringRect) {
    return {
      top: base.top,
      left: base.left,
      width: base.width,
      height: base.height,
      radii,
    };
  }
  const adjusted = spec.ringRect(base);
  const radius = adjusted.radius;
  return {
    top: adjusted.top,
    left: adjusted.left,
    width: adjusted.width,
    height: adjusted.height,
    radii: radius == null ? radii : [radius, radius, radius, radius],
  };
}

/** The rectangle full-width placement keeps the card clear of: the primary popover's
 *  highlight (see `measureHighlight`). */
export function highlightRect(
  spec: AnchoredPopover,
  opts: EngineOptions,
): PlacementRect {
  const { top, left, width, height } = measureHighlight(spec, opts, true);
  return { top, left, width, height };
}
