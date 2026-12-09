# Implementation Plan: Coachmarks DataGOAT Tour Support

**Jira**: https://concord-consortium.atlassian.net/browse/DGT-106
**Requirements Spec**: [requirements.md](requirements.md)
**Status**: **In Development**

## Architecture summary

Seven opt-in features, delivered demo-first in four phases. Each phase ends with a review before moving on.

1. **Phase 1, the self-contained pieces:** the new options' types, dot progress, Previous on the first step, the `datagoat` theme, and a DataGOAT demo section that later phases add toggles to.
2. **Phase 2, full-width placement:** a pure placement function, used by a floating-ui middleware for steps with a target and directly for steps without one.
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
- `src/styles/base.css`: the dots row (flex, wrap) and a dot (a circle with no color). Sizes and colors come from the theme.

**Estimated diff size**: ~40 lines.

**Tests** (`popover.test.tsx`): the default still renders the text element unchanged; `"dots"` renders one dot per step with the current one marked; the row is `aria-hidden`; the hidden text reads "Step 2 of 7" with `progressText: "Step {{current}} of {{total}}"`; no progress without `showProgress` or in a one-off `highlight()`.

#### Previous on the first step

**Summary**: With `showPreviousOnFirstStep`, show Previous on step 1. There, Previous (and ArrowLeft) calls `onPreviousFromFirstStep` instead of moving. Gated tours ignore the option.

**Files affected**:
- `src/popover.tsx`: `showPrev` is also true on the first step when `opts.showPreviousOnFirstStep && !actionGated`; on the first step, the button calls the callback.
- `src/use-keyboard-control.ts`: ArrowLeft on the first step calls the callback under the same conditions, only when keyboard control and step navigation are on.
- `src/engine.tsx`: route the callback like the other `EngineCallbacks`.

**Estimated diff size**: ~40 lines.

**Tests** (`popover.test.tsx`, `use-keyboard-control.test.ts`, `engine.test.tsx`):
- Default: no Previous on step 1, and ArrowLeft on step 1 does nothing (unchanged).
- With the option: Previous shows on step 1; a click calls the callback once and the step doesn't change; ArrowLeft does the same.
- Gated tours ignore the option.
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
  - **Optional:** the prototype's tour fade-in (`tourIntro`, 0.42s fade and 12px rise) on the first step only, skipped under reduced motion. Include only if it doesn't touch other themes.
- `package.json`: `exports["./styles/datagoat"] = "./dist/styles/datagoat.css"`. `scripts/copy-styles.mjs` already copies the whole folder.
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
  - `arrowX` is the target's center relative to the card, clamped at least 12px from each corner.
- `src/full-width-placement.test.ts` (new).

**Estimated diff size**: ~60 lines + tests.

**Tests**: below when it fits; above when it doesn't; pinned for a tall target; never above `boundary.top + topPadding`; centered with no arrow without a target; `arrowX` tracking the target's center and clamping near both edges; the width formula.

#### Wiring into the popover

**Summary**: With `layout: "full-width"`, anchored steps use a custom floating-ui middleware in place of `offset` / `flip` / `shift`, and targetless (viewport) steps are centered in the boundary directly. In both, the card's width is set from the boundary **before** its height is measured, so the above / below choice uses the height the card really has.

**Files affected**:
- `src/popover.tsx`, when `opts.layout === "full-width"`:
  - **Boundary:** read it from `opts.boundary()` when the step mounts.
  - **Width first:** compute `width = boundary.width - 2 * inset` from the boundary's rect (no card measurement needed) and apply it as an inline `width` and `max-width` on the card before positioning. It beats `popover.width` and the 320px max. The card's height is then measured at its real width, so the above / below choice is right.
  - **Steps with a target:** replace `offset` / `flip` / `shift` with a middleware that calls `computeFullWidthPlacement` with the boundary's rect, the card's measured size (`rects.floating`) and the target's rect (adjusted by the step's `ringRect` when present, so the card clears what's drawn). Keep the `arrow` middleware, and set the arrow's side and offset from the result. Keep `autoUpdate`: it re-runs placement on scroll, window resize, the card's size changes (`elementResize`) and layout shifts.
  - **Steps without a target:** viewport popovers skip floating-ui today (`viewportPositionStyles`). Ignore the step's `position`; call `computeFullWidthPlacement(null, ...)` with the card measured at full width; apply the resulting fixed `top`, `left` and `width`; render no arrow. Keep it updated with `autoUpdate(boundary, card, update)`, using the boundary as the reference element. That covers scrolling in any of the boundary's scrolling ancestors (not just the window), window resize, the card's size changes, and layout shifts. Clean it up on unmount.
  - **Boundary size changes:** `autoUpdate` doesn't watch the boundary's size for steps with a target. Add a `ResizeObserver` on the boundary that recomputes the width and calls floating-ui's `update()`. Clean it up on unmount.
  - **Both:** dragging is off in this layout.
  - If floating-ui fights the custom placement for steps with a target, positioning from the function's result directly (as for steps without one) is acceptable; record why in the PR.
