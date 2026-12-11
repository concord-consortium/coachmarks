# Implementation Plan: Coachmarks DataGOAT Tour Support

**Jira**: https://concord-consortium.atlassian.net/browse/DGT-106
**Requirements Spec**: [requirements.md](requirements.md)
**Status**: **In Development**

## Architecture summary

Seven opt-in features, delivered demo-first in four phases. Each phase ends with a review before moving on. An eighth, app-controlled scrolling, was added after Phase 4 (see the end of this plan). Fixes from the PR review are folded into the sections below.

1. **Phase 1, the self-contained pieces:** the new options' types, dot progress, Previous on the first step, the `datagoat` theme, and a DataGOAT demo section that later phases add toggles to.
2. **Phase 2, full-width placement:** a pure placement function that positions one persistent card for every step, which slides from step to step once the next target has scrolled into view.
3. **Phase 3, the spotlight, page blocking and the perch.** The spotlight and perch build on the outline ring, whose element already persists from step to step; that's what lets CSS animate them between steps. Page blocking is separate engine-level work.
4. **Phase 4, in-app check, docs and version:** a `yalc` check inside datagoat, the README, the smoke test, and the version bump.

Design rules:

- **Opt-in only.** Every option defaults to today's behavior; no existing default, class, DOM structure or callback timing changes.
- **Engine-level options,** plus one per-step field (`ringRect`) and one callback (`onPreviousFromFirstStep`):

  | Option | Type | Default |
  |---|---|---|
  | `progressStyle` | `"text" \| "dots"` | `"text"` |
  | `showPreviousOnFirstStep` | `boolean` | `false` |
  | `layout` | `"floating" \| "full-width"` | `"floating"` |
  | `boundary` | `() => HTMLElement \| null` | none (required for `"full-width"`) |
  | `fullWidth` | `{ inset?: number; gap?: number; topPadding?: number }` | `{ inset: 12, gap: 14, topPadding: 10 }` |
  | `spotlight` | `boolean \| { padding?: number; radius?: number }` | `false` (`true` = `{ padding: 6, radius: 10 }`) |
  | `blockPage` | `boolean` | `false` |
  | `perch` | `ReactNode` | none (drawn only with `spotlight`) |
  | `scrollToTarget` | `(el, { smooth, getPopover }) => { distance, duration } \| void` | none (the library's own scroll) |
  | `entrance` | `boolean` | `false` (full-width layout only) |

  Names are proposals; see Open Questions in [requirements.md](requirements.md).
- **Theme-agnostic core.** Structure goes in `base.css` with neutral defaults; DataGOAT colors and fonts go only in `styles/datagoat.css`.

## Implementation Plan

### Phase 1 - Theme, dots, and Previous on the first step

#### Types and public API surface

**Summary**: Add every option above, the per-step `ringRect` field, and the `onPreviousFromFirstStep` callback to `types.ts`, with doc comments in the file's existing style. Only Phase 1's options do anything yet; the rest are typed but unused until their phase, so later phases build against stable names.

**Files affected**:
- `src/types.ts`: the new `EngineOptions` fields; `ringRect?: (rect: DOMRect) => { top: number; left: number; width: number; height: number; radius?: number }` on `AnchoredPopover` and `SelectorPopover`; `onPreviousFromFirstStep?: () => void` on `EngineCallbacks`.
- `src/index.ts`: export any new public types.

**Estimated diff size**: ~70 lines.

#### Dot progress

**Summary**: When `showProgress` is on in a tour and `progressStyle === "dots"`, replace the progress text with a dots row plus visually hidden step text.

**Files affected**:
- `src/popover.tsx`: render `<div class="coachmarks-popover-progress-dots" aria-hidden="true">` with one `<span class="coachmarks-popover-progress-dot">` per step, the current one adding `coachmarks-popover-progress-dot--current`. Next to it, render a `.coachmarks-visually-hidden` element containing `renderProgressText(opts.progressText, current, total)`. With the default style, render today's text unchanged.
- `src/styles/base.css`: the dots row (flex, wrap, 6px gap) and a neutral default dot. The dots appear only when the app sets `progressStyle: "dots"`; the default makes them visible when the theme doesn't style them: an 8px circle in the popover's text color at 35%, the current one solid. A theme can set its own size and colors.

**Estimated diff size**: ~40 lines.

**Tests** (`popover.test.tsx`): the default still renders the text element unchanged; `"dots"` renders one dot per step with the current one marked; the row is `aria-hidden`; the hidden text reads "Step 2 of 7" with `progressText: "Step {{current}} of {{total}}"`; no progress without `showProgress` or in a one-off `highlight()`.

#### Previous on the first step

**Summary**: With `showPreviousOnFirstStep`, show Previous on step 1 of a tour. There, Previous (and ArrowLeft) calls `onPreviousFromFirstStep` instead of moving. Gated tours and a one-off `highlight()` (which has no tour to leave) ignore the option.

**Files affected**:
- `src/popover.tsx`: `showPrev` is also true on the first step of a tour when `opts.showPreviousOnFirstStep && !actionGated`; there, `movePrevious` calls the callback instead of moving. ArrowLeft already goes through `movePrevious`, so `use-keyboard-control.ts` needs no change.
- `src/engine.tsx`: route the callback like the other `EngineCallbacks`.

**Estimated diff size**: ~40 lines.

**Tests** (`popover.test.tsx`, `engine.test.tsx`):
- Default: no Previous on step 1, and ArrowLeft on step 1 does nothing (unchanged).
- With the option: Previous shows on step 1; a click calls the callback once and the step doesn't change; ArrowLeft does the same.
- Gated tours and a one-off `highlight()` ignore the option.
- Previous on later steps is unchanged.

#### DataGOAT theme

**Summary**: Port the prototype's tour card onto the library's classes.

**Files affected**:
- `src/styles/datagoat.css` (new), following the structure and comment style of `hazbot.css`:
  - **Card:** `.coach-tour-card` → `.coachmarks-popover`. Fill `#141A22`, 1.5px border `#8A5C64`, 4px `#D11E32` left edge, 12px radius, padding 14px 18px, shadow `0 12px 30px rgba(0, 0, 0, 0.55)`.
  - **Text:** `.ct-title` → title; `.ct-body` → description.
  - **Close:** `.ct-x` → close button, with hover / active.
  - **Buttons:** `.ct-back` → Previous; `.ct-next` → Next / Done.
  - **Footer:** `.ct-foot` / `.ct-actions` → the buttons row.
  - **Dots:** `.ct-dots` → dots (7px, 6px gap; current `#D11E32`, others `#8A5C64`).
  - **Focus:** the focus ring.
  - **Arrow:** `--coachmarks-popover-bg` / `--coachmarks-popover-border` so `FloatingArrow` matches. The prototype's arrow is a rotated 14px square; note any visible difference.
  - **Spotlight** (used in Phase 3): `--coachmarks-ring-color: #D11E32`, `--coachmarks-ring-width: 2px`, `--coachmarks-spotlight-dim: rgba(5, 7, 10, 0.35)`.
  - **Fonts:** `var(--coachmarks-font-body, inherit)` and `var(--coachmarks-font-display, inherit)`. No bundled fonts.
  - **Text colors:** CSS variables with the prototype's values as defaults.
  - **Optional:** the prototype's tour fade-in (`tourIntro`, 0.42s fade and 12px rise) on the first step only, skipped under reduced motion. Include only if it doesn't touch other themes. (Not included.)
- `package.json`: `exports["./styles/datagoat"] = "./dist/styles/datagoat.css"`, plus `.css`-suffixed copies of all three theme exports (`./styles/hazbot.css`, `./styles/codap.css`, `./styles/datagoat.css`), added in Phase 4: datagoat's TypeScript (`noUncheckedSideEffectImports`) rejects a side-effect import whose name doesn't end in `.css`. `scripts/copy-styles.mjs` already copies the whole folder.
- `demo/theme-loader.ts`: add `datagoat`.

**Estimated diff size**: ~200 lines of CSS.

#### Demo section

**Summary**: `demo/sections/datagoat-tour.tsx`, listed in `demo/demo-app.tsx`. It renders a narrow mock app column (about 390px, dark background, a sticky heading, controls of several sizes, one taller than the viewport) and starts a 4-5 step tour with the DataGOAT theme, dots, `progressText: "Step {{current}} of {{total}}"`, and `showPreviousOnFirstStep` (the callback shows a "Back to the help card" message). Include one step with no target, which Phases 2 and 3 need. Phases 2 and 3 add toggles here, so each feature can be tried alone and together.

**Review checkpoint 1:** the staged changes, plus the section in `npm run demo`.

### Phase 2 - Full-width placement

#### Placement function

**Summary**: A pure function holds the whole placement rule, so it's tested without layout.

**Files affected**:
- `src/full-width-placement.ts` (new): `computeFullWidthPlacement(targetRect | null, cardSize, boundaryRect, { inset, gap, topPadding })` returns `{ x, y, width, side: "below" | "above" | "pinned" | "center", arrowX: number | null }`:
  - `width = boundary.width - 2 * inset`; `x = boundary.left + inset`.
  - **Below** if `target.bottom + gap + card.height <= boundary.bottom - 12`.
  - **Pinned** at `boundary.top + topPadding` if `target.height > boundary.height - (topPadding + card.height + gap) - 12`. This is the prototype's `tooTallToFit`.
  - Otherwise **above**: `y = max(boundary.top + topPadding, target.top - gap - card.height)`.
  - **Center** with no arrow when there's no target.
  - Every card's `y`, centered ones included, is then kept between `boundary.top + topPadding` and `boundary.bottom - 12 - card.height` (the top limit wins for a card taller than the boundary), so a target scrolled out of the boundary doesn't take the card with it, and a centered card taller than the boundary isn't pushed above it.
  - `arrowX` is the target's center relative to the card, clamped at least 12px from each corner.
- `src/full-width-placement.test.ts` (new).

**Estimated diff size**: ~60 lines + tests.

**Tests**: below when it fits; above when it doesn't; pinned for a tall target; never above `boundary.top + topPadding`; centered with no arrow without a target; `arrowX` tracking the target's center and clamping near both edges; the width formula; the card staying inside the boundary when its target is scrolled above or below it; a centered card taller than the boundary keeping its top in view.

#### Wiring into the popover

**Summary**: With `layout: "full-width"`, the primary popover is positioned directly from `computeFullWidthPlacement`, not by floating-ui, for steps with and without a target. Its element persists across every step of the tour, so CSS can slide it from step to step. On each step change it holds its place until the next target has finished scrolling into view, then slides to the new position. Its width is set from the boundary **before** its height is measured, so the above / below choice uses the height the card really has.

Why not floating-ui: the card must persist across steps with and without a target, but `useFloating`'s `whileElementsMounted` is bound when the popover mounts (the reason `Root` keys popovers by shape today). Floating-ui's `autoUpdate` would also move the card during the scroll it must wait out. A first version with a floating-ui middleware also showed that floating-ui keeps a middleware whose function source is unchanged, so its closure kept measuring step 1's target.

**Files affected**:
- `src/engine.tsx` / `src/engine-state.ts`: **Boundary:** read `opts.boundary()` when each step is entered and store the element as an optional `fullWidthBoundary` field on the live state (optional, so existing test fixtures need no change). When `layout` is `"full-width"` and it's missing, warn once per engine (`devWarn`) and leave it null: that step uses the default layout.
- `src/root.tsx`: when `fullWidthBoundary` is set, key the primary popover `0:full-width` instead of `0:anchored` / `0:viewport`, so it persists across steps with and without a target. Every other key is unchanged.
- `src/popover.tsx`, for the primary popover when `fullWidthBoundary` is set:
  - **Width first:** compute `width = boundary.width - 2 * inset` from the boundary's rect during render and apply it as an inline `width` and `max-width`. It beats `popover.width` and the theme's max width. A `ResizeObserver` on the boundary re-renders with the new width.
  - **Position:** call `computeFullWidthPlacement` with the target's highlighted rect (`highlight-rect.ts`: the ring target, outset by the ring when it's drawn, adjusted by `ringRect`; the spotlight's padding joins it in Phase 3) or `null` for a step with no target, the card's measured height, and the boundary's rect. Apply the result as fixed `top` / `left`. floating-ui's `useFloating` stays mounted but gets no reference, floating element or `autoUpdate`.
  - **Following:** `autoUpdate(reference, card, update)`, with the ring target (or the boundary for a step with no target) as the reference. It covers scrolling in any scrolling ancestor, window resize, the card's size changes and layout shifts. A `ResizeObserver` on the boundary covers a boundary that changes size on its own. `refresh()` re-places the card through the same path; it doesn't restart the step-entry hold. During the step-entry hold, `refresh()` does nothing; the hold measures afresh when it ends. These moves are immediate.
  - **Step change:** hold the card where it is until the target's highlighted rect has been unchanged for 3 animation frames (the scroll has ended, or never started), capped at 1s. Then place it with the class `coachmarks-popover--sliding`, removed on `transitionend` (or after a timeout: 1s, or the card's longest transition plus 50ms when that's longer, so a longer `--coachmarks-card-slide-duration` isn't cut short), or as soon as following a scroll or resize moves the card. On the first step the card is hidden (`opacity: 0`) until it's placed, and doesn't slide. `onHighlightStarted` fires once the step's card is placed.
  - **Arrow:** `ViewportArrow` (the library's port of `FloatingArrow`), on the card's top edge when it's below the target and on its bottom edge when it's above or pinned, offset to the result's `arrowX`. The offset is measured from the center of the card's padding box, using the width the render applies, not the width in the DOM: after a boundary resize the DOM still has the old width during that render, and nothing renders again once the card's own resize re-places it at the same spot. None for a step with no target. The step's own viewport `position` and `arrow` are ignored.
  - **Both:** dragging is off in this layout.
- `src/styles/base.css`: `.coachmarks-popover.coachmarks-popover--sliding`, transitioning `top` and `left` over `--coachmarks-card-slide-duration` (default `0.28s`) with `--coachmarks-card-slide-easing` (default `cubic-bezier(0.4, 0, 0.2, 1)`). Two classes, so a theme's own `transition` on `.coachmarks-popover` doesn't override it. The class is never added under reduced motion or `animate: false`. The rule comes before the existing `--dragging` and `--reduced-motion` rules, so turning on reduced motion during a slide stops it.
- `src/warnings.ts`: the one-time missing-boundary warning.
- `demo/sections/datagoat-tour.tsx`: a "Full-width card" toggle, column-width and centered-column controls, a pinned "Save" footer step (above), and the tall control (pinned). Check below, above and pinned, and the targetless step, at 360px, 390px and 440px column widths and with a centered column in a wide window. Step forward and back after scrolling the column: the card must never appear outside it, and must slide between steps.

**Estimated diff size**: ~150 lines.

**Tests** (`popover-full-width.test.tsx`, with the `jsdom-anchor.ts` stubs, a stubbed card size and a fake `ResizeObserver`): full width applies the boundary's width and the chosen side; the width is set before the first placement; a later change in the card's height re-runs placement and can switch below to above; each step is measured against its own target; `ringRect` and the plain ring's outset are cleared; a targetless step is centered in the boundary with no arrow and re-centers when a scrolling ancestor of the boundary scrolls, while the default layout still uses its `position`; the card's element persists from a step with a target to one without and back; on a step change the card holds its old position while the target is still moving, then moves with the sliding class; no sliding class on the first step, under reduced motion, or with `animate: false`; following a scroll within a step adds no sliding class; a scroll that moves the target during the slide ends it, and one that doesn't keeps it; with a slide duration longer than 1s, the sliding class stays until that duration has passed; `refresh()` re-places the card at once, and repeated `refresh()` calls during a scroll don't freeze it; `onHighlightStarted` fires once per step after placement; the default layout is untouched (keys, no inline width, drag on); a missing boundary warns once and falls back; a boundary resize changes the card's width, and the arrow stays on the target; a boundary that changes height only re-places the card, switching below to above. Real geometry and the slide are checked in the demo.

**Review checkpoint 2:** the staged changes, plus the "Full-width card" toggle in the demo.

### Phase 3 - Spotlight, page blocking, and perch

#### Spotlight

**Summary**: With `spotlight` on, the primary popover's outline ring becomes the spotlight. Its element already persists between steps (keyed by index), so a CSS transition animates it from target to target.

**Files affected**:
- `src/outline-ring.tsx`:
  - **Precedence:** `OutlineRings` returns nothing today when `showOutlineRing` is `false`. Change that early return so the primary's spotlight still renders when `spotlight` is on; `showOutlineRing: false` then hides only the plain rings. With `spotlight` off, behavior is unchanged.
  - **Spotlight (primary popover only):** add `coachmarks-outline-ring--spotlight`; measure with `padding` instead of the ring-width outset; use `radius` instead of the target's corner radii; add a reduced-motion class under `prefers-reduced-motion` (reuse `use-reduced-motion.ts`).
  - **`ringRect` (spotlight and plain rings):** when the step has one, pass it the measured rect (padded for the spotlight, outset for a plain ring) and draw the rect and `radius` it returns.
  - **Steps without a target** have no ring, so no spotlight and no dim (matching the prototype).
- `src/styles/base.css`:
  - the spotlight's `box-shadow: 0 0 0 9999px var(--coachmarks-spotlight-dim, rgba(0, 0, 0, 0.35))`;
  - `transition` on `top`, `left`, `width`, `height` and `border-radius`, over `--coachmarks-spotlight-duration` (default `0.42s`) with `--coachmarks-spotlight-easing` (default `cubic-bezier(0.4, 0, 0.2, 1)`), only while the class `coachmarks-outline-ring--moving` is set. The ring sets it on a step change and clears it once its rect has been still for 500ms (or for its longest transition plus 50ms when that's longer, so a longer `--coachmarks-spotlight-duration` isn't cut short; read from the ring's computed style by `transitionTimeout()` in `src/transition-time.ts`, which the card's timeout uses too), so it glides between steps (including while the next target scrolls into view) but follows scrolling and resizing within a step immediately, without lagging behind the target;
  - no transition under the reduced-motion class (`prefers-reduced-motion` or `animate: false`).

**Estimated diff size**: ~60 lines.

**Tests** (`spotlight.test.tsx`): `spotlight: true` with `showOutlineRing: false` still draws the spotlight and no plain rings; a tour that goes target → no target → target shows no spotlight on the middle step, then a new spotlight on the third (no error, no stale element); the class, padding and radius only with the option; `ringRect` honored (spotlight and plain ring); one spotlight in a group step; the reduced-motion class; with a spotlight duration longer than 500ms, the `moving` class stays until that duration has passed; default rings unchanged. `transition-time.test.ts` covers reading the longest duration plus delay. Whether the spotlight really glides is a demo check. Also check how its glide reads next to the full-width card, which waits for the scroll to end before it slides; if the two look out of step, hold the spotlight with the card. If the ring turns out to remount between steps, stop and discuss before changing how it's keyed.

#### Page blocking

**Summary**: With `blockPage`, make everything outside the library's container `inert` while a tour is open.

**Files affected**:
- `src/page-block.ts` (new): one block shared by every engine that uses `blockPage`, so two tours open at once don't block each other's popovers. `blockPage(container)` sets `inert` on each child of `document.body` that isn't already inert, except the containers of blocking engines (a container another engine's block caught is released), and returns a release function. While blocked, a `MutationObserver` on `document.body` (`childList` only) makes newly added children inert too, and records them. The page is unblocked, and the observer disconnected, only when the last engine's block is released; only the elements this module made inert are cleared. It also reports which engines hold the block (`blockingContainers()`, `blockingEngineCount()`, and `subscribeBlockingEngines()` to hear when the count changes).
- `src/engine.tsx`:
  - **Start:** block when the first step is shown. A second `drive()` / `highlight()` on the same engine must not stack a second block.
  - **End:** release only in `destroy()`, which every finished tour goes through (Done calls `destroy()` from `moveNext()`). Close, Escape and anchor loss only call `onCancelRequested`; the popover stays up until the consumer calls `destroy()`, so the page stays blocked until then. Document this in the README.
  - **Order:** in `destroy()`, release the block **before** the existing focus restore (the `preAnchor.focus()` / focus-target logic), so focus doesn't fail on an element that is still `inert`. If another engine still holds the block (`blockingContainers()` in `page-block.ts`), skip that restore and focus the most recent such engine's primary popover instead.
