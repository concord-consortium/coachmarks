# @concord-consortium/coachmarks

Shared popover/pointer library for tour-style coachmarks across Concord Consortium apps.

## Install

```sh
npm install @concord-consortium/coachmarks @floating-ui/react
```

Peer dependencies:

- `react` >= 18
- `react-dom` >= 18
- `@floating-ui/react` ^0.27

TypeScript types ship with the package — no separate `@types` install needed.

## Quick start

Import the engine and a theme stylesheet, then drive it imperatively. The structural CSS
ships with the engine via a side-effect import; the theme stylesheet is opt-in.

```ts
import { createCoachmarksEngine } from "@concord-consortium/coachmarks";
import "@concord-consortium/coachmarks/styles/hazbot";

const engine = createCoachmarksEngine({
  onCancelRequested: () => engine.destroy(),
});

// Anchored single-step popover
const button = document.querySelector<HTMLButtonElement>("#start")!;
engine.highlight({
  element: button,
  popover: { title: "Start here", description: "Click to begin." },
});

// No-anchor viewport-positioned cue
engine.highlight({
  popover: {
    position: "top-center",
    title: "Scroll up",
    description: "There's more above.",
  },
});
```

## Multi-step tours

Pass an array of step specs to `engine.drive()`. Each step shows one popover (or, with
`PopoverGroup`, multiple popovers) sequentially.

```ts
engine.drive([
  {
    element: hazbotMascot,
    popover: { title: "Meet Hazbot", description: "I'll guide you." },
  },
  {
    element: setupButton,
    popover: { title: "Set up your simulation", description: "Click Setup." },
  },
]);
```

Customize button labels and progress text:

```ts
const engine = createCoachmarksEngine({
  showProgress: true,
  progressText: "Step {{current}} of {{total}}",
  nextBtnText: "Show me",
  doneBtnText: "Okay",
  showButtons: ["next"], // hide the previous and close buttons
});
```

## Multiple popovers per step

A single step can render multiple popovers simultaneously via the `PopoverGroup` shape.
The first entry, `popovers[0]`, is the *primary* — it owns the step's Next/Previous/Done
navigation and is the default focus target. Companions render alongside, each with
independent positioning, drag state, and close button.

```ts
import {
  createCoachmarksEngine,
  type PopoverGroup,
} from "@concord-consortium/coachmarks";

const group: PopoverGroup = {
  popovers: [
    {
      element: hazbotMascot,
      popover: {
        title: "Run your model first",
        description: "I will analyze your model after you run it!",
      },
    },
    {
      popover: {
        position: "top-center",
        title: "Scroll up!",
      },
    },
  ],
  dismissBehavior: "individual",
};

engine.highlight(group);

// Consumer-side scroll handler dismisses just the "Scroll up!" companion.
window.addEventListener("scroll", () => {
  if (window.scrollY < 100) engine.dismissPopover(1);
});
```

`dismissBehavior` controls per-popover close-button semantics:

- `"individual"` (default): each close button dismisses only that popover.
  - Companion close → `onPopoverDismissed(idx, step)` fires; the step stays active.
  - Primary close → `onPopoverDismissed(0, step)` then `onCancelRequested` fires.
- `"group"`: any close button cancels the entire step (today's single-popover
  Close behavior). `onPopoverDismissed` does not fire.

`onHighlightStarted` and `onDeselected` fire **once per step entry**, not once per popover.

## Recommended React wrapper pattern

For state-driven visibility (refusal bubbles, conditional cues), wrap the engine in a hook:

```tsx
import { useEffect, useRef } from "react";
import {
  createCoachmarksEngine,
  type EngineHandle,
} from "@concord-consortium/coachmarks";

export function useCoachmark(
  visible: boolean,
  target: HTMLElement | null,
  popover: { title?: string; description?: string },
) {
  const engineRef = useRef<EngineHandle | null>(null);
  useEffect(() => {
    if (!visible || !target) return;
    const engine = createCoachmarksEngine({
      onCancelRequested: () => engine.destroy(),
      onDestroyed: () => {
        engineRef.current = null;
      },
    });
    engine.highlight({ element: target, popover });
    engineRef.current = engine;
    return () => {
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, [visible, target, popover.title, popover.description]);
}
```

## Full-width tours with a spotlight

Several opt-in options together give a tour like DataGOAT's: a full-width card below or
above each target, dot progress, a spotlight that dims the page, a blocked page behind
the tour, and an app element standing on the spotlight. Each option is off by default and
works on its own.