- `src/warnings.ts`: a one-time warning when `boundary` is missing or returns null; fall back to the default layout.
- `demo/sections/datagoat-tour.tsx`: a "Full-width card" toggle. Check below, above and pinned (the tall control), and the targetless step, at 360px, 390px and 440px column widths and with a centered column in a wide window.

**Estimated diff size**: ~80 lines.

**Tests** (`popover.test.tsx` / `engine.test.tsx`, with the `jsdom-anchor.ts` stubs): full width applies the boundary's width and the chosen side; the width is set before the first placement (the middleware sees the full-width height); a later change in the card's height re-runs placement and can switch below to above; a targetless step in a full-width engine is centered in the boundary with no arrow and re-centers when a scrolling ancestor of the boundary scrolls, while the default layout still uses its `position`; the default layout is untouched; a missing boundary warns once and falls back; a boundary resize changes the card's width. Real geometry is checked in the demo.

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
  - `transition` on `top`, `left`, `width`, `height` and `border-radius` from `--coachmarks-spotlight-transition` (default `0.42s cubic-bezier(0.4, 0, 0.2, 1)`);
  - no transition under the reduced-motion class.

**Estimated diff size**: ~60 lines.

**Tests** (`outline-ring.test.tsx`, `engine.test.tsx`): `spotlight: true` with `showOutlineRing: false` still draws the spotlight and no plain rings; a tour that goes target → no target → target shows no spotlight on the middle step, then a new spotlight on the third (no error, no stale element); the class, padding and radius only with the option; `ringRect` honored (spotlight and plain ring); one spotlight in a group step; the reduced-motion class; default rings unchanged. Whether the spotlight really glides is a demo check. If the ring turns out to remount between steps, stop and discuss before changing how it's keyed.

#### Page blocking

**Summary**: With `blockPage`, make everything outside the library's container `inert` while a tour is open.

**Files affected**:
- `src/page-block.ts` (new): `blockPage(container)` sets `inert` on each child of `document.body` except `container` that isn't already inert, and returns a release function that clears only those. While blocked, a `MutationObserver` on `document.body` (`childList` only) makes newly added children inert too (except `container`), and records them so release clears them as well. Release disconnects the observer.
- `src/engine.tsx`:
  - **Start:** block when the first step is shown. A second `drive()` / `highlight()` on the same engine must not stack a second block.
  - **End:** release only in `destroy()`, which every finished tour goes through (Done calls `destroy()` from `moveNext()`). Close, Escape and anchor loss only call `onCancelRequested`; the popover stays up until the consumer calls `destroy()`, so the page stays blocked until then. Document this in the README.
  - **Order:** in `destroy()`, release the block **before** the existing focus restore (the `preAnchor.focus()` / focus-target logic), so focus doesn't fail on an element that is still `inert`.
- `src/popover.tsx`: `aria-modal="true"` on the primary popover when `blockPage` is on; `"false"` otherwise (unchanged).

**Estimated diff size**: ~60 lines.

**Tests** (`page-block.test.ts`, `engine.test.tsx`, `popover.test.tsx`):
- `inert` on siblings, not on the container; already-inert elements left alone on release.
- A child added to `<body>` while blocked becomes inert and is released with the rest; the observer is disconnected after release.
- Done releases. `destroy()` releases.
- A consumer that does **not** destroy after `onCancelRequested` (close, Escape) keeps the page blocked while the popover is up; destroying later releases.
- After `destroy()`, focus lands on the restored element (it isn't inert at that moment).
- Repeated `drive()` doesn't stack.
- `aria-modal` follows the option.
- The default sets nothing.

#### Perch

**Summary**: With `spotlight` and `perch` set, render the app's node in a strip along the spotlight's top edge that moves with it.

**Files affected**:
- `src/outline-ring.tsx` (or a small `src/perch.tsx`): render `<div class="coachmarks-spotlight-perch" aria-hidden="true">` in the library's container, positioned from the spotlight's numbers: `top` = spotlight top; `left` = spotlight left + radius; `width` = max(0, spotlight width - 2 x radius). It uses the same transition and reduced-motion handling, renders `opts.perch` inside, and sets `--coachmarks-perch-width` in px.
- `src/styles/base.css`: zero height, `overflow: visible`, content centered and bottom-aligned on the line; z-index between the spotlight and the popover, derived from `--coachmarks-z-index` the way the ring's is.

**Estimated diff size**: ~50 lines.

**Tests**: no perch without the spotlight or without `perch`; no perch on a step without a target; position and width follow the spotlight (stubbed rects); `aria-hidden`; the content renders.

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
- `tests/smoke.test.ts`: import `@concord-consortium/coachmarks/styles/datagoat`; run `npm run test:smoke`.
- Bump to `0.0.1-pre.14` in its own `chore: bump version to 0.0.1-pre.14 [DGT-106]` commit.

**Review checkpoint 4:** the staged changes and the datagoat check results. Then the PR. The PR description lists each option (all off by default), links the demo section, raises the Open Questions from [requirements.md](requirements.md), and notes that a person publishes `0.0.1-pre.14` after merge for DGT-107.