- `src/popover.tsx`: `aria-modal="true"` on the primary popover when `blockPage` is on, the step shows a single popover, and no other engine holds the page block (read with `useSyncExternalStore`, so an open dialog updates when another blocking engine opens or closes); `"false"` otherwise (unchanged), including on every popover of a group step. Under `blockPage`, the popover's `FloatingPortal` gets `preserveTabOrder={false}`: with it on (the default), floating-ui sets `tabindex="-1"` on everything in the portal once focus leaves it, so Tab could never come back into the tour on an inert page. Under `blockPage` (not action-gated), the initial-focus effect treats `"none"` as `"popover"` when focus isn't already inside a blocking engine's container (any of `blockingContainers()`, so one blocked tour doesn't take focus from another), and does the same for `"first-button"` when no button is shown and enabled; a focus pulled this way silences that step's live-region announcement, since the dialog announces itself. The primary popover also watches the step's dismissed popovers (the set itself, which each step entry replaces, not its size): under `blockPage`, when a companion is removed and focus is no longer inside a blocking engine's container, it takes focus.

**Estimated diff size**: ~60 lines.

**Tests** (`page-block.test.ts`, `spotlight.test.tsx`):
- `inert` on siblings, not on the container; already-inert elements left alone on release.
- A child added to `<body>` while blocked becomes inert and is released with the rest; the observer is disconnected after release.
- Done releases. `destroy()` releases.
- A consumer that does **not** destroy after `onCancelRequested` (close, Escape) keeps the page blocked while the popover is up; destroying later releases.
- After `destroy()`, focus lands on the restored element (it isn't inert at that moment). With two blocking engines, destroying the one with focus moves focus to the other's popover and leaves the page's anchor alone (no `tabindex`); destroying the last restores focus to the page.
- Repeated `drive()` doesn't stack. Two blocking engines: neither container is inert, and the page stays blocked until both are destroyed.
- `aria-modal` follows the option; a blocked group step has `"false"` on every popover, and `"true"` again once its companions are dismissed; with two blocking engines open, neither is modal, and the one left open is again once the other is destroyed. `page-block.test.ts` covers the engine count and its notifications.
- Under `blockPage` with `initialFocus: "none"`, focus moves into the popover on step entry; it isn't moved when it's already in a popover; without `blockPage`, `"none"` is unchanged. Under `blockPage` with `"first-button"`, the first usable button gets focus, or the popover when there is none; without `blockPage`, nothing changes.
- In a blocked group step, closing or dropping the companion that has focus moves focus to the primary popover (with `initialFocus` `"popover"` and `"none"`); a step change that drops the focused companion moves focus to the primary, even when as many companions are dropped as in the step before; focus elsewhere in the tour isn't moved; without `blockPage`, nothing moves it.
- With two blocking engines and focus in B's popover, dismissing A's companion leaves focus in B, and a step change in A with `initialFocus: "none"` doesn't take it either.
- When focus leaves a blocked tour, its buttons keep no `tabindex`; without `blockPage`, floating-ui still takes them out of the Tab order (unchanged).
- The default sets nothing.

#### Perch

**Summary**: With `spotlight` and `perch` set, render the app's node in a strip along the spotlight's top edge that moves with it.

**Files affected**:
- `src/outline-ring.tsx`: render `<div class="coachmarks-spotlight-perch" aria-hidden="true" inert>` (`inert` set through a ref, since React 18 and 19 treat the prop differently) in the library's container as a sibling of the spotlight (not a child: a child can't be drawn above the popover, because the spotlight sits below it). It is positioned from the spotlight's numbers: `top` = spotlight top; `left` = spotlight left + top-left radius; `width` = max(0, spotlight width - both top radii), using the radii as drawn: `usedRadii` (`highlight-rect.ts`) scales radii too large for the rect down, as CSS does. It takes the spotlight's `moving` and reduced-motion classes, so it glides with it on the same transition. It renders `opts.perch` inside and sets `--coachmarks-perch-width` in px. (Prototype: `.coach-tour-goat`, `z-index: 2`, `pointer-events: none`.)
- `src/styles/base.css`: zero height, `overflow: visible`, content centered and bottom-aligned on the line; the content keeps its own size (`flex: none`), so on a target narrower than the content it overflows evenly on both sides instead of shrinking (a shrunken SVG scales its drawing down and lifts it off the line); `pointer-events: none` (also on its content), so it never blocks the card's buttons; z-index one above the popover, `calc(var(--coachmarks-z-index) + 1)`, so it's drawn over the card; `transition` on `top`, `left` and `width` with the spotlight's duration and easing while `--moving` is set.