```tsx
import { createCoachmarksEngine } from "@concord-consortium/coachmarks";
import "@concord-consortium/coachmarks/styles/datagoat";

const engine = createCoachmarksEngine({
  showProgress: true,
  progressStyle: "dots",
  progressText: "Step {{current}} of {{total}}", // read to screen readers
  prevBtnText: "Back",
  showPreviousOnFirstStep: true,
  onPreviousFromFirstStep: () => {
    engine.destroy();
    showHelpCard();
  },
  layout: "full-width",
  boundary: () => document.getElementById("main-content"),
  spotlight: true,
  blockPage: true,
  perch: <Goat />,
  entrance: true,
  onCancelRequested: () => engine.destroy(),
});

engine.drive([
  { element: menuButton, popover: { title: "Menu", description: "…" } },
  {
    element: logButton,
    // A pill-shaped control: round the highlight to match it.
    ringRect: (r) => ({ top: r.top, left: r.left, width: r.width, height: r.height, radius: r.height / 2 }),
    popover: { title: "Log a practice", description: "…" },
  },
  { popover: { position: "center", title: "Your stats", description: "…" } },
]);
```

- **Dot progress** (`progressStyle: "dots"`): one dot per step, the current one
  highlighted, instead of the "X of Y" text. The dots are hidden from assistive
  technology; visually hidden `progressText` next to them keeps the step announced.
- **Previous on the first step** (`showPreviousOnFirstStep`): Previous shows on step 1.
  There, Previous (and ArrowLeft) calls `onPreviousFromFirstStep` and nothing else; the
  app decides what to do. Action-gated tours ignore it.
- **Full-width card** (`layout: "full-width"`, `boundary`, `fullWidth`): the primary
  popover spans the boundary element minus `inset` on each side. It goes below its target
  (`gap` away) when it fits, otherwise above it, but never higher than the boundary's top
  plus `topPadding`; a target too tall to fit alongside the card pins the card there. A
  step with no target is centered in the boundary with no arrow. The card follows
  scrolling and resizing, but stays inside the boundary when its target scrolls out of
  it, so its buttons stay usable. It slides from step to step once the next target has scrolled
  into view, or, when `scrollToTarget` returns the scroll it will do, at the same time as
  that scroll. Dragging is off. If `boundary` is missing or returns null, the tour uses the
  default layout and warns once. Companion popovers keep the default layout. If the
  boundary contains a sticky heading, set `topPadding` to keep the card below it.
- **Spotlight** (`spotlight`): the primary popover's outline ring becomes a spotlight,
  `padding` px outside the target with a `radius` px corner, dimming the whole window
  around it. It glides between steps. It's drawn even with `showOutlineRing: false`. A
  step with no target has no spotlight and no dim.
- **Entrance** (`entrance`, full-width layout only): when `drive()` starts the tour, the
  first card and the spotlight (with its dim and perch) fade in and rise into place
  together. They stay hidden until the card is placed, then all of them start in the same
  frame, with the classes `coachmarks-popover--entering` (the card) and
  `coachmarks-outline-ring--entering` (the spotlight and the perch). The classes are
  removed when the card's animation ends. If `moveTo()` is called before the first card
  is placed (`drive(steps)` then `moveTo(i)` at once), the entrance runs on that step.
  Later steps, `highlight()`, `prefers-reduced-motion: reduce` and `animate: false` show
  no entrance; the first step then just appears. To skip it for one tour (for example,
  when a paused tour resumes), make that engine with `entrance: false`.
