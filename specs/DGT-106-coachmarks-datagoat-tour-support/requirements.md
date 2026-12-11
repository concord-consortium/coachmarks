# Coachmarks: DataGOAT Tour Support

**Jira**: https://concord-consortium.atlassian.net/browse/DGT-106 (blocks DGT-107, the DataGOAT guided tours that consume these features)
**Repo**: https://github.com/concord-consortium/coachmarks
**Consumer**: `concord-consortium/datagoat` (DGT-107 guided tours; DGT-108 animated goat)
**Design reference**: DataGOAT prototype, `concord-consortium/demos`, branch `datagoat`, commit [`28fbef7`](https://github.com/concord-consortium/demos/blob/28fbef71cab7dbe07735148803c352dd49c0d1ca/index.html), `index.html`
**Implementation Spec**: [implementation.md](implementation.md)
**Status**: **In Development**

## Overview

Opt-in additions to `@concord-consortium/coachmarks` so DataGOAT's onboarding tours can match its prototype:

1. a **DataGOAT theme**;
2. a **full-width tour card** placed below (or above) the highlighted control;
3. **dot progress**, with "Step X of Y" kept for screen readers;
4. **Previous on the first step**, handed back to the app;
5. **page dimming** with a highlight that moves smoothly between steps;
6. **blocking the page** behind the tour;
7. a **perch** on the highlight's top edge where the app can place its own element (DataGOAT's goat);
8. **app-controlled scrolling** to each step's target.

Every feature is off by default. Existing Hazbot and CODAP tours must look and behave exactly as before.

## Project Owner Overview

DataGOAT is adding short guided tours to help student athletes learn the app. Tapping "More" on a screen's help card starts a tour. The page dims, one control at a time is highlighted with a short explanation, and the DataGOAT goat stands on top of the highlight. Rather than building a tour system from scratch, DataGOAT will use Concord's shared coachmarks library, which already powers tours in Hazbot and CODAP. The library needs a few additions to match the DataGOAT design. They are built as general, optional features, so other apps can use them and nothing changes for the apps that use the library today.

## Background

Current library surface (verified against `main` at `ace70bc`, version `0.0.1-pre.13`):

- `createCoachmarksEngine(opts)` appends a container (`data-testid="coachmarks-root"`) to `document.body` and renders into it with its own React root ([src/engine.tsx](../../src/engine.tsx)).
- `Root` renders `OutlineRings` and one `Popover` per popover in the step, keyed by index (and shape). So the primary popover's element and its outline-ring element persist from step to step within a tour ([src/root.tsx](../../src/root.tsx), [src/outline-ring.tsx](../../src/outline-ring.tsx)).
- Anchored popovers are positioned by floating-ui (`offset`, `flip`, `shift({ padding: 8 })`, `arrow({ padding: 4 })`), with a 320px default max width and an optional per-step `popover.width` ([src/popover.tsx](../../src/popover.tsx)).
- The popover is `role="dialog"` with `aria-modal="false"` by design (see the Biome comment in `popover.tsx`).
- Progress renders as text via `renderProgressText(progressText, current, total)` when `showProgress` is on.
- Previous is never shown on the first step (`showPrev = ... && !isFirst && !actionGated`), and ArrowLeft on the first step does nothing.
- The outline ring copies the target's corner radii, sits outside the target by `--coachmarks-ring-width`, and follows it with `autoUpdate`. There is no dimming.
- The only avatar is `showAvatar`, a CSS-painted Hazbot badge inside the popover.
- Themes: `base.css` (always), `hazbot.css`, `codap.css`, exported as `./styles/hazbot` and `./styles/codap`.

The prototype's tour: card and spotlight CSS at `index.html` ~1444-1521 (`.coach-tour-spot`, `.coach-tour-goat`, `.coach-tour-card`, `.ct-*`). Placement and spotlight geometry are in `position()`, ~10046-10131; Back-to-card in `backToCard()`, ~10422-10446.

## Requirements

### 1. DataGOAT theme

- A new stylesheet, exported as `@concord-consortium/coachmarks/styles/datagoat`, makes tour popups match the prototype's tour card: dark fill `#141A22`, 1.5px border `#8A5C64`, 4px brand-red (`#D11E32`) left edge, 12px radius, uppercase condensed title, outlined Back button, filled red Next / Done button, a ✕ close button, and a matching arrow.
- It styles the dot progress (Requirement 3) and the spotlight (Requirement 5): a 2px brand-red outline and a 35% near-black dim.
- It must not bundle fonts. Font families come from CSS variables that default to `inherit`, so the host app supplies its own (DataGOAT already loads Barlow and Barlow Condensed).

