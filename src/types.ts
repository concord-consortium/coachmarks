import type { ReactNode } from "react";

/** Declares when a gated step advances in response to a DOM event on its anchor.
 *  The library attaches the listener to the resolved anchor and removes it on step exit. */
export type AdvanceTrigger = {
  /** DOM event on the step's anchor that advances the step. Narrow union (only authored
   *  need is "click"); widen later if a real non-click case appears (non-breaking). */
  event: "click";
};

/** Shared popover content. `image` renders in a figure slot between title and description. */
export type PopoverContentBase = {
  title?: string;
  description?: string;
  /** Optional figure/illustration. The consumer owns the element's alt/aria; for a
   *  meaningful image whose text equivalent is already in `description`, pass an
   *  `aria-hidden` element. Rendered between title and description. */
  image?: ReactNode;
};

/** Layout/placement fields shared by anchored and selector popovers. */
export type AnchoredPopoverContent = PopoverContentBase & {
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  /** Fixed popover width. Number → pixels; string → raw CSS value (e.g. "20rem").
   *  Overrides the default `max-width: 320px` so larger values are honored. */
  width?: number | string;
  /** Cartesian shift applied to the popover's natural placement. Positive `x` = right;
   *  positive `y` = down. Combines with the engine-level `popoverOffset` (which sets the
   *  baseline gap between popover and anchor). Useful for fine-tuning a step that needs
   *  to nudge clear of overlapping UI without changing `side`/`align`. */
  anchorOffset?: { x?: number; y?: number };
};

/** A rectangle in viewport coordinates (px), as returned by a step's `ringRect`. `radius`
 *  sets the corner radius of what is drawn; omit it to keep the default. */
export type RingRect = {
  top: number;
  left: number;
  width: number;
  height: number;
  radius?: number;
};

export type AnchoredPopover = {
  element: HTMLElement;
  /** Element the outline (focus) ring is drawn around. Defaults to `element`.
   *  Set this to ring a different element than the popover is anchored to — e.g.
   *  anchor/center the popover over a small inner icon while ringing its larger
   *  interactive container. */
  ringElement?: HTMLElement;
  /** Adjusts the rectangle the outline ring (or spotlight) is drawn at for this step.
   *  Receives the measured rect (already padded for a spotlight, or outset for a plain
   *  ring) and returns the rect and optional corner radius to draw. Use it for pill-shaped
   *  controls or edge adjustments. */
  ringRect?: (rect: DOMRect) => RingRect;
  /** Action-gated advance: advance when `advanceOn.event` fires on `element`.
   *  Honored only in an `actionGated` engine; ignored otherwise. */
  advanceOn?: AdvanceTrigger;
  popover?: AnchoredPopoverContent;
  /** Within a PopoverGroup, focus this popover on step entry instead of popovers[0]. First-set-wins
   *  if multiple popovers in a group set this. Has no effect on a bare-popover step. */
  initialFocus?: boolean;
};

/** Like AnchoredPopover, but the anchor is a CSS selector resolved at step entry (and
 *  awaited if absent) instead of a live element. For tours whose later steps target
 *  controls that only appear after earlier steps' actions. Resolved to an element-anchored
 *  spec by the engine before it reaches the render layer. */
export type SelectorPopover = {
  element?: undefined;
  /** CSS selector resolved against the document when the step becomes active. If it does
   *  not yet match a laid-out element, the engine waits (MutationObserver) before entering
   *  the step, keeping the prior step shown. First match wins (`querySelector`). */
  target: string;
  /** Selector for the outline-ring target. Defaults to `target`. */
  ringTarget?: string;
  /** See `AnchoredPopover.ringRect`. */
  ringRect?: (rect: DOMRect) => RingRect;
  advanceOn?: AdvanceTrigger;
  popover?: AnchoredPopoverContent;
  initialFocus?: boolean;
};