- **`ringRect`** (per step): receives the measured highlight (the spotlight's padded
  rect, or the plain ring's outset rect) and returns the rect and optional `radius` to
  draw. The full-width card keeps clear of it.
- **Blocking the page** (`blockPage`): from the first step until `destroy()`, every
  child of `<body>` except the library's container is `inert`, including elements added
  later; elements that were already inert are left alone. Close, Escape and a lost anchor
  only call `onCancelRequested`, so the page stays blocked until you call `destroy()`.
  Done destroys the engine, so it unblocks. While blocked, a step that shows a single
  popover has `aria-modal="true"` (a group step keeps `"false"`, so its companions stay
  reachable, and so do two blocking engines open at once), and focus is kept inside
  the tour: when a step starts and focus isn't already in it, it moves into the
  popover, so `initialFocus: "none"` acts like `"popover"`, and `"first-button"` falls
  back to the popover when no button is usable; and when a companion popover that has
  focus is removed, focus moves to the primary popover. Two engines that both block the
  page share one block, which ends when the last of them is destroyed; destroying one
  that has focus moves focus to the other's popover, since the page is still blocked.
  Tab past the last button leaves for the browser's toolbar, as with a native modal
  dialog, and comes back to the tour's first button. Leave it off for action-gated
  tours, whose steps need the page.
- **Your own scrolling** (`scrollToTarget`): the library scrolls each step's target into
  view with `scrollIntoView({ block: "nearest" })`. Pass `scrollToTarget(el, { smooth,
  getPopover, canDelay })` to do it yourself instead, for example to put the target a third of the
  way down a scrolling column. It's called once per anchored step entry, for the primary
  popover's target. In a group step, companion popovers are **not** scrolled into view
  when this is set; without it, each popover's target is. `smooth` is
  false when `smoothScroll` is false or the user prefers reduced motion. `getPopover()`
  returns the primary popover element, already showing the step's content, so you can
  allow for the card's height.

  With `layout: "full-width"`, return `{ distance, duration }` to say what your scroll will
  do: `distance` is how far the target will move up the screen in px (negative for down; 0
  for a target the scroll doesn't move, such as one in sticky chrome), and `duration` is how
  long the scroll takes in ms (0 for an instant scroll). Measure the distance before you
  scroll. The spotlight, the perch and the card then move to where the target will be in
  the same frame, alongside your scroll, and don't follow the target until the scroll and
  their own glides have ended. Then they are measured once and corrected, with no glide, if
  the prediction was off. For the three to finish together, give the scroll the
  spotlight's duration (`--coachmarks-spotlight-duration`, 0.42s by default).

  The card and the spotlight each start to follow the target again when their own motion
  ends. If the spotlight's glide is longer than your scroll, the card starts first: until
  the glide ends, a scroll or `refresh()` moves the card but not the spotlight, and a
  wrong prediction is corrected on the card first. Keep `duration` at least as long as
  `--coachmarks-spotlight-duration` and `--coachmarks-card-slide-duration` to avoid this.

  ```ts
  scrollToTarget: (el, { smooth }) => {
    const distance = howFarToScroll(el); // px; positive scrolls the content up
    scrollColumnBy(distance, smooth ? 420 : 0);
    return { distance, duration: smooth ? 420 : 0 };
  },
  ```

  Add `delay` (ms) to hold the spotlight, its perch and the card where the previous step
  left them for that long, then start them together. DataGOAT uses it to let its goat
  crouch before it jumps to the next target. The card shows the new step's content at
  once. `distance` and `duration` mean what they mean without a delay.

  - The library delays only its own spotlight, perch and card. **Your scroll is yours to
    time:** measure the distance when `scrollToTarget` is called, then start the scroll
    after the same delay, with your own timer. The two start at about the same moment, not
    in a guaranteed same frame.
  - **Cancel your pending or running scroll yourself** when the step changes or the tour
    ends: in `onDeselected` (it fires whenever a step is left, including for a step with no
    target, which makes no `scrollToTarget` call), on your next `scrollToTarget` call, and
    in `onDestroyed`. If the tour leaves a step and comes back to it in one call
    (`moveNext(); movePrevious();`), `scrollToTarget` is called again for it.
  - **Check `canDelay`.** It's false on a tour's first step (the first card placed since
    `drive()` or `highlight()`), in `highlight()`, and in other layouts, where there is no
    previous position to hold. A `delay` is ignored then, so don't return one, and start
    your scroll right away.
  - It's ignored when it isn't a finite number above 0, and capped at 2000. The library
    honors it under `prefers-reduced-motion` and `animate: false`; whether to ask for one
    then is up to you (`smooth` is false under reduced motion).
  - A new step during the delay drops the pending start; that step's own result decides
    what happens next. `onHighlightStarted` fires after the delay, once the card is placed.

  ```ts
  let pending = 0;
  const cancelScroll = () => window.clearTimeout(pending); // and stop a running scroll
  // engine options:
  onDeselected: cancelScroll,
  onDestroyed: cancelScroll,
  scrollToTarget: (el, { smooth, canDelay }) => {
    cancelScroll();
    const distance = howFarToScroll(el);
    const delay = smooth && canDelay ? 300 : 0;
    pending = window.setTimeout(() => scrollColumnBy(distance, smooth ? 420 : 0), delay);
    return { distance, duration: smooth ? 420 : 0, ...(delay ? { delay } : {}) };
  },
  ```

  Return nothing, and the full-width card instead waits for the target to stop moving, up
  to 1 second, before it is placed, so finish the scroll within that time. Other layouts
  ignore the return value.
- **Perch** (`perch`, with `spotlight`): your element stands on the spotlight's top edge,
  centered along its straight part, and moves with it. It is drawn over the card where
  they overlap, and is `inert` and `aria-hidden`: nothing in it can take focus, clicks or
  keyboard input. `--coachmarks-perch-width`
  holds the width of the straight part (px), so your element can move along it. The perch
  renders in the library's own React root, so its content can't use your app's React
  context (providers, themes, stores); pass it everything it needs as props.

## Theming

Choose exactly one theme by importing its stylesheet:

```ts
import "@concord-consortium/coachmarks/styles/hazbot"; // or .../styles/codap, .../styles/datagoat
```

Each theme is also exported with a `.css` suffix (e.g. `.../styles/datagoat.css`). Use that
form if your TypeScript config sets `noUncheckedSideEffectImports`: your bundler's `*.css`
type declaration (e.g. Vite's) then covers the import.

Themes set CSS custom properties on `:root`. Override them in your own stylesheet to
customize colors:

```css
:root {
  --coachmarks-popover-bg: #fff;
  --coachmarks-popover-border: #0050c4;
  --coachmarks-ring-color: #0050c4;
  --coachmarks-focus-color: #0050c4;
}
```

Other useful variables:

- `--coachmarks-z-index` (default `10001`) — host apps with their own stacking
  contexts can override at `:root`, `html`, or `body`. (The library portals popovers
  under `document.body`, so deeper-ancestor overrides don't apply.) The outline ring and
  spotlight sit one below it; the perch sits one above it.
- `--coachmarks-spotlight-dim` (default `rgba(0, 0, 0, 0.35)`) — the dim outside the
  spotlight.
- `--coachmarks-spotlight-duration` / `--coachmarks-spotlight-easing` (default `0.42s` /
  `cubic-bezier(0.4, 0, 0.2, 1)`) — the spotlight's (and perch's) glide between steps.
- `--coachmarks-card-slide-duration` / `--coachmarks-card-slide-easing` (default `0.28s`
  / `cubic-bezier(0.4, 0, 0.2, 1)`) — the full-width card's slide between steps.
- `--coachmarks-entrance-duration` / `--coachmarks-entrance-easing` /
  `--coachmarks-entrance-offset` (default `0.42s` / `cubic-bezier(0.2, 0, 0.2, 1)` /
  `12px`) — the `entrance` fade-in: how long it takes, its easing, and how far below
  their place the card and the spotlight start.

Durations longer than the defaults are fine: the glide, the slide and the entrance run to
the end. None
of the motion runs under `prefers-reduced-motion: reduce` or `animate: false`.

### DataGOAT theme

`styles/datagoat` matches the DataGOAT prototype's tour card: a dark card with a brand-red
left edge, an uppercase condensed title, an outlined Back button and a red Next / Done
button, red dot progress, and a red spotlight. It bundles no fonts. Point its font
variables at the fonts your app already loads:

```css
:root {
  --coachmarks-font-body: Barlow, sans-serif; /* default: inherit */
  --coachmarks-font-display: "Barlow Condensed", sans-serif; /* default: inherit */
}
```

It also sets, and you can override: `--coachmarks-popover-bg`, `--coachmarks-popover-border`,
`--coachmarks-popover-text`, `--coachmarks-popover-subtext`, `--coachmarks-accent`,
`--coachmarks-accent-text`, `--coachmarks-focus-color`, `--coachmarks-ring-color`,
`--coachmarks-ring-width` and `--coachmarks-spotlight-dim`.

The arrow's size and the close icon are options, not CSS. Matching the prototype:
`arrow: { width: 20, height: 10, strokeWidth: 1.5 }`, `popoverOffset: 14`, and a stroked ✕
passed as `closeIcon` (with `className="coachmarks-popover-close-icon"`).

## Localization

Built-in defaults are English. Pass overrides for non-English locales:

| Option | Default |
|---|---|
| `prevBtnText` | `"Previous"` |
| `nextBtnText` | `"Next"` |
| `doneBtnText` | `"Done"` |
| `progressText` | `"{{current}} of {{total}}"` |
| `ariaLabel` | `"Help"` |
| `closeBtnAriaLabel` | `"Close"` |

## API reference

### `createCoachmarksEngine(args?)`

Returns an `EngineHandle`. All options are optional.

#### Behavior

- `showButtons?: ("next" | "previous" | "close")[]` — which buttons render. Default all three.
- `disableButtons?: ("next" | "previous")[]` — which rendered buttons appear disabled.
- `showProgress?: boolean` — show the "X of Y" indicator (in tour kind only).
- `progressStyle?: "text" | "dots"` — how `showProgress` shows progress. Default `"text"`. See [Full-width tours with a spotlight](#full-width-tours-with-a-spotlight).
- `showPreviousOnFirstStep?: boolean` — show Previous on step 1, where it calls `onPreviousFromFirstStep`. Default `false`.
- `layout?: "floating" | "full-width"` — how the primary popover is placed. Default `"floating"`.
- `boundary?: () => HTMLElement | null` — the element `layout: "full-width"` measures against. Read on each step.
- `fullWidth?: { inset?, gap?, topPadding? }` — full-width spacing in px. Default `{ inset: 12, gap: 14, topPadding: 10 }`.
- `spotlight?: boolean | { padding?, radius? }` — turn the primary ring into a spotlight that dims the page. Default `false`; `true` is `{ padding: 6, radius: 10 }`.
- `blockPage?: boolean` — make the page outside the tour `inert` until `destroy()`, and keep focus inside the tour. Default `false`.
- `entrance?: boolean` — with `layout: "full-width"`, fade the first step's card and spotlight in when `drive()` starts a tour. Default `false`. See [Full-width tours with a spotlight](#full-width-tours-with-a-spotlight).
- `allowKeyboardControl?: boolean` — Arrow/Escape keyboard navigation. Default `true`. Keys pressed with Alt, Ctrl, Meta or Shift are left to the browser and the focused widget (e.g. browser Back, or word-wise caret moves).
- `allowClose?: boolean` — allow close via button or Escape. Default `true`.
- `animate?: boolean` — `false` disables popover animations.
- `smoothScroll?: boolean` — smooth `scrollIntoView`. Default `true`. Forced to `auto` under `prefers-reduced-motion: reduce`.
- `scrollToTarget?: (el, { smooth, getPopover, canDelay }) => { distance, duration, delay? } | void` — replace the step-entry scroll with your own. Called for the primary popover's target only; companion popovers in a group step aren't scrolled when it's set. With `layout: "full-width"`, return the scroll you are about to do, so the spotlight and the card move with it. Add `delay` (ms) to hold them that long first; you then start your scroll after the delay and cancel it yourself if the step changes or the tour ends. `canDelay` says whether a delay will be honored (not on a tour's first step or in `highlight()`). See [Full-width tours with a spotlight](#full-width-tours-with-a-spotlight).
- `popoverOffset?: number` — distance (px) between anchor and popover. Default `10`.
- `draggable?: boolean` — allow pointer drag on anchored popovers. Default `true`. A draggable popover sets `touch-action: none`, so a pan or pinch-zoom that starts on it drags the popover instead.

#### Look & feel

- `closeIcon?: React.ReactNode` — overrides the bundled close icon. The default icon ships with `className="coachmarks-popover-close-icon"` so theme stylesheets can target it (e.g., the `codap` theme styles its hover color through this class). When you pass a custom node, apply the same className yourself if you want theme hover/color rules to apply: `closeIcon: <CloseTileIcon className="coachmarks-popover-close-icon" />`.
- `arrow?: { path?, width?, height?, tipRadius?, strokeWidth? }` — passes through to floating-ui's `FloatingArrow`.
- `titleHeadingLevel?: 1 | 2 | 3 | 4 | 5 | 6` — title element. Default `2`.
- `perch?: React.ReactNode` — an element on the spotlight's top edge (needs `spotlight`). Renders in the library's own React root, so it can't use your app's React context.

#### Accessibility

- `ariaLabel?: string` — popover `aria-label`, used only when no `popover.title` is set. Default `"Help"`.
- `closeBtnAriaLabel?: string` — close-button accessible name. Default `"Close"`.
- `pullFocusFromIframe?: boolean` — pull focus from an active iframe to the popover so keydown listeners fire. Default `true`.
- `initialFocus?: "popover" | "first-button" | "none"` — what receives focus on step entry. Default `"popover"`. Under `"none"`:
  - each step's title and description are announced through a polite live region in the popover, except a step whose start pulled focus into the dialog, which then announces itself;
  - when a Previous unmounts the focused control (the first step hides Previous; a change of step shape remounts the popover) and the user hasn't moved focus, focus moves to Next, or to the popover when Next is not shown or is disabled.

#### Lifecycle callbacks

- `onHighlightStarted?: (el, step, ctx) => void` — fires after the popover is positioned. `el` is the primary popover's anchor (or `undefined` for viewport-positioned primaries).
- `onDeselected?: () => void` — fires once when the current step is being torn down (transition or cancel).
- `onDestroyed?: () => void` — fires on every teardown path.
- `onCancelRequested?: () => void` — fires when the user clicks Close, presses Escape, or the primary anchor is hidden mid-step.
- `onPopoverDismissed?: (popoverIndex, step) => void` — fires per individual popover close under `"individual"` mode. Does not fire under `"group"` mode or for involuntary hides.
- `onPreviousFromFirstStep?: () => void` — fires when Previous (or ArrowLeft) is pressed on step 1 under `showPreviousOnFirstStep`. The tour doesn't move.

Under `layout: "full-width"`, `onHighlightStarted` fires once the card has been placed for
the step, after any scroll into view.

### `EngineStep` discriminated union

```ts
type EngineStep = PopoverSpec | PopoverGroup;
```

An anchored step (`element` or `target`) may set `ringRect?: (rect: DOMRect) => { top, left, width, height, radius? }`
to adjust the highlighted rectangle; see [Full-width tours with a spotlight](#full-width-tours-with-a-spotlight).

`PopoverSpec` is one popover (`AnchoredPopover` or `ViewportPopover`). `PopoverGroup`
is `{ popovers: [PopoverSpec, ...], dismissBehavior?: "individual" | "group" }`.

### `EngineHandle`

```ts
interface EngineHandle {
  drive(steps: EngineStep[]): void;
  highlight(step: EngineStep): void;
  moveNext(): void;
  movePrevious(): void;
  moveTo(index: number): void;
  refresh(): void;
  destroy(): void;
  dismissPopover(index: number): void;
}
```

`moveNext` on the last step of a `drive()` sequence fires `onDestroyed` and tears the
engine down — same path as the "Done" button. `refresh()` re-runs floating-ui positioning
for every popover in the active step, and re-measures the outline rings and spotlight.
Under `layout: "full-width"`, floating-ui doesn't place the card: `refresh()` re-places it
at once instead. While a new step's card waits for its target to stop moving,
`refresh()` doesn't move it; the card is measured afresh when the wait ends.
`dismissPopover(idx)` is the imperative equivalent of clicking a popover's close button
under `"individual"` mode.

On a bare `PopoverSpec` step (not a `PopoverGroup`), `dismissPopover(0)` cancels the
step (calls `onCancelRequested`) but does **not** fire `onPopoverDismissed` — bare steps
default to `dismissBehavior: "group"`, which never fires the per-popover callback.

### `isLaidOut(el)`

```ts
function isLaidOut(el: HTMLElement): boolean;
```

The check the engine uses to decide whether a step's anchor can be shown: the element is
connected, has an offset parent (or is `position: fixed`), and has a non-zero width and
height. A step whose primary element anchor still fails it a frame later requests that the tour be canceled
(`onCancelRequested`), a companion popover whose anchor fails it is dropped, a primary
selector anchor is waited for until it passes, and an anchor that stops passing it while its step
is up is treated as removed. Consumers can filter steps by the same rule before
calling `drive()`.

### Placement vocabularies

| Variant | Placement option | Values |
|---|---|---|
| Anchored (`element` set) | `popover.side` + `popover.align` | side: `top` `right` `bottom` `left`; align: `start` `center` `end` |
| Viewport (no `element`) | `popover.position` | nine viewport anchors: corners, edge midpoints, `center` |

The two are intentionally different — anchored placement reasons relative to a target
rect; viewport placement reasons relative to the viewport rect.

## Local development workflow

```sh
npm install
npm run demo        # serve the demo at http://localhost:5173
npm test            # vitest
npm run check       # biome lint/format + tsc --noEmit
npm run build       # tsup + copy theme stylesheets to dist/styles/
```

For local testing in a consuming app via `yalc`:

```sh
# in this repo
npm run build
yalc publish

# in the consuming app
yalc add @concord-consortium/coachmarks
```