### 2. Full-width card placement

An opt-in layout, measured against a host-supplied boundary element (DataGOAT passes its scrolling app column):

- The card spans the boundary's width minus a 12px inset on each side.
- It goes **below** the target (14px gap) when it fits. Otherwise it goes **above**, but never above the boundary's top plus 10px.
- For a target too tall to fit alongside the card, the card is pinned at the boundary's top plus 10px, and the highlight may run off the bottom.
- The arrow points at the target's center, kept at least 12px from the card's corners.
- A step with no target is centered in the boundary with no arrow.
- The above / below / pinned choice uses the card's height at its full width, not at the default 320px. It's recomputed whenever the card's size changes (for example, longer text on the next step, or a narrower window).
- The card follows scrolling and resizing, including a change in the boundary's size alone (for example, a resized pane in an unchanged window). Dragging is off in this layout.
- The card stays inside the boundary, even when its target scrolls out of view: it stops at the boundary's top plus 10px or its bottom minus 12px, so its buttons stay usable. This also holds for a centered card on a step with no target. A card taller than the boundary keeps its top in view.
- **Moving between steps, the card slides** from where it was to where the next step puts it (prototype: `.coach-tour-card`, `transition: top 0.28s`). This includes moving to and from a step with no target. The card is never shown at a stale or off-screen position:
  - It moves only once the page has finished scrolling the next target into view, so it slides straight to the right place. Until then it stays where it was, showing the next step's content. (When the app's scroll says what it will do, the card moves at once instead; see Requirement 8.)
  - The first step's card appears in place, with no slide. It stays hidden until it's placed.
  - Following scrolling and resizing within a step is immediate, not a slide. So is `refresh()`: the wait for the scroll applies only on step entry. A scroll or resize that moves the card while it's still sliding ends the slide, and the card jumps to its target.
  - No slide under `prefers-reduced-motion` or `animate: false`; the card jumps to its new place once the scroll ends.
- Only the primary popover uses this layout. Companion popovers in a group step keep the default placement.
- Without this option, placement is unchanged. A missing boundary falls back to the default layout with a one-time warning.

### 3. Dot progress

- An opt-in progress style shows one dot per step, with the current step highlighted, instead of the "X of Y" text.
- The dots are hidden from assistive technology. Next to them, visually hidden text built from `progressText` keeps the step announced (DataGOAT uses "Step {{current}} of {{total}}").
- Dots aren't interactive.

### 4. Previous on the first step

- An opt-in setting shows Previous on step 1.
- Pressing it, or ArrowLeft on step 1 when keyboard control is on, calls a new callback and does nothing else. DataGOAT uses this to close the tour and return to its help card.
- Action-gated tours ignore this setting; they never show Previous. A one-off `highlight()` ignores it too: it has no tour to leave.

### 5. Spotlight (page dimming)

- An opt-in setting turns the primary popover's outline ring into a spotlight. It sits 6px outside the target with a 10px radius (both configurable), and dims everything outside it.
- The dim covers the whole browser window. (The prototype dims only the app column; the DataGOAT team accepted the full-window dim.)
- The spotlight moves and resizes smoothly from step to step (prototype: 0.42s), with no animation under `prefers-reduced-motion`.
- A step can adjust the highlighted rectangle and its radius through an optional per-step function. This works for the plain outline ring too. DataGOAT uses it for pill-shaped controls and edge adjustments, so the library doesn't need to know each case.
- Only the primary popover gets a spotlight in a group step.
- The spotlight is its own feature: it is drawn even when `showOutlineRing` is `false`. `showOutlineRing` keeps governing the plain outline rings.
- A step with no target has no spotlight and no dim, as in the prototype. The page stays blocked if Requirement 6 is on. The next step with a target shows its spotlight in place; it can't glide from a target that wasn't there.

### 6. Blocking the page

