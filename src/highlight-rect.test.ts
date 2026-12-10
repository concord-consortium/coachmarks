import { describe, expect, it } from "vitest";
import { usedRadii } from "./highlight-rect";

describe("usedRadii", () => {
  it("keeps radii that fit", () => {
    expect(usedRadii(120, 40, [20, 20, 20, 20])).toEqual([20, 20, 20, 20]);
    expect(usedRadii(50, 30, [10, 4, 0, 6])).toEqual([10, 4, 0, 6]);
  });

  it("scales all four radii down by the smallest side's factor, as CSS does", () => {
    // Height 30 against 40 + 40: factor 0.375.
    expect(usedRadii(50, 30, [40, 40, 40, 40])).toEqual([15, 15, 15, 15]);
  });

  it("turns a very large radius into a pill", () => {
    expect(usedRadii(120, 40, [999, 999, 999, 999])).toEqual([20, 20, 20, 20]);
  });

  it("scales uneven radii by one factor", () => {
    // Width 100 against 150 + 50: factor 0.5; every other side fits.
    expect(usedRadii(100, 400, [150, 50, 0, 0])).toEqual([75, 25, 0, 0]);
  });
});