**Estimated diff size**: ~50 lines.

**Tests** (`spotlight.test.tsx`): no perch without the spotlight or without `perch`; no perch on a step without a target; position and width follow the spotlight (stubbed rects), using the radii as drawn when they're too large (`highlight-rect.test.ts` covers `usedRadii`), including its `moving` and reduced-motion classes; `aria-hidden` and `inert`; the content renders; it is drawn above the popover (z-index) and never takes clicks (`pointer-events: none`).

#### Demo

Add "Spotlight", "Block page" (with a click counter on the mock page) and "Perch" (a placeholder SVG) toggles to the DataGOAT section. Check each alone and all of them together with the Phase 1 and 2 options, as DataGOAT will use them, including the step without a target.

**Review checkpoint 3:** the staged changes, plus every toggle together in the demo.

### Phase 4 - In-app check, docs, and version

#### Check inside datagoat (`yalc`)

1. In coachmarks: `npm run build`, then `yalc publish`.
2. In datagoat, on a throwaway branch that won't be merged (DGT-107 adds the real dependency): `yalc add @concord-consortium/coachmarks`, and add `@floating-ui/react` if missing.
3. Start a 3-step tour from a temporary dev-only button or page with every new option on:
   - the DataGOAT theme;
   - `boundary: () => document.getElementById("main-content")`;
   - `--coachmarks-font-body` / `--coachmarks-font-display` pointed at the app's font tokens.