export type ViewportPosition =
  | "top-left"
  | "top-center"
  | "top-right"
  | "middle-left"
  | "center"
  | "middle-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export type ViewportPopover = {
  element?: undefined;
  target?: undefined;
  popover: PopoverContentBase & {
    position: ViewportPosition;
    viewportOffset?: { x?: number; y?: number };
    /** Fixed popover width. Number → pixels; string → raw CSS value (e.g. "20rem").
     *  Overrides the default `max-width: 320px` so larger values are honored. */
    width?: number | string;
    /** Render a pointer arrow on one side of the popover, pointing away from it.
     *  Visual styling (width/height/strokeWidth/path/tipRadius) is shared with anchored
     *  popovers via the engine-level `arrow` option. `offset` shifts the arrow along the
     *  chosen edge (positive = toward right/bottom; negative = toward left/top). */
    arrow?: {
      side: "top" | "right" | "bottom" | "left";
      offset?: number;
    };
  };
  initialFocus?: boolean;
};

export type PopoverSpec = AnchoredPopover | SelectorPopover | ViewportPopover;

export type PopoverGroup = {
  /** Non-empty array. popovers[0] is the *primary* — it owns the step's Next / Previous /
   *  Done buttons and is the default initial-focus target. */
  popovers: [PopoverSpec, ...PopoverSpec[]];
  /** "individual" (default for groups): each close button dismisses only that popover.
   *  "group": any close button cancels the entire step. */
  dismissBehavior?: "individual" | "group";
};

export type EngineStep = PopoverSpec | PopoverGroup;

/** Spacing for `layout: "full-width"`, in px. */
export type FullWidthOptions = {
  /** Gap between the card and each side of the boundary. Default 12. */
  inset?: number;
  /** Gap between the card and its target. Default 14. */
  gap?: number;
  /** Closest the card may come to the boundary's top. Default 10. */
  topPadding?: number;
};

/** Shape of the spotlight drawn by `spotlight`, in px. */
export type SpotlightOptions = {
  /** Space between the target and the spotlight's edge. Default 6. */
  padding?: number;
  /** The spotlight's corner radius. Default 10. */
  radius?: number;
};

/** Passed to `EngineOptions.scrollToTarget`. */
export interface ScrollToTargetContext {
  /** Whether to animate the scroll: false when `smoothScroll` is false or the user
   *  prefers reduced motion. */
  smooth: boolean;
  /** The primary popover element. It is in the page, with the step's content, by the time
   *  `scrollToTarget` is called. */
  getPopover: () => HTMLElement | null;
  /** Whether a `delay` in the result will be honored: true with `layout: "full-width"`
   *  once a card has been placed since `drive()` or `highlight()`. False on a tour's first
   *  step, in `highlight()`, and in other layouts, where there is no previous position to
   *  hold. When it's false, don't return a delay, and start your scroll right away. */
  canDelay: boolean;
}

/** What `EngineOptions.scrollToTarget` may return: the scroll it is about to do. With
 *  `layout: "full-width"`, the spotlight and the card then move straight to where the target
 *  will be, at the same time as the scroll, instead of following it. */
export interface ScrollToTargetResult {
  /** How far the target will move up the screen, in px (down if negative): the scroll
   *  distance for a target inside the scrolling area, 0 for one the scroll doesn't move. */
  distance: number;
  /** How long the scroll takes, in ms. 0 for a scroll that is instant or not done. */
  duration: number;
  /** How long the spotlight, its perch and the card wait before they move to the new step,
   *  in ms. They hold where the previous step left them, then glide all at once. The card
   *  shows the new step's content at once. Your own scroll should start after the same
   *  delay; the library doesn't start or cancel it. Ignored when `ctx.canDelay` is false
   *  or when it isn't a finite number above 0. Capped at 2000. */
  delay?: number;
}

export interface EngineOptions {
  /** Action-gated tour: steps advance on the student's action (`advanceOn` / imperative
   *  `moveNext()`), not passive buttons. Hides Next/Previous on intermediate steps (the
   *  terminal Done button is kept), suppresses Arrow-key navigation, does not pull focus on
   *  advance, and enables wait-for-target on selector-anchored steps. Its behavior when a
   *  step's anchor leaves layout is governed by `onTargetLost`.
   *  Default false (today's button-driven tours, unchanged). */
  actionGated?: boolean;

  /** What an `actionGated` step does when its primary anchor leaves layout:
   *  - "close" (default): close the tour (same teardown as a user-initiated cancel).
   *  - "center": degrade the step to an anchorless centered popover (same content / step
   *    number / buttons, no arrow) and keep the tour alive.
   *  Ignored outside an `actionGated` engine (non-gated tours always close on anchor loss). */
  onTargetLost?: "close" | "center";

