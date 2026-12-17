# Coachmarks: Delayed Step Change

**Jira**: https://concord-consortium.atlassian.net/browse/DGT-108 (the DataGOAT animated goat; this is the library part of that story)
**Repo**: https://github.com/concord-consortium/coachmarks
**Consumer**: `concord-consortium/datagoat` (DGT-108)
**Builds on**: [DGT-106 spec](../DGT-106-coachmarks-datagoat-tour-support/requirements.md), in particular `scrollToTarget` and its `{ distance, duration }` result
**Design reference**: DataGOAT prototype, `concord-consortium/demos`, branch `datagoat`, commit [`c2b3263`](https://github.com/concord-consortium/demos/blob/c2b326348689/index.html), `index.html`, `jumpToStep` (~10874-10920)
**Implementation Spec**: [implementation.md](implementation.md)
**Status**: **Closed**

## Overview

One opt-in addition: `scrollToTarget` may return a `delay`, in ms. With `layout: "full-width"`, the spotlight, its perch and the card then wait that long before moving to the new step, and their glides and the scroll start together after it. Without `delay`, nothing changes.

## Project Owner Overview

In DataGOAT's guided tours, the goat stands on top of the highlighted control. When the athlete taps Next or Back, the goat crouches, then jumps to the next control, and the highlight and the tour card move with it. For that to look right, the highlight and the card have to wait while the goat crouches and set off at the moment it leaves the ground. The library can't wait today: it starts moving them the instant a step changes. This adds a way for the app to say "start moving in N milliseconds".

## Background

On `main` (`0.0.1-pre.14`):

- With `layout: "full-width"`, when `scrollToTarget` returns `{ distance, duration }`, the primary popover stores a `ScrollPrediction` (`engine-state.ts`).
  - The card is placed at once at the predicted highlight (`popover.tsx`, the full-width placement effect), sliding from its last position.
  - The spotlight renders the predicted rect at once and glides to it (`outline-ring.tsx`), and the perch moves with the spotlight.
  - Both stop following the target until `afterTransitions(el, duration, ...)` says the scroll and their glides have ended.
- The step's content (title, text, dots, buttons) changes at once. `onHighlightStarted` fires after the card is placed.
- There's no way to hold the moves.

In the prototype, on Next or Back the goat plays one of six jumps. It crouches for about 270-290ms, during which nothing else moves. At takeoff the spotlight (0.42s glide), the card (0.28s glide), the goat's flight and the scroll (as long as the goat is in the air, about 390-600ms) all start together.

## Requirements

1. **`delay` in the result.** `ScrollToTargetResult` gains an optional `delay?: number` (ms). It applies only with `layout: "full-width"` and a `{ distance, duration }` result the library already accepts. A `delay` that isn't a finite number, or is 0 or less, is ignored. A `delay` over 2000ms is treated as 2000ms, so a bad value can't freeze a tour. A `delay` with `distance: 0` is valid and works the same way: the spotlight, perch and card hold, then glide from the old target to the new one. (In DataGOAT the goat jumps between targets that need no scroll, such as header targets.)
2. **Who does what.** `delay` doesn't postpone the call: `scrollToTarget` is still called when the step is entered, as today.
   - **The app** starts its own scroll after the delay, and cancels that pending (or running) scroll itself if the step changes or the tour ends. A step change includes a move to a step with no target, which makes no `scrollToTarget` call, so the app should cancel in `onDeselected` (which fires whenever a step is left) as well as on its next `scrollToTarget` call and in `onDestroyed`. The library never scrolls for a `scrollToTarget` step, so it has nothing to schedule or cancel there.
   - **The library** delays only its own moves: the spotlight (with its dim and its perch) and the card.
   - **The library tells the app whether a delay will be honored**: `scrollToTarget`'s context gains `canDelay` (Requirement 5), so the app knows whether to delay its scroll.
   - If the tour leaves a step and comes back to it in one call (`moveNext(); movePrevious();`), `scrollToTarget` is called again for it: `onDeselected` fired, and the app may have cancelled its scroll there.
3. **During the delay:**
   - The spotlight, with its dim and its perch, stays where the previous step put it, from the moment the step changes. It never shows the new target, not even for one frame, and doesn't follow it.
   - The card stays where the previous step put it. It shows the new step's content at once, as today.
   - A glide or slide already in progress when the step changes (a quick second Next or Back) isn't stopped: it goes on toward the previous step's position during the delay. When the delay ends, the move to the new step starts from wherever they are. This is what the prototype does: its second click cancels the pending takeoff and starts a new jump, and the running CSS transitions go on.
4. **One start for the library's moves.** When the delay ends, the spotlight, the perch and the card all start moving in the same frame: they share one start, not separate timers, and the browser can't paint between their moves. The app's scroll isn't part of that start: the app times it with its own timer for the same delay, so it begins at about the same moment, but the library can't guarantee the same frame. From then on, everything behaves as it does today when the step starts: they glide to the predicted highlight, and they stop following the target until the scroll (`duration`) and their glides have ended.
5. **No previous position.** A `delay` is ignored on the first step of a `drive()` (the first card placed since it) and on a `highlight()`, where nothing has been shown yet to hold, and in other layouts. `ctx.canDelay` is false for those calls. Those steps appear as they do today (with `entrance`, when it's on).
6. **A new step during the delay** (a fast second Next, Back, or `moveTo`) drops the pending hold. The spotlight and card stay where they are held, and the new step's own result decides what happens next.
7. **Teardown during the delay** (close, Escape, Done, `destroy()`) cancels the pending start, with no errors and no late moves.
8. **`onHighlightStarted`** fires once per step entry, after the card is placed, so with a `delay` it fires after the delay. That includes a return to a step during the next step's delay (Back), and when the step returned to has a delay of its own, it fires after that delay.
9. **Reduced motion and `animate: false`:** the library honors `delay` as given. The app decides whether to ask for one (DataGOAT doesn't under reduced motion).
10. **Back-compatibility:** for an app that doesn't return `delay`, the existing tests pass unchanged, and behavior is unchanged except for these fixes to the DGT-107 code that this work brought up:
    - `scrollToTarget` is called again on a return to a step through a step with no target (before, it wasn't called, so the app didn't scroll), and after moving away and back in one call.
    - `onHighlightStarted` fires once per step entry in every layout: a Back before the next step's card was placed now fires it for the step returned to.
    - In a full-width tour with `scrollToTarget` and a spotlight, the spotlight keeps its last rect at step entry until the popover reports the step's result, or stays hidden if it hasn't been shown yet. That's one render; before, it could show the target's rect before the scroll.
    - On a step change with a prediction, the card moves in the same frame as the spotlight; before, it could move about one frame later.
    - `ScrollToTargetContext` gains a `canDelay` field.
11. **Demo and docs:** the DataGOAT demo section can try a delay, with a demo `scrollToTarget` that does its own delayed scroll. The README documents `delay`, including that the app owns its scroll's timing and cancellation.
12. **Release:** a new pre-release, `0.0.1-pre.15`, published by a person after review.

## Out of Scope

- The goat, its jump, its flight, and choosing the delay (all in datagoat, DGT-108).
- Delays for layouts other than `"full-width"`, and for steps whose `scrollToTarget` returns nothing.
