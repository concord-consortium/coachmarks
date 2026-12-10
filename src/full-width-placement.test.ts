import { describe, expect, it } from "vitest";
import {
  FULL_WIDTH_DEFAULTS,
  computeFullWidthPlacement,
} from "./full-width-placement";

// A 390 x 800 column starting 100px from the top and 50px from the left.
const boundary = { top: 100, left: 50, width: 390, height: 800 };
const card = { height: 150 };
const settings = { ...FULL_WIDTH_DEFAULTS };

function target(top: number, height = 40, left = 100, width = 80) {
  return { top, left, width, height };
}

describe("computeFullWidthPlacement", () => {
  it("spans the boundary's width minus the inset on each side", () => {
    const r = computeFullWidthPlacement(target(200), card, boundary, settings);
    expect(r.x).toBe(62);
    expect(r.width).toBe(366);
  });

  it("goes below the target, one gap away, when it fits", () => {
    const r = computeFullWidthPlacement(target(200), card, boundary, settings);
    expect(r.side).toBe("below");
    expect(r.y).toBe(200 + 40 + 14);
  });

  it("goes below when the card ends exactly 12px above the boundary's bottom", () => {
    // target bottom 724 + 14 + 150 = 888 = 900 - 12
    const r = computeFullWidthPlacement(target(684), card, boundary, settings);
    expect(r.side).toBe("below");
  });

  it("goes above the target when the card does not fit below", () => {
    const r = computeFullWidthPlacement(target(685), card, boundary, settings);
    expect(r.side).toBe("above");
    expect(r.y).toBe(685 - 14 - 150);
  });

  it("never goes above the boundary's top plus topPadding", () => {
    // A 600px target near the bottom: not too tall to fit (limit 614), no room below,
    // and its top minus the card would be above the boundary.
    const r = computeFullWidthPlacement(
      target(250, 600),
      card,
      boundary,
      settings,
    );
    expect(r.side).toBe("above");
    expect(r.y).toBe(110);
  });

  it("pins the card at the boundary's top for a target too tall to fit alongside it", () => {
    // limit = 800 - (10 + 150 + 14) - 12 = 614
    const r = computeFullWidthPlacement(
      target(120, 615),
      card,
      boundary,
      settings,
    );
    expect(r.side).toBe("pinned");
    expect(r.y).toBe(110);
  });

  it("does not pin a target exactly at the limit", () => {
    const r = computeFullWidthPlacement(
      target(120, 614),
      card,
      boundary,
      settings,
    );
    expect(r.side).not.toBe("pinned");
  });

  it("uses the card's height: a taller card switches below to above", () => {
    const t = target(500);
    expect(
      computeFullWidthPlacement(t, { height: 150 }, boundary, settings).side,
    ).toBe("below");
    expect(
      computeFullWidthPlacement(t, { height: 400 }, boundary, settings).side,
    ).toBe("above");
  });

  it("centers a step with no target in the boundary, with no arrow", () => {
    const r = computeFullWidthPlacement(null, card, boundary, settings);
    expect(r.side).toBe("center");
    expect(r.x).toBe(62);
    expect(r.y).toBe(100 + 400 - 75);
    expect(r.arrowX).toBeNull();
  });

  it("keeps a centered card taller than the boundary with its top in view", () => {
    // Centered, its top would be 100 + 400 - 450 = 50, above the boundary.
    const r = computeFullWidthPlacement(
      null,
      { height: 900 },
      boundary,
      settings,
    );
    expect(r.side).toBe("center");
    expect(r.y).toBe(100 + 10);
  });

  it("points the arrow at the target's center, measured from the card's left edge", () => {
    // target center 100 + 40 = 140; card left 62
    const r = computeFullWidthPlacement(target(200), card, boundary, settings);
    expect(r.arrowX).toBe(78);
  });

  it("keeps the arrow at least 12px from the left corner", () => {
    const r = computeFullWidthPlacement(
      target(200, 40, 50, 10),
      card,
      boundary,
      { ...settings, arrowWidth: 16 },
    );
    expect(r.arrowX).toBe(12 + 8);
  });

  it("keeps the arrow at least 12px from the right corner", () => {
    const r = computeFullWidthPlacement(
      target(200, 40, 430, 10),
      card,
      boundary,
      { ...settings, arrowWidth: 16 },
    );
    expect(r.arrowX).toBe(366 - 12 - 8);
  });

  it("stays inside the boundary when its target is scrolled above it", () => {
    const r = computeFullWidthPlacement(target(-200), card, boundary, settings);
    expect(r.side).toBe("below");
    expect(r.y).toBe(100 + 10);
  });

  it("stays inside the boundary when its target is scrolled below it", () => {
    const r = computeFullWidthPlacement(target(1200), card, boundary, settings);
    expect(r.side).toBe("above");
    expect(r.y).toBe(900 - 12 - 150);
  });

  it("keeps a card taller than the boundary at the boundary's top", () => {
    const r = computeFullWidthPlacement(
      target(-200),
      { height: 900 },
      boundary,
      settings,
    );
    expect(r.y).toBe(100 + 10);
  });

  it("does not move the card while any of the target is still in the boundary", () => {
    // target bottom 101 is 1px inside the boundary: card at 115, past the top limit 110
    const r = computeFullWidthPlacement(target(61), card, boundary, settings);
    expect(r.y).toBe(101 + 14);
  });

  it("honors custom inset, gap and topPadding", () => {
    const custom = { inset: 20, gap: 30, topPadding: 70 };
    const below = computeFullWidthPlacement(
      target(200),
      card,
      boundary,
      custom,
    );
    expect(below.x).toBe(70);
    expect(below.width).toBe(350);
    expect(below.y).toBe(270);
    const above = computeFullWidthPlacement(
      target(250, 500),
      card,
      boundary,
      custom,
    );
    expect(above.side).toBe("above");
    expect(above.y).toBe(170);
  });
});