- An opt-in setting makes the rest of the page unusable while a tour is open: no clicks, no keyboard focus, and hidden from assistive technology. This is done with `inert` on the page content outside the library's container.
- The page is blocked from the moment the first step is shown until the engine is destroyed. A close, Escape or lost anchor only requests a cancel (`onCancelRequested`); the popover is still on screen until the consumer calls `destroy()`, so the page stays blocked until then. Finishing the tour (Done) destroys the engine, so it unblocks.
- Two engines that both block the page share one block: neither blocks the other's popovers, and the page stays blocked until the last of them is destroyed.
- Unblocking happens before the engine restores focus to the page, so that focus move can't land on an element that is still `inert`.
- If another engine still blocks the page, the page stays `inert`, so focus can't return to it. Destroying an engine that has focus then moves focus to the other tour's popover instead (the most recently opened one), and the page is left alone.
- Elements added to `<body>` while the page is blocked (another portal, a toast) are blocked too, and released with the rest.
- Elements that were already `inert` before the tour are left alone.
- While the page is blocked, the popover is announced as a modal dialog (`aria-modal="true"`), since that's now true. Otherwise `aria-modal` stays `"false"`.
- A group step shows several popovers, and marking one of them modal would tell assistive technology that the others are out of reach while they are still usable. So `aria-modal="true"` is set only when the step shows a single popover; a group step keeps `"false"` on every popover, and `inert` still hides the page. For the same reason, when two engines that block the page are open at once (both stay usable), neither is marked modal; the one left open becomes modal again when the other is destroyed.
- While the page is blocked, focus is inside the tour. When a step starts and focus isn't already in one of its popovers, it moves into the popover, also under `initialFocus: "none"` (which then acts like `"popover"`); `"first-button"` keeps focusing the first button, and falls back to the popover when no button is shown and enabled. Otherwise focus could be left on `<body>`, outside the dialog, once the element that had it becomes inert. Action-gated tours keep their own focus rule (and shouldn't use `blockPage`). When two tours block the page at once, focus in either one counts as inside: neither tour takes it from the other.
- Tab past the tour's last button can leave for the browser's toolbar, as with a native modal dialog, and Tab from there comes back into the tour. The tour's buttons must stay in the Tab order when focus leaves it: they are the only things on the page Tab can reach.
- That holds when a companion popover is removed from a group step, whether closed or dropped because its target disappeared: if focus was in it, focus moves to the primary popover instead of falling to `<body>`. This includes a step change that drops the companion that had focus.
- Off by default: Hazbot's action-gated tours need the page to stay clickable.

### 7. Perch

- With the spotlight on, an app can supply an element (a React node) that sits on the spotlight's top edge and moves with it from step to step.
- The perch runs along the straight part of the top edge, inside the rounded corners. The element is centered and bottom-aligned on the line by default.
- The corners are taken as the browser draws them: a radius too large for the highlight (for example `radius: 999` for a pill) is scaled down first, as CSS does, so the perch stays centered.
- The perch's width is exposed as a CSS variable, so the app can move its element along the edge. DataGOAT's goat walks.
- The perch is drawn **over** the card where they overlap (when the card is above the target, its arrow meets the spotlight's top edge), as in the prototype. It never blocks clicks: the card's buttons under it stay usable.
- The perch is decorative (`aria-hidden`), and nothing in it can take focus, clicks or keyboard input (`inert`), whatever the app puts there.
- It renders in the library's own React root, so its content can't depend on the host app's React context. The README must say so.

### 8. App-controlled scrolling

Added after the first seven were built, for DGT-107.

- An opt-in setting lets the app scroll each step's target into view itself, in place of the library's "just enough to be visible" scroll. DataGOAT puts each target about a third of the way down its scrolling column, and puts a tall target's first line just below the card, as the prototype does (`scrollDeltaFor`, `index.html` ~9990-10037).
- The app is told whether to animate (not when `smoothScroll` is off or the user prefers reduced motion) and can read the card's element to allow for its height.
- The app's function is called once per step with a target, for the primary popover's target, never on `refresh()`, and not again when the reduced-motion setting changes during the step (the next step uses the new setting). The card's element is in the page, with the step's content, when it is called, including on the first step.
- **One motion between steps** (full width). The app's function can say what its scroll is about to do: how far the target will move up the screen, and how long the scroll takes. Then, as in the prototype (`position(instant, scrollDelta)` and `jumpToStep`, `index.html` ~10046 and ~10278), the spotlight, the perch and the card start toward where the target will be in the same frame as the scroll, and all finish together:
  - The library measures the target just before calling the app's function, and places the spotlight and the card from that rect moved up by the distance. There is no wait for the scroll to end.
  - Until the scroll and the glides have ended, a scroll, resize or `refresh()` doesn't move them. Then they follow the target again; if the prediction was off, they move to the measured place at once, with no glide.
  - With the default durations (spotlight 0.42s, card 0.28s, both `cubic-bezier(0.4, 0, 0.2, 1)`, as in the prototype), the app's scroll should take 420ms.
  - Under `prefers-reduced-motion` or `animate: false`, nothing glides, as before.
  - When the app's function says nothing, or in the default layout, the behavior is unchanged.
- In a group step, companion popovers aren't scrolled into view when the setting is on: the app scrolls to the step's main target only. Without the setting, every popover with a target scrolls into view, as before.
- Without the setting, scrolling is unchanged.

### 9. Entrance

Added for DGT-107.

- An opt-in setting, for the full-width layout, makes a tour's first step fade in and rise into place, as in the prototype (`.coach-tour.on.intro` and `tourIntro`, `index.html` ~1444-1445; `start()`, ~10388-10396). The card, the spotlight, its dim and the perch move as one piece: from transparent and 12px below their place to opaque and in place, over 0.42s with `cubic-bezier(0.2, 0, 0.2, 1)`.
- It runs when `drive()` starts a tour. The card and the spotlight stay hidden until the card is placed, then they all start in the same frame. The first step doesn't glide or slide in.
- If the user moves to the next step during the entrance, the fade goes on while the spotlight, the perch and the card move to the next step as usual.
- If the app moves to another step before the first card is placed (`drive()` then `moveTo()` at once), the entrance runs on the step that is placed first.
- Later steps, `highlight()`, `prefers-reduced-motion` and `animate: false` show no entrance (prototype, ~1482). The first step then just appears, as before.
- The app turns it on or off for each engine. DataGOAT turns it on when the tour starts from the coach card's "More" button, and off when a paused tour resumes (the prototype's `fadeUp` flag).
- The popover keeps its role and gets focus as before during the entrance.
- The duration, easing and distance are CSS variables in `base.css`, with the prototype's values as defaults.
- Other layouts ignore the setting: they place the card with a CSS `transform`, which the rise would fight.

