/** A rectangle in viewport coordinates (px). */
export interface PlacementRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface FullWidthSettings {
  /** Gap between the card and each side of the boundary. */
  inset: number;
  /** Gap between the card and the target. */
  gap: number;
  /** Closest the card may come to the boundary's top. */
  topPadding: number;
  /** Width of the arrow, so the whole arrow stays clear of the card's corners. Default 0. */
  arrowWidth?: number;
}

export interface FullWidthPlacement {
  /** Card position and width, in viewport coordinates. */
  x: number;
  y: number;
  width: number;
  /** "below" / "above" the target; "pinned" at the boundary's top for a target too tall to
   *  fit alongside the card; "center" for a step with no target. */
  side: "below" | "above" | "pinned" | "center";
  /** Center of the arrow, from the card's left edge, or null when there is no arrow. */
  arrowX: number | null;
}

export const FULL_WIDTH_DEFAULTS = { inset: 12, gap: 14, topPadding: 10 };

/** Space the card keeps from the boundary's bottom edge (prototype value). */
const BOTTOM_PADDING = 12;

/** Closest the arrow may come to the card's left or right edge. */
const ARROW_CORNER_CLEARANCE = 12;

/** The whole full-width placement rule (DataGOAT prototype `position()`), with no DOM, so
 *  it can be tested without layout. The card's height must be measured at `width`. */
export function computeFullWidthPlacement(
  target: PlacementRect | null,
  card: { height: number },
  boundary: PlacementRect,
  settings: FullWidthSettings,
): FullWidthPlacement {
  const { inset, gap, topPadding } = settings;
  const width = Math.max(0, boundary.width - 2 * inset);
  const x = boundary.left + inset;
  const boundaryBottom = boundary.top + boundary.height;
  const highest = boundary.top + topPadding;
  // The card stays inside the boundary, so its buttons stay usable: a target scrolled out
  // of the boundary doesn't take it along, and a centered card taller than the boundary
  // isn't pushed above it. A card taller than the boundary keeps its top in view.
  const keepInside = (y: number) =>
    Math.max(
      highest,
      Math.min(y, boundaryBottom - BOTTOM_PADDING - card.height),
    );

  if (!target) {
    const y = keepInside(boundary.top + boundary.height / 2 - card.height / 2);
    return { x, y, width, side: "center", arrowX: null };
  }

  const targetBottom = target.top + target.height;
  const tooTall =
    target.height >
    boundary.height - (topPadding + card.height + gap) - BOTTOM_PADDING;
  let side: FullWidthPlacement["side"];
  let y: number;
  if (tooTall) {
    side = "pinned";
    y = highest;
  } else if (
    targetBottom + gap + card.height <=
    boundaryBottom - BOTTOM_PADDING
  ) {
    side = "below";
    y = targetBottom + gap;
  } else {
    side = "above";
    y = Math.max(highest, target.top - gap - card.height);
  }

  const half = (settings.arrowWidth ?? 0) / 2;
  const minX = ARROW_CORNER_CLEARANCE + half;
  const maxX = width - ARROW_CORNER_CLEARANCE - half;
  const center = target.left + target.width / 2 - x;
  // A card too narrow for both clearances keeps the arrow at its middle.
  const arrowX =
    maxX < minX ? width / 2 : Math.min(Math.max(center, minX), maxX);

  // Only a target fully outside the boundary is affected.
  return { x, y: keepInside(y), width, side, arrowX };
}