4. Check: React 19 compatibility (the library develops against React 18); the card inside the app column at phone and desktop widths; dimming and blocking; the perch moving with the spotlight; the app's pinned header (outside `<main>`) not upsetting placement.
5. Report the results. Commit nothing in datagoat; `yalc remove` afterwards.

#### Docs, smoke test, version

- `README.md`: a section per option with a short example; the DataGOAT theme import; the CSS variables the theme reads; the perch's own-React-root note.
- `tests/smoke.test.ts`: import `@concord-consortium/coachmarks/styles/datagoat` and the three `.css`-suffixed theme exports; run `npm run test:smoke`.
- Bump to `0.0.1-pre.14` in its own `chore: bump version to 0.0.1-pre.14 [DGT-106]` commit.

**Review checkpoint 4:** the staged changes and the datagoat check results. Then the PR. The PR description lists each option (all off by default), links the demo section, raises the Open Questions from [requirements.md](requirements.md), and notes that a person publishes `0.0.1-pre.14` after merge for DGT-107.

### Addition after Phase 4 - App-controlled scrolling

**Summary**: Requested by DGT-107 after Phase 4 was done. An optional `scrollToTarget` replaces the library's step-entry `scrollTargetIntoView` call, so DataGOAT can port the prototype's `scrollDeltaFor`. The full-width hold already waits for any target movement to stop (3 stable frames, up to 1s), so an app-driven scroll needs no other change; the prototype's eased scroll takes 0.42s.

