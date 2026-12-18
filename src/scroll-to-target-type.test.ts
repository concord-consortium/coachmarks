import { describe, expect, it } from "vitest";
import type { CreateCoachmarksEngineArgs, ScrollToTargetResult } from "./types";

// Compile-time checks, run by `npm run check` (tsc): each form of `scrollToTarget` an app
// may write must type-check. The test below only keeps vitest from reporting an empty file.
const forms: CreateCoachmarksEngineArgs[] = [
  // Returns nothing.
  { scrollToTarget: () => {} },
  // Returns something else (here a timer id), as an expression-bodied arrow can.
  { scrollToTarget: (el) => window.setTimeout(() => el.focus(), 0) },
  // Says what the scroll will do; `el` and `ctx` keep their types.
  {
    scrollToTarget: (el, ctx) => ({
      distance: el.offsetTop,
      duration: ctx.smooth ? 420 : 0,
    }),
  },
  // Says nothing on some calls.
  {
    scrollToTarget: (el) =>
      el.offsetTop > 0 ? { distance: el.offsetTop, duration: 0 } : undefined,
  },
];
const typedVoid: (el: HTMLElement) => void = () => {};
forms.push({ scrollToTarget: typedVoid });

describe("scrollToTarget's type", () => {
  it("accepts each form an app may write", () => {
    expect(forms).toHaveLength(5);
  });
});

// Asks the library to hold its moves for a while first. `satisfies` checks each result
// against ScrollToTargetResult itself: the `=> void` form of `scrollToTarget` would accept
// any return value, so without it these would compile even with no `delay` in the type.
const delayForms: CreateCoachmarksEngineArgs[] = [
  {
    scrollToTarget: () =>
      ({
        distance: 0,
        duration: 450,
        delay: 300,
      }) satisfies ScrollToTargetResult,
  },
  {
    scrollToTarget: (el, ctx) =>
      ctx.smooth && ctx.canDelay
        ? ({
            distance: el.offsetTop,
            duration: 450,
            delay: 300,
          } satisfies ScrollToTargetResult)
        : undefined,
  },
];

describe("scrollToTarget's type with delay", () => {
  it("accepts a result with delay", () => {
    expect(delayForms).toHaveLength(2);
  });
});