### Cross-cutting

- **Back-compatibility:** with none of the new options set, rendering, DOM, classes, callbacks and timing are unchanged, and the existing test suite passes without edits to existing assertions.
- **Demo:** each feature can be tried in the demo app, alone and together, in a DataGOAT-themed section.
- **Docs:** the README documents each option, the theme, and the CSS variables it reads.
- **Release:** a new pre-release version is published (by a person) for DGT-107 to pin.

## Open Questions

- **Option names.** The implementation spec proposes names (`progressStyle`, `showPreviousOnFirstStep`, `onPreviousFromFirstStep`, `layout`, `boundary`, `fullWidth`, `spotlight`, `ringRect`, `blockPage`, `perch`, `scrollToTarget`, `entrance`). Confirm or rename during review.
- **`aria-modal="true"` under `blockPage`.** This departs from the library's deliberate `aria-modal="false"`, but only when the page really is blocked, the step shows a single popover, and no other blocking engine is open. Confirm.
- **`initialFocus: "none"` under `blockPage`.** It acts like `"popover"`, because a modal tour must hold focus. Confirm that's acceptable for any app that sets both.
- **An engine without `blockPage` during a blocked tour.** Its popover is made inert with the rest of the page, as Requirement 6 asks (elements added to `<body>` are blocked too). That would matter if DataGOAT ever shows a plain `highlight()` while a tour is open.
- **Perch slot vs. a geometry callback.** The spec builds a slot the library positions. The alternative is a callback such as `onSpotlightChange(rect)` that lets the app position its own element: more flexible, but every app then handles timing and z-index itself. Confirm the slot.

## Technical Notes

- **Dev/validation workflow** (same as WM-17):
  1. Build and validate in the demo app (`npm run demo`), one demo toggle or section per feature.
  2. `yalc` the build into datagoat (on a throwaway branch) to check it with React 19 and the real app layout.
  3. A person runs `npm publish`.
  - Tests: `npm test`; lint and types: `npm run check`; exports map: `npm run test:smoke`.
- Behavior lives in TypeScript and `base.css`. DataGOAT colors and fonts live only in `styles/datagoat.css`.

## Out of Scope

- DataGOAT's tours, step content, scrolling, and per-step highlight tweaks (DGT-107, in datagoat).
- The goat and its animation (DGT-108, in datagoat). The library only provides the perch.
- Dimming limited to a container instead of the whole window.
- Changes to the Hazbot or CODAP themes.