**Files affected**:
- `src/types.ts`: `scrollToTarget` on `EngineOptions`, called with the target and a `ScrollToTargetContext` (`smooth`, `getPopover`); the context type. Its return value came later (see "Addition - One motion between steps").
- `src/index.ts`: export `ScrollToTargetContext`.
- `src/popover.tsx`: when `opts.scrollToTarget` is set, the step-entry scroll effect skips `scrollTargetIntoView`, and a separate effect calls `scrollToTarget` instead. Only the primary popover calls it, so it runs once per step and `getPopover` returns the primary; companion popovers don't scroll when it's set. The effect waits for the popover element, so `getPopover()` returns it when the app's function is called, on the first step too (see "Addition - One motion between steps"). It also re-runs when the reduced-motion setting changes; a ref holding the step key of the last call keeps `scrollToTarget` to one call per step.
- `README.md`: the option, in the Behavior list and the full-width section.

**Estimated diff size**: ~25 lines + tests + docs.

**Tests** (`popover.test.tsx`): called once per step entry instead of the default (not on `refresh()`, nor when the reduced-motion setting changes during the step; again on a new step, with the new setting); `smooth` is false with `smoothScroll: false`; `getPopover()`, called inside the app's function, already returns the popover; in a group step it's called once, for the primary's target, with `getPopover()` returning the primary, and the companion isn't scrolled (without the option both still are). The existing scroll tests cover the unchanged default.

