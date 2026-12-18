# Implementation Plan: Coachmarks Delayed Step Change

**Jira**: https://concord-consortium.atlassian.net/browse/DGT-108
**Requirements Spec**: [requirements.md](requirements.md)
**Status**: **Closed**

## Architecture summary

One optional field, `delay`, on the value `scrollToTarget` returns. It's carried in the existing `ScrollPrediction`. Three things make the behavior deterministic:

1. **A hold that starts at step entry.** The engine already clears the prediction when a step is entered, and the spotlight can measure and render the new target before the popover's `scrollToTarget` effect has stored the new prediction. So, in a full-width tour whose engine has `scrollToTarget`, the spotlight keeps its previous rect from step entry until the popover reports what this step's prediction is: either a prediction, or "none".
2. **One shared start.** The prediction carries a `started` flag in the store. One timer (in the popover's `scrollToTarget` effect) sets it when the delay ends. The card and the spotlight both react to that same store change, so they move in the same frame. Neither keeps its own delay timer. The spotlight renders from the store; the card is placed by its effect right after, and its position and slide class are kept with `useSyncState` (a small store), not `useState`, so that update is handled in the same task, before the browser can paint. With `useState` it came one task later, so a frame could show the spotlight moved and the card not. This also applies at every step change with a prediction, with or without a delay (from DGT-107).
3. **The app owns its scroll.** The library doesn't scroll for `scrollToTarget` steps, so it never schedules or cancels one, and the app's scroll can't be part of the library's shared start: the app times it to the same delay. The demo shows the app side, including cancelling in `onDeselected`.

Everything after the start is today's code path.

- **Checks:** `npm test`, `npm run check`, `npm run test:smoke`.

## Implementation Plan

### Types and the prediction

**Summary**: Add `delay` to the public result and to the internal prediction.

**Files affected**:
- `src/types.ts`: `delay?: number` on `ScrollToTargetResult`, with a doc comment (what it holds, ignored when `ctx.canDelay` is false or it isn't finite and positive, the 2000ms cap). `canDelay: boolean` on `ScrollToTargetContext`. Update the `scrollToTarget` doc comment to mention them.
- `src/engine-state.ts`:
  - `ScrollPrediction` gains `delay: number` (0 when absent) and `started: boolean` (true at once when `delay` is 0).
  - A new store field, `predictionFor: string | null`: the `stepKey` whose `scrollToTarget` result has been handled, whether or not it produced a prediction. The engine resets it to `null` on step entry, alongside `scrollPrediction: null` (`engine.tsx`, the step-entry `setState`).
- `src/popover.tsx`, the `scrollToTarget` effect:
  - Before the call, compute `canDelay`: full-width, and a card has been placed since `drive()` or `highlight()` (Requirement 5). Pass it in the context, so the app uses the library's own rule.
  - Read `result.delay`: keep it only if `canDelay` and it's finite and > 0. Clamp to 2000.
  - Store the prediction (with `started: delay === 0`) and `predictionFor: stepKey` in **one** `setState`. When there's no usable result, still set `predictionFor: stepKey`, so the spotlight stops holding.
  - `predictionFor` must always be resolved for the step shown, or the spotlight holds for good:
    - Reset the "already called for this step" latch (`scrolledToTargetFor`) on every step change, so a return to a step is a new call, also through steps with no target (which don't call `scrollToTarget`). Before this, a return like that didn't call the app's scroll at all.
    - When two step changes in one go end on the same step (`moveNext(); movePrevious();`), React sees no step change and the effect doesn't run again. Put the effect's body in a function (`callScrollToTarget`). A second effect, on `predictionFor`, clears the latch and calls it again when the store's `predictionFor` is null for a step already handled: `onDeselected` fired, and the app may have cancelled its scroll. Read the store, not the rendered value, which is null after every entry until the first effect has run.
  - When `delay > 0`, start one timer. When it fires, if the store's prediction is still this step's, set `started: true` on it. Clear the timer on a step change or unmount (a cleanup keyed on the step, not the effect's own cleanup, which also runs within a step), and before a new call.

### Holding the card

**Summary**: The full-width placement effect acts on a prediction only once it has `started`. Before that, the card stays put.

**Files affected**:
- `src/popover.tsx`, the full-width placement effect:
  - Subscribe to the prediction's `started` flag (so the effect re-runs when it flips).
  - When this step's prediction exists but hasn't `started`: keep the card where it is. Don't call `place`, don't start `afterTransitions`, and don't fall back to the settle-and-place loop.
  - When it has `started`: today's prediction branch, unchanged (`place(slide, predicted)`, then `afterTransitions(popoverEl, prediction.duration, ...)`).
  - While `predictionFor` isn't yet this step's key (the `scrollToTarget` effect hasn't run), also keep the card put, as it already effectively does today.
  - The card's content already updates at once; leave that alone.
  - `onHighlightStarted` keeps firing after placement, so it comes after the start with no extra change. Confirm with a test.
  - A Back during the next step's delay returns to the step the card is still placed for, so the placement check passes right away. If that step has a delay of its own, wait for it: return early while the store's prediction for this step hasn't `started`, and re-run on `awaitingStart`.
  - The engine's "already fired for this step" latch (`firedHighlightKey`) is reset in `enterStep`. Otherwise a Back during the next step's delay returns to a step whose key the latch still holds (the step between never fired), and the return gets no `onHighlightStarted`. A gated degrade doesn't go through `enterStep`, so it still doesn't re-fire.

### Holding the spotlight and perch

**Summary**: From step entry until this step's prediction has `started`, the spotlight (and so the perch) renders the rect it last rendered for the previous step. Then it switches to the predicted rect and glides, as today.

**Files affected**:
- `src/outline-ring.tsx`, the spotlight only:
  - Keep the last rect actually rendered, in a ref updated whenever a rect is committed.
  - **Hold from step entry:** when the engine has `scrollToTarget`, the layout is full-width, this isn't the first step shown (there's a last rect), and either `predictionFor` isn't this step's key yet or this step's prediction hasn't `started`: render the held rect. Don't render the measured rect for the new target, and don't start `afterTransitions`. Leave the `--moving` class as it is: while the rect doesn't change it moves nothing, and a glide already in progress goes on to its end (Requirement 3) instead of jumping there. Decide this during render from store state, not in an effect, so the first render of the new step already shows the held rect.
  - **No previous rect** (a new ring, for example after a step with no target): while `predictionFor` isn't this step's key yet, or this step's prediction hasn't `started`, render the ring and the perch hidden (`opacity: 0`), with no `--moving`; at the predicted rect once there is one. When it starts, they appear there, in place. A hidden rect doesn't count as the last rect, so a further step during the delay keeps the ring hidden too.
  - **When `predictionFor` is this step's key with no prediction** (the app returned nothing usable): stop holding and behave as today.
  - **When the prediction has `started`:** today's `held` path: the predicted rect, `--moving` set at that point so the glide starts at takeoff, `afterTransitions(ringEl, duration, ...)`, then release.
  - The perch is positioned from the ring's numbers, so it holds and starts with no separate change. Check it in a test.

### Tests

**Files affected**: `src/popover-full-width.test.tsx`, using real timers (the file's `wait()` helper) and the existing `jsdom-anchor.ts` stubs; `src/scroll-to-target-type.test.ts` for the types, checked by `tsc` (`satisfies ScrollToTargetResult`, since the `=> void` form of `scrollToTarget` accepts any return value).

- **The hold from step entry:** with `delay: 300`, the spotlight's very first render of the new step shows the previous step's rect (assert the first committed render, not just a later one), and so does the perch. The card shows the new content but keeps its position.
- **One start:** at 300ms the card and the spotlight move together; before 300ms, neither has moved. Run the start timer as a task and let only microtasks follow: both have moved by then, so no frame shows one without the other. The same for a step change with a prediction and no delay.
- **Release timing:** release does **not** happen before `delay + duration`; it happens after `afterTransitions`' transition timeout (computed from the element's CSS transitions, so it may be longer than `duration`). Don't assert an exact release time.
- `onHighlightStarted` fires after the start, once. A Back during the delay fires it again for the step returned to, after that step's own delay when it has one.
- **`canDelay`:** false on the tour's first step, true on the next, false in `highlight()` and in the default layout.
- **First step / `highlight()`:** a returned `delay` is ignored; the step appears as today, visible and in place.
- **No usable result** (the callback returns nothing) in an engine with `scrollToTarget`: the hold ends as soon as the effect has run; behavior is today's.
- **A glide and a slide in progress:** a delayed step that starts during the last step's glide and slide keeps their classes on, so they go on (jsdom can't show the motion itself), and the held positions are the last step's. When the delay ends, they move to the new step.
- **`predictionFor` resolved on returns:** after target → no target → Back, `scrollToTarget` is called again and the spotlight follows the target; after `moveNext(); movePrevious();` in one go, `scrollToTarget` is called again for the step and the spotlight follows the target.
- **A step with no target, then a delayed step:** the new spotlight and perch are hidden during the delay, never visible at the target before the start, and appear at the predicted rect when it starts. The same when another delayed step comes during that delay: the skipped target is never shown.
- **A second step during the delay:** the first start never fires, and neither does the first step's `onHighlightStarted`; the second step's result applies; the spotlight doesn't flash the first step's target.
- **Zero distance:** `{ distance: 0, duration: 450, delay: 300 }` holds for 300ms, then the spotlight and card glide from the old target to the new one.
- `destroy()` during the delay: the start timer is cleared, with no errors and no late callbacks.
- Ignored values (`NaN`, `-5`, `0`, a string) behave as no delay; `5000` is capped at 2000.
- No `delay`: today's behavior. The existing tests pass unchanged.

### Demo, docs, version

- `demo/sections/datagoat-tour.tsx` has no `scrollToTarget` today, so add one for the demo, behind a "Delay step changes (300ms)" toggle:
  - It computes the scroll distance for the mock column (for example, centering the target in it), and returns `{ distance, duration: 450, delay: 300 }` (no `delay` when the toggle is off, or when `ctx.canDelay` is false).
  - It schedules its own eased scroll of the mock column to start after the delay, and cancels any pending or running scroll in `onDeselected` (every step change, including to the section's step with no target, which makes no `scrollToTarget` call), on its next call, and in `onDestroyed`, as a real app must.
  - With the toggle on, the hold before each move and the shared takeoff should be visible.
- `README.md`: `delay` in the "Your own scrolling" bullet and the `scrollToTarget` entry in the Behavior list. Say plainly that the library delays only its spotlight, perch and card; the app starts its own scroll after the delay and cancels it if the step changes or the tour ends; and that `ctx.canDelay` says whether a delay will be honored (not on a tour's first step or in `highlight()`).
- `chore: bump version to 0.0.1-pre.15 [DGT-108]` as its own commit.
- The PR description says what `delay` does, that it's opt-in, and that a person publishes `0.0.1-pre.15` after Doug's review, for DGT-108.