  /** Render the hazbot-theme robot avatar badge on this engine's popovers. Default true.
   *  Only the hazbot theme paints it (base/codap hide it via CSS), so this is effectively a
   *  hazbot-theme opt-out. Set false on a popover that should not show it (e.g. an intro
   *  highlight that already points at the robot). The badge is decorative (`aria-hidden`). */
  showAvatar?: boolean;

  showButtons?: ("next" | "previous" | "close")[];
  disableButtons?: ("next" | "previous")[];
  showProgress?: boolean;
  /** How `showProgress` shows progress in a tour:
   *  - "text" (default): the `progressText` string, e.g. "2 of 5".
   *  - "dots": one dot per step, the current one highlighted. The dots are hidden from
   *    assistive technology; visually hidden `progressText` next to them keeps the step
   *    announced. */
  progressStyle?: "text" | "dots";
  /** Show Previous on the first step of a tour. There, Previous (and ArrowLeft) calls
   *  `onPreviousFromFirstStep` and does nothing else. Ignored in an `actionGated` engine.
   *  Default false. */
  showPreviousOnFirstStep?: boolean;
  /** How anchored popovers are placed:
   *  - "floating" (default): next to the target, positioned by floating-ui.
   *  - "full-width": a card as wide as `boundary` (minus `fullWidth.inset` on each side),
   *    below its target if it fits, otherwise above. A step with no target is centered in
   *    the boundary. Dragging is off. */
  layout?: "floating" | "full-width";
  /** The element `layout: "full-width"` measures against (e.g. the app's scrolling
   *  column). Required for that layout; read when each step mounts. */
  boundary?: () => HTMLElement | null;
  /** Spacing for `layout: "full-width"`. */
  fullWidth?: FullWidthOptions;
  /** Turn the primary popover's outline ring into a spotlight that dims everything
   *  outside it and moves smoothly from step to step. Drawn even when `showOutlineRing`
   *  is false. `true` is `{ padding: 6, radius: 10 }`. Default false. */
  spotlight?: boolean | SpotlightOptions;
  /** `layout: "full-width"` only: when `drive()` starts a tour, the first step's card and
   *  spotlight (with its dim and perch) fade in and rise into place together, once the card
   *  is placed. They are hidden until then. Later steps, `highlight()`, reduced motion and
   *  `animate: false` show no entrance. Other layouts ignore it. Default false. */
  entrance?: boolean;
  /** Make the rest of the page `inert` (no clicks, no focus, hidden from assistive
   *  technology) from the first step until `destroy()`. A step that shows a single
   *  popover is then announced as a modal dialog, unless another blocking engine is open
   *  too. Focus is kept inside the tour: when a
   *  step starts and focus isn't already in it, it moves into the popover, so
   *  `initialFocus: "none"` acts like `"popover"` here, and `"first-button"` falls back
   *  to the popover when no button is usable. Default false. */
  blockPage?: boolean;
  /** Decorative element placed on the spotlight's top edge, moving with it. Drawn only
   *  with `spotlight`. Renders in the library's own React root, so it can't use the host
   *  app's React context. */
  perch?: ReactNode;
  /** Draw the outline (focus) ring around each anchored popover's ring target.
   *  Default true. Set false to suppress the ring entirely (popover + arrow still
   *  render). */
  showOutlineRing?: boolean;
  allowKeyboardControl?: boolean;
  allowClose?: boolean;
  animate?: boolean;
  smoothScroll?: boolean;
  /** Replace the library's step-entry scroll (`scrollIntoView({ block: "nearest" })`) with
   *  your own, for example to center each target. Called once per anchored step entry, for
   *  the primary popover's target, instead of the default; viewport steps don't scroll
   *  either way. In a group step, companion popovers are not scrolled into view when this
   *  is set (without it, each popover's target is). `ctx.smooth` is false
   *  when `smoothScroll` is false or the user prefers reduced motion. `ctx.getPopover()`
   *  returns the primary popover element, e.g. to allow for the card's height.
   *
   *  With `layout: "full-width"`, return `{ distance, duration }` to say what the scroll will
   *  do: the spotlight and the card then move to where the target will be in the same frame,
   *  and don't follow the target again until the scroll and their glides have ended. Return
   *  nothing, and a step's card instead waits for its target to stop moving (up to 1s)
   *  before it is placed, so the scroll should finish within that time. Other layouts ignore
   *  the return value. In any layout, a return value that isn't `{ distance, duration }` is
   *  ignored.
   *
   *  Add `delay` to the result to hold the spotlight and the card for that long first; see
   *  `ScrollToTargetResult.delay`. Then start your scroll after the delay, and cancel it
   *  yourself if the step changes (`onDeselected`) or the tour ends (`onDestroyed`). */
  scrollToTarget?:
    | ((el: HTMLElement, ctx: ScrollToTargetContext) => void)
    // Two function types: only one whose return type is exactly `void` accepts a callback
    // that returns something else (e.g. `el => (box.scrollTop = el.offsetTop)`).
    | ((
        el: HTMLElement,
        ctx: ScrollToTargetContext,
      ) => ScrollToTargetResult | undefined);
  popoverOffset?: number;
  progressText?: string;
  nextBtnText?: string;
  prevBtnText?: string;
  doneBtnText?: string;
  draggable?: boolean;