### Addition - One motion between steps

**Summary**: Requested by DGT-107 after recording the DataGOAT tour frame by frame. With an app scroll, the library made two movements: during the scroll the spotlight changed size but its top barely moved, and the card stayed still; only after the scroll did the spotlight glide and the card slide. Two causes: `autoUpdate` measured the target on every scroll frame, and each new `top` restarted the spotlight's CSS transition from its slow start; and the full-width hold kept the card still until the scroll ended. The prototype doesn't measure during the scroll: it places the spotlight and the card where the target will be and starts their transitions and its eased scroll in the same frame. `scrollToTarget` can now return `{ distance, duration }` so the library can do the same.

**Files affected**:
- `src/types.ts`: `ScrollToTargetResult` (`distance`, `duration`); `scrollToTarget` may return it. The return type keeps `void`, so a function typed `=> void` stays valid.
- `src/index.ts`: export `ScrollToTargetResult`.
- `src/engine-state.ts`: `scrollPrediction` in the store: the step key, the distance, the duration, and the target's highlight measured just before the call. `predictedHighlight()` moves that highlight up by the distance.
- `src/engine.tsx`: step entry clears `scrollPrediction` (full width only), so a return to a step never reuses the last visit's.
- `src/popover.tsx`: `scrollToTarget` moves to its own effect, which waits for the popover element, so `getPopover()` returns it on the first step too (`FloatingPortal` renders the card one render after the first commit, still before paint). The built-in scroll's effect is unchanged. In full width, the effect measures the highlight, calls the app, and stores the prediction when it returns a finite `distance` and a finite `duration`; any other return is ignored, since the `=> void` type lets any value through. The card's step-entry effect, when it finds a prediction for its step it hasn't used, skips the hold: it places the card from the predicted rect at once (sliding, as before), ignores `autoUpdate`, the boundary observer and `refresh()` until the scroll and the slide have ended, then places it once more with no slide.
- `src/outline-ring.tsx`: the spotlight shows the predicted rect while the prediction holds, and keeps measuring underneath. The glide class is on while it holds, since the prediction (a store update) can render before `moving` (component state). When the scroll and the glide have ended, `moving` is cleared and the measured rect shown, in one render, so any correction is instant. The settle timer doesn't run while it holds. The perch takes the shown rect, so it moves with the spotlight.
- `src/transition-time.ts`: `afterTransitions(el, ms, done)`: waits `ms`, then for the rest of the element's transitions, read at that time (the class that starts them may be added after the call).
- `README.md`, `requirements.md`: the return value and how it moves.

**Timing**: the defaults already match the prototype: the spotlight's 0.42s and the card's 0.28s, both `cubic-bezier(0.4, 0, 0.2, 1)`; the DataGOAT theme doesn't change them. The app's scroll should take 420ms.

**Tests** (`popover-full-width.test.tsx`): the card and the spotlight get their predicted places in the step-change render, with the slide and glide classes and no hold; a scroll or `refresh()` during the glide doesn't move them; they follow the target again afterwards; a prediction that was off is corrected with no glide; the perch moves with the spotlight; on the first step, `getPopover()` returns the card and the card is placed at once; no glide or slide with `animate: false`; a return to a step doesn't reuse its earlier prediction; returning nothing, or anything but a finite `distance` and `duration` (no `duration`, `NaN`, a number), keeps the hold, and the spotlight follows the scroll; the default layout ignores the return value. `transition-time.test.ts` covers `afterTransitions`.

### Addition - Entrance

**Summary**: Requested by DGT-107. In the prototype, a tour started from the coach card fades in and rises 12px into place, as one piece: the spotlight, its dim and the card. The library showed the first card and spotlight at once, and an app couldn't add the animation with CSS alone: an animation overrides inline styles, so it would run while the card was still hidden and unplaced. The new `entrance` option does it in the library. It is limited to the full-width layout, where the card is placed with `top` / `left`, so the animation can use `transform`. The floating layout places the card with a `transform`.