  /** Pull focus to the popover when an iframe is the active element. Default true. */
  pullFocusFromIframe?: boolean;

  /** Parse a constrained markdown subset (bold `**…**` / `__…__`) in the popover
   *  description. Default true. HTML is always escaped (never injected). Set false
   *  to render the description verbatim. */
  parseMarkdown?: boolean;

  /** Optional close-icon override. Default: bundled coachmarks close icon. */
  closeIcon?: ReactNode;

  /** aria-label for the popover (used only when the active step has no popover.title). Default "Help". */
  ariaLabel?: string;

  /** aria-label for the close button. Default "Close". */
  closeBtnAriaLabel?: string;

  /** Heading level for the popover title. Default 2 (renders as <h2>). */
  titleHeadingLevel?: 1 | 2 | 3 | 4 | 5 | 6;

  /** Initial-focus behavior on popover open and on each step transition. Default "popover". */
  initialFocus?: "popover" | "first-button" | "none";

  /** Customize FloatingArrow shape. Pass through to @floating-ui/react's FloatingArrow. */
  arrow?: {
    path?: string;
    width?: number;
    height?: number;
    tipRadius?: number;
    strokeWidth?: number;
  };
}

export interface EngineLifecycleState {
  activeIndex: number;
}

export interface EngineCallbacks {
  /** Called once per step after the primary popover has mounted and (for anchored steps)
   *  floating-ui has reported its first computed position. Fires once per step (groups
   *  included). First arg is the primary popover's anchor element, or undefined for
   *  viewport-positioned primaries. */
  onHighlightStarted?: (
    el: HTMLElement | undefined,
    step: EngineStep,
    ctx: { state: EngineLifecycleState },
  ) => void;
  /** Called when the current step is being torn down. */
  onDeselected?: () => void;
  /** Called when the engine is torn down (any path). */
  onDestroyed?: () => void;
  /** Called when the engine needs the manager to cancel: user clicked close, pressed Escape,
   *  or a primary anchor was removed mid-step. */
  onCancelRequested?: () => void;
  /** Called when an individual popover is dismissed under "individual" mode. Index 0 is the
   *  primary; 1+ are companions. Does not fire under "group" mode or for involuntary hides. */
  onPopoverDismissed?: (popoverIndex: number, step: EngineStep) => void;
  /** Called when the user presses Previous (or ArrowLeft) on the first step of a tour
   *  under `showPreviousOnFirstStep`. The tour doesn't move; the app decides what to do
   *  (e.g. close the tour and return to its help card). */
  onPreviousFromFirstStep?: () => void;
}

export interface CreateCoachmarksEngineArgs
  extends EngineOptions,
    EngineCallbacks {}

export interface EngineHandle {
  drive(steps: EngineStep[]): void;
  highlight(step: EngineStep): void;
  moveNext(): void;
  movePrevious(): void;
  moveTo(index: number): void;
  refresh(): void;
  destroy(): void;
  dismissPopover(index: number): void;
}