**Files affected**:
- `src/types.ts`: `entrance?: boolean`.
- `src/engine-state.ts`: `entrance` in the store: `"pending"` from `drive()` until the card is first placed, then `"running"` until its animation ends, otherwise null. `entrancePhase()` reads it as null when there is no full-width boundary.
- `src/engine.tsx`: `drive()` sets `"pending"` when the option is on and the layout is full width; `highlight()` sets null.
- `src/popover.tsx`: while pending, the card stays hidden (inline `opacity: 0`, as before its first placement) and doesn't slide into its first step. A slide still running from the last tour ends then, since the card can stay mounted across `drive()`. When a step has no boundary, the primary popover falls back to the default layout and shows at once; once it is shown, it ends any stored entrance: a "pending" one is used up, and a "running" one (Next during the fade) has lost the full-width card, its timer and its `animationend`. Either way, a later step with a boundary doesn't fade in. A layout effect sees the card placed for the current step and sets `"running"` (or null under reduced motion or `animate: false`). As a layout effect, the store update renders before the placed card is painted, and the card and the spotlight read the store in the same render, so they start together. The card has `coachmarks-popover--entering` while running. Its `animationend` (from the card itself, not a child) or a fallback timer (1s, or the card's animation plus 50ms when longer) sets null.
- `src/outline-ring.tsx`: while pending, the spotlight and the perch are hidden (inline `opacity: 0`); while running, both have `coachmarks-outline-ring--entering`. Neither glides while the entrance is pending, so a `moveTo()` before the first placement doesn't make them glide from the first step's target. A step change while it is running glides as usual, and the fade goes on.
- `src/transition-time.ts`: `animationTimeout()`, like `transitionTimeout()` for CSS animations.
- `src/styles/base.css`: the `coachmarks-entrance` keyframe and the three entering rules, with `--coachmarks-entrance-duration` (0.42s), `--coachmarks-entrance-easing` (`cubic-bezier(0.2, 0, 0.2, 1)`) and `--coachmarks-entrance-offset` (12px). The reduced-motion classes also set `animation: none`. The DataGOAT theme uses the defaults.
- `README.md`, `requirements.md`: the option, the classes and the variables.

**Tests** (`popover-full-width.test.tsx`): stepping animation frames by hand, the card, the spotlight and the perch are hidden with no entering class until the card is placed, and get the class and show in the same frame; no slide or glide into the first step; the card keeps its role and focus; the class ends on the card's own `animationend` (not a child's) and by the fallback timer; Next during the entrance glides the spotlight and the perch, slides the card, and lets the fade finish; no entrance on a later step (which still slides and glides), under reduced motion, with `animate: false`, with the option off, for `highlight()`, or in the default layout; `drive()` then `moveTo()` runs it on the step placed first; a second `drive()` runs it again, and one during a slide drops that slide; a first step that falls back to the default layout uses it up, so the next full-width step neither hides the spotlight nor fades in; a step with no boundary during the fade ends it, so the next full-width step doesn't fade in; it works with a `scrollToTarget` prediction. `transition-time.test.ts` covers `animationTimeout()`. jsdom runs every effect before a test reads the DOM, so the tests can't show that the class arrives before paint; that rests on the layout effect.
