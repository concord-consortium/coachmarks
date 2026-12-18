import {
  FloatingArrow,
  FloatingPortal,
  type Middleware,
  type Placement,
  arrow,
  autoUpdate,
  flip,
  offset,
  shift,
  useFloating,
} from "@floating-ui/react";
import { clsx } from "clsx";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type EngineLiveState,
  type ScrollPrediction,
  dismissBehaviorOf,
  entrancePhase,
  predictedHighlight,
} from "./engine-state";
import {
  FULL_WIDTH_DEFAULTS,
  type FullWidthPlacement,
  type PlacementRect,
  computeFullWidthPlacement,
} from "./full-width-placement";
import {
  highlightRect,
  measureHighlight,
  ringTargetOf,
} from "./highlight-rect";
import { CloseIcon } from "./icons/close";
import { markdownToPlainText, renderMarkdown } from "./markdown";
import {
  blockingContainers,
  blockingEngineCount,
  subscribeBlockingEngines,
} from "./page-block";
import { renderProgressText } from "./progress-text";
import { scrollTargetIntoView } from "./scroll-into-view";
import { type Store, useStore, useSyncState } from "./store";
import {
  afterTransitions,
  animationTimeout,
  transitionTimeout,
} from "./transition-time";
import type {
  AnchoredPopover,
  EngineOptions,
  PopoverSpec,
  ViewportPopover,
  ViewportPosition,
} from "./types";
import { useAdvanceTrigger } from "./use-advance-trigger";
import { useKeyboardControl } from "./use-keyboard-control";
import { usePopoverDrag } from "./use-popover-drag";
import { useReducedMotion } from "./use-reduced-motion";
import { useTargetUnclickable } from "./use-target-unclickable";
import { useTargetWatcher } from "./use-target-watcher";

// Per engine: the tour (seqId) and step that Previous, pressed with focus in the popover, goes to.
// Kept outside the component because a step of a different shape (anchored or viewport)
// remounts it.
const previousToByStore = new WeakMap<
  Store<EngineLiveState>,
  { seqId: number; index: number }
>();

// Full width: a step change holds the card until the target's highlighted rect has been
// unchanged for this many animation frames (its scroll into view has ended, or never
// started), or until the cap.
const SETTLE_FRAMES = 3;
const SETTLE_CAP_MS = 1000;
// Fallback for removing the sliding class when no transitionend arrives (e.g. the card
// didn't move). A longer slide set by the app waits for that slide instead.
const SLIDE_CLEAR_MS = 1000;
/** The longest `delay` a `scrollToTarget` result can ask for, so a bad value can't freeze a
 *  tour. */
const MAX_DELAY_MS = 2000;

/** A `scrollToTarget` result's `delay`, or 0 when it isn't a finite number above 0. */
function usableDelay(delay: unknown): number {
  return typeof delay === "number" && Number.isFinite(delay) && delay > 0
    ? Math.min(delay, MAX_DELAY_MS)
    : 0;
}

/** Ends the entrance if its animationend never comes (e.g. no theme CSS is loaded). A
 *  longer animation set by the app waits for that animation instead. */
const ENTRANCE_CLEAR_MS = 1000;

// The live region empties this long after it fills, so browsing the dialog doesn't find its text twice.
const ANNOUNCEMENT_LIFETIME_MS = 5000;

/** True when focus is inside the container of any engine that blocks the page. With two
 *  blocking tours open, focus in either one is inside a tour, so neither takes it. */
function focusInBlockingTour(): boolean {
  const active = document.activeElement;
  return blockingContainers().some((c) => c.contains(active));
}

interface PopoverProps {
  store: Store<EngineLiveState>;
  popoverIndex: number;
  container: HTMLElement;
}

export function Popover({ store, popoverIndex, container }: PopoverProps) {
  const spec = useStore(
    store,
    (s) => (s.currentPopovers[popoverIndex] ?? null) as PopoverSpec | null,
  );
  if (!spec) return null;
  return (
    <PopoverContent
      store={store}
      spec={spec}
      popoverIndex={popoverIndex}
      container={container}
    />
  );
}

interface PopoverContentProps {
  store: Store<EngineLiveState>;
  spec: PopoverSpec;
  popoverIndex: number;
  container: HTMLElement;
}

function isAnchored(spec: PopoverSpec): spec is AnchoredPopover {
  return spec.element != null;
}

/** Maps a cartesian (x = right, y = down) anchor offset to floating-ui's
 *  mainAxis (away from anchor along the placement direction) and crossAxis
 *  (perpendicular) for the resolved placement. Exported for unit testing. */
export function cartesianToAxisOffset(
  baseOffset: number,
  placement: Placement,
  ax: number,
  ay: number,
): { mainAxis: number; crossAxis?: number } {
  const side = placement.split("-")[0];
  switch (side) {
    case "top":
      return { mainAxis: baseOffset - ay, crossAxis: ax };
    case "bottom":
      return { mainAxis: baseOffset + ay, crossAxis: ax };
    case "left":
      return { mainAxis: baseOffset - ax, crossAxis: ay };
    case "right":
      return { mainAxis: baseOffset + ax, crossAxis: ay };
    default:
      return { mainAxis: baseOffset };
  }
}

function computeUserPlacement(
  side: AnchoredPopover["popover"] extends infer P
    ? P extends { side?: infer S }
      ? S
      : never
    : never = "top",
  align: AnchoredPopover["popover"] extends infer P
    ? P extends { align?: infer A }
      ? A
      : never
    : never = "center",
): Placement {
  const s = side ?? "top";
  const a = align ?? "center";
  if (a === "center") return s as Placement;
  return `${s}-${a}` as Placement;
}

// `viewportOffset` semantics: positive x and y are insets *away from the chosen edge*.
// Corners (top-left, top-right, bottom-left, bottom-right): both axes inset from their
// respective edges. Edge midpoints (top-center, bottom-center, middle-left, middle-right):
// the edge-aligned axis insets from that edge; the perpendicular axis is a cartesian
// offset (positive = rightward for x, positive = downward for y). `center` uses cartesian
// offsets on both axes.
function viewportPositionStyles(
  position: ViewportPosition,
  off: { x?: number; y?: number } = {},
): CSSProperties {
  const x = off.x ?? 0;
  const y = off.y ?? 0;
  const base: CSSProperties = { position: "fixed" };
  switch (position) {
    case "top-left":
      return { ...base, top: y, left: x };
    case "top-center":
      return {
        ...base,
        top: y,
        left: "50%",
        transform: `translateX(calc(-50% + ${x}px))`,
      };
    case "top-right":
      return { ...base, top: y, right: x };
    case "middle-left":
      return {
        ...base,
        top: "50%",
        left: x,
        transform: `translateY(calc(-50% + ${y}px))`,
      };
    case "center":
      return {
        ...base,
        top: "50%",
        left: "50%",
        transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`,
      };
    case "middle-right":
      return {
        ...base,
        top: "50%",
        right: x,
        transform: `translateY(calc(-50% + ${y}px))`,
      };
    case "bottom-left":
      return { ...base, bottom: y, left: x };
    case "bottom-center":
      return {
        ...base,
        bottom: y,
        left: "50%",
        transform: `translateX(calc(-50% + ${x}px))`,
      };
    case "bottom-right":
      return { ...base, bottom: y, right: x };
    default:
      return base;
  }
}

// Visual port of @floating-ui/react's FloatingArrow for viewport popovers, which have
// no floating-ui context to drive the real component. Same default path, same fill/stroke
// CSS variables, same strokeWidth-doubling and base-stroke-clipping tricks — so the arrow
// looks identical to the anchored variant. No halo path here: the popover's wrapping
// `filter: drop-shadow` traces the combined silhouette (popover rectangle + arrow V) and
// produces the halo around the arrow automatically.

interface ViewportArrowProps {
  side: "top" | "right" | "bottom" | "left";
  offset: number;
  arrowOpts: EngineOptions["arrow"];
}

function ViewportArrow({ side, offset, arrowOpts }: ViewportArrowProps) {
  const width = arrowOpts?.width ?? 14;
  const height = arrowOpts?.height ?? 7;
  const tipRadius = arrowOpts?.tipRadius ?? 0;
  const strokeWidth = arrowOpts?.strokeWidth ?? 1;
  const customD = arrowOpts?.path;
  const clipPathId = useId();

  const computedStrokeWidth = strokeWidth * 2;
  const halfStrokeWidth = computedStrokeWidth / 2;
  const svgX = (width / 2) * (tipRadius / -8 + 1);
  const svgY = ((height / 2) * tipRadius) / 4;
  const isCustomShape = !!customD;
  const isVerticalSide = side === "top" || side === "bottom";

  const dValue =
    customD ??
    `M0,0 H${width} L${width - svgX},${height - svgY} Q${width / 2},${height} ${svgX},${height - svgY} Z`;

  // FloatingArrow's default path points DOWN. For our user-facing `side` (the edge the
  // arrow protrudes from / points away from), pick the rotation that orients the tip
  // outward: top → up, bottom → down (no rotation), left → left, right → right.
  const rotation = {
    top: isCustomShape ? "" : "rotate(180deg)",
    bottom: isCustomShape ? "rotate(180deg)" : "",
    left: isCustomShape ? "rotate(-90deg)" : "rotate(90deg)",
    right: isCustomShape ? "rotate(90deg)" : "rotate(-90deg)",
  }[side];

  // Vertical sides: arrow flush with edge (top/bottom: 100%). Horizontal sides: inset
  // by halfStrokeWidth so the second-path stroke can hide the popover's own border.
  const edgeOffset =
    isVerticalSide || isCustomShape
      ? "100%"
      : `calc(100% - ${halfStrokeWidth}px)`;

  const svgWidth = isCustomShape ? width : width + computedStrokeWidth;
  const halfSvgWidth = svgWidth / 2;

  const style: CSSProperties = {
    position: "absolute",
    pointerEvents: "none",
    transform: rotation,
  };
  if (side === "top") {
    style.bottom = edgeOffset;
    style.left = `calc(50% - ${halfSvgWidth}px + ${offset}px)`;
  } else if (side === "bottom") {
    style.top = edgeOffset;
    style.left = `calc(50% - ${halfSvgWidth}px + ${offset}px)`;
  } else if (side === "left") {
    style.right = edgeOffset;
    style.top = `calc(50% - ${width / 2}px + ${offset}px)`;
  } else {
    style.left = edgeOffset;
    style.top = `calc(50% - ${width / 2}px + ${offset}px)`;
  }

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={`coachmarks-popover-arrow-side-${side}`}
      width={svgWidth}
      height={width}
      viewBox={`0 0 ${width} ${height > width ? height : width}`}
      style={style}
    >
      <defs>
        <clipPath id={clipPathId}>
          <rect
            x={-halfStrokeWidth}
            y={halfStrokeWidth * (isCustomShape ? -1 : 1)}
            width={width + computedStrokeWidth}
            height={width}
          />
        </clipPath>
      </defs>
      {computedStrokeWidth > 0 && (
        <path
          clipPath={`url(#${clipPathId})`}
          fill="none"
          stroke="var(--coachmarks-popover-border)"
          strokeWidth={computedStrokeWidth + (customD ? 0 : 1)}
          d={dValue}
        />
      )}
      <path
        fill="var(--coachmarks-popover-bg)"
        stroke={
          computedStrokeWidth && !customD
            ? "var(--coachmarks-popover-bg)"
            : "none"
        }
        d={dValue}
      />
    </svg>
  );
}

function PopoverContent({
  store,
  spec,
  popoverIndex,
  container,
}: PopoverContentProps) {
  const opts = useStore(store, (s) => s.options);
  const activeIndex = useStore(store, (s) => s.activeIndex);
  const stepsLength = useStore(store, (s) => s.steps.length);
  const kind = useStore(store, (s) => s.kind);
  const refreshTick = useStore(store, (s) => s.refreshTick);
  // seqId bumps on every highlight()/drive() call; included in the activeIndex-keyed
  // effects below so re-entrant highlight() to a new spec retriggers them even when
  // the activeIndex value is unchanged (0 → 0).
  const seqId = useStore(store, (s) => s.seqId);
  // How many popovers the step shows now (a group's dismissed companions don't count).
  const shownPopovers = useStore(
    store,
    (s) => s.currentPopovers.length - s.dismissedPopoverIndices.size,
  );
  // Engines holding the page block now (`blockPage`). Their containers all stay usable,
  // so a popover is modal only when no other blocking engine is open.
  const blockingEngines = useSyncExternalStore(
    subscribeBlockingEngines,
    blockingEngineCount,
    blockingEngineCount,
  );
  const dismissBehavior = useStore(store, (s) =>
    s.currentStep ? dismissBehaviorOf(s.currentStep) : "group",
  );

  const arrowRef = useRef<SVGSVGElement>(null);
  const [popoverEl, setPopoverEl] = useState<HTMLElement | null>(null);
  // Read lazily by a consumer's scrollToTarget.
  const popoverElRef = useRef<HTMLElement | null>(null);
  popoverElRef.current = popoverEl;
  const titleId = useId();
  const descriptionId = useId();

  const isPrimary = popoverIndex === 0;
  const anchored = isAnchored(spec);
  // `layout: "full-width"`: the primary popover is placed by computeFullWidthPlacement, not
  // floating-ui. Root keeps its element across every step so it can slide between them.
  const boundaryEl = useStore(store, (s) =>
    isPrimary ? (s.fullWidthBoundary ?? null) : null,
  );
  const fullWidth = boundaryEl != null;
  // floating-ui places anchored popovers outside the full-width layout.
  const floated = anchored && !fullWidth;

  // Drag (anchored only).
  const dragResetKey = `${activeIndex}:${popoverIndex}`;
  const {
    position: dragPosition,
    isDragging,
    onPointerDown,
  } = usePopoverDrag(dragResetKey, popoverEl);

  const dragOffsetRef = useRef<{ offsetX: number; offsetY: number } | null>(
    null,
  );
  const [dragVersion, setDragVersion] = useState(0);

  // Reset drag offset on step transition. dragResetKey is the opaque trigger.
  useEffect(() => {
    void dragResetKey;
    dragOffsetRef.current = null;
    setDragVersion((v) => v + 1);
  }, [dragResetKey]);

  // Convert viewport-absolute drag to anchor-relative offset.
  useEffect(() => {
    if (!dragPosition || !anchored) return;
    const r = (spec as AnchoredPopover).element.getBoundingClientRect();
    const wasDragging = dragOffsetRef.current !== null;
    dragOffsetRef.current = {
      offsetX: dragPosition.x - r.left,
      offsetY: dragPosition.y - r.top,
    };
    if (!wasDragging) setDragVersion((v) => v + 1);
    contextRef.current?.update();
  }, [dragPosition, anchored, spec]);

  // Recomputes per pointermove via the dragPosition dep so the arrow re-orients
  // continuously as the user drags around the anchor (matches the demo claim
  // "the arrow re-orients"). dragVersion stays in deps to handle the entering-drag
  // and step-transition transitions where dragPosition alone wouldn't change.
  const dragPlacement = useMemo<Placement | null>(() => {
    void dragVersion;
    void dragPosition;
    const o = dragOffsetRef.current;
    if (!o || !popoverEl || !anchored) return null;
    const anchorEl = (spec as AnchoredPopover).element;
    const r = anchorEl.getBoundingClientRect();
    const popX = r.left + o.offsetX;
    const popY = r.top + o.offsetY;
    const popCx = popX + popoverEl.offsetWidth / 2;
    const popCy = popY + popoverEl.offsetHeight / 2;
    const tCx = r.left + r.width / 2;
    const tCy = r.top + r.height / 2;
    const dx = popCx - tCx;
    const dy = popCy - tCy;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
    return dy > 0 ? "bottom" : "top";
  }, [dragVersion, dragPosition, popoverEl, anchored, spec]);

  const anchorOffsetX = anchored
    ? ((spec as AnchoredPopover).popover?.anchorOffset?.x ?? 0)
    : 0;
  const anchorOffsetY = anchored
    ? ((spec as AnchoredPopover).popover?.anchorOffset?.y ?? 0)
    : 0;
  const middleware = useMemo<Middleware[]>(() => {
    void dragVersion;
    // Viewport popovers don't use floating-ui positioning (inlineStyles overrides
    // the result), so no middleware is needed.
    if (!anchored) return [];
    if (dragOffsetRef.current) {
      return [
        {
          name: "dragOffset",
          fn: ({ rects }) => {
            const o = dragOffsetRef.current;
            return o
              ? {
                  x: rects.reference.x + o.offsetX,
                  y: rects.reference.y + o.offsetY,
                }
              : {};
          },
        },
        arrow({ element: arrowRef, padding: 4 }),
      ];
    }
    const baseOffset = opts.popoverOffset ?? 10;
    return [
      // anchorOffset is cartesian (x = right, y = down) so it stays consistent
      // even after flip(). Map to floating-ui's mainAxis/crossAxis using the
      // *resolved* placement.
      offset(({ placement }) =>
        cartesianToAxisOffset(
          baseOffset,
          placement,
          anchorOffsetX,
          anchorOffsetY,
        ),
      ),
      flip(),
      shift({ padding: 8 }),
      arrow({ element: arrowRef, padding: 4 }),
    ];
  }, [dragVersion, opts.popoverOffset, anchored, anchorOffsetX, anchorOffsetY]);

  const userPlacement = anchored
    ? computeUserPlacement(
        (spec as AnchoredPopover).popover?.side,
        (spec as AnchoredPopover).popover?.align,
      )
    : ("top" as Placement);

  const { refs, floatingStyles, context, placement, isPositioned } =
    useFloating({
      strategy: "fixed",
      placement: dragPlacement ?? userPlacement,
      middleware,
      whileElementsMounted: floated ? autoUpdate : undefined,
    });

  const contextRef = useRef(context);
  contextRef.current = context;

  // Set anchored reference on `useFloating`.
  useEffect(() => {
    if (floated) {
      refs.setReference((spec as AnchoredPopover).element);
    }
  }, [floated, spec, refs]);

  const setFloating = useCallback(
    (el: HTMLElement | null) => {
      if (floated) refs.setFloating(el);
      setPopoverEl(el);
    },
    [refs, floated],
  );

  const arrowSide = (placement.split("-")[0] ?? "top") as
    | "top"
    | "right"
    | "bottom"
    | "left";

  // Gated navigation (computed early — the initial-focus effect below depends on it). Under
  // actionGated: never show Previous; show Next only on the terminal step (rendered as Done)
  // or on a step whose anchor is un-clickable, which would otherwise be a dead end. The
  // terminal-Done predicate is `isLast && showNext` (the focus exception keys on it).
  const actionGated = opts.actionGated ?? false;
  const isFirst = activeIndex === 0;
  const isLast = activeIndex === stepsLength - 1;
  const showButtons = opts.showButtons ?? ["next", "previous", "close"];
  // showPreviousOnFirstStep: on the first step of a tour, Previous hands back to the app
  // (onPreviousFromFirstStep) instead of moving. A one-off highlight() has no tour to
  // leave, and gated tours never show Previous.
  const previousLeavesTour =
    kind === "tour" &&
    isFirst &&
    (opts.showPreviousOnFirstStep ?? false) &&
    !actionGated;
  const showPrev =
    showButtons.includes("previous") &&
    (!isFirst || previousLeavesTour) &&
    !actionGated;
  const targetUnclickable = useTargetUnclickable(
    anchored ? (spec as AnchoredPopover).element : null,
  );
  const showNext =
    showButtons.includes("next") &&
    (!actionGated || isLast || targetUnclickable);
  const degradeSeq = useStore(store, (s) => s.degradeSeq);

  const focusNone = (opts.initialFocus ?? "popover") === "none";
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const movePrevious = () => {
    if (previousLeavesTour) {
      previousToByStore.delete(store);
      store.getSnapshot().callbacks.onPreviousFromFirstStep?.();
      return;
    }
    const active = document.activeElement;
    const inThisTour =
      !!active?.closest(".coachmarks-popover") && container.contains(active);
    // The engine ignores Previous while a step waits for its target.
    if (activeIndex > 0 && inThisTour && !store.getSnapshot().waitDispose) {
      previousToByStore.set(store, { seqId, index: activeIndex - 1 });
    } else {
      previousToByStore.delete(store);
    }
    store.getSnapshot().movePrevious();
  };
  // Under initialFocus "none", a Previous that unmounts the focused button (first step, or a remount) moves
  // focus to Next unless the user moved it.
  useEffect(() => {
    if (!isPrimary || !popoverEl) return;
    const to = previousToByStore.get(store);
    previousToByStore.delete(store);
    if (!to || to.seqId !== seqId || to.index !== activeIndex) return;
    if (!focusNone) return;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      const next = nextBtnRef.current;
      (next && !next.disabled ? next : popoverEl).focus({
        preventScroll: true,
      });
    }
  }, [activeIndex, seqId, popoverEl, focusNone, store, isPrimary]);

  // Iframe focus pull-out — re-runs on every step transition (activeIndex) so a tour that
  // moves through plugin-iframe contexts keeps document-level keydown listeners live.
  const pullFocusFromIframe = opts.pullFocusFromIframe ?? true;
  // The step (`seqId:activeIndex`) whose start pulled focus into the dialog, or null.
  const focusPulledForStep = useRef<string | null>(null);
  useEffect(() => {
    if (!popoverEl) return;
    if (pullFocusFromIframe && document.activeElement?.tagName === "IFRAME") {
      popoverEl.focus({ preventScroll: true });
      focusPulledForStep.current = `${seqId}:${activeIndex}`;
    } else {
      focusPulledForStep.current = null;
    }
  }, [popoverEl, pullFocusFromIframe, activeIndex, seqId]);

  // Mounts empty and fills after a delay: screen readers ignore a live region that appears already filled.
  // Silent for a step whose start pulled focus into the dialog, which then announces itself.
  const announceSteps = isPrimary && focusNone;
  const stepKey = `${seqId}:${activeIndex}`;
  const parseMarkdown = opts.parseMarkdown ?? true;
  const announcedDescription =
    spec.popover?.description && parseMarkdown
      ? markdownToPlainText(spec.popover.description)
      : spec.popover?.description;
  const title = spec.popover?.title;
  // A period after an unpunctuated title makes a screen reader pause before the description.
  const announcedTitle =
    title && announcedDescription && !/[.!?:;]\s*$/.test(title)
      ? `${title}.`
      : title;
  const announcement = [announcedTitle, announcedDescription]
    .filter(Boolean)
    .join(" ");
  const [liveText, setLiveText] = useState("");
  useEffect(() => {
    if (!announceSteps) return;
    setLiveText("");
    const key = stepKey;
    let clearTimer: number | undefined;
    const timer = window.setTimeout(() => {
      if (focusPulledForStep.current !== key) setLiveText(announcement);
      clearTimer = window.setTimeout(
        () => setLiveText(""),
        ANNOUNCEMENT_LIFETIME_MS,
      );
    }, 100);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(clearTimer);
    };
  }, [announceSteps, announcement, stepKey]);

  // initialFocus — runs on every step transition and on initial popover mount.
  // Per-popover override: only the popover whose spec sets initialFocus (or the primary by default) takes focus.
  // Gated tours don't steal focus on advance (every advance follows a student action) —
  // EXCEPT a Done-terminated terminal step (`isLast && showNext`), whose Done button is the
  // sole completion affordance and must be focus-reachable for keyboard/SR users. Keyed on
  // Done-terminated, not position: a final step that is itself action-gated (no Done) keeps
  // no-focus-steal. `degradeSeq` is in the effect deps so a degrade re-mount re-pulls focus
  // to a degraded terminal Done (the degrade doesn't bump activeIndex).
  const initialFocus =
    actionGated && !(isLast && showNext)
      ? "none"
      : (opts.initialFocus ?? "popover");
  const currentPopovers = useStore(store, (s) => s.currentPopovers);
  const focusOwnerIndex = useMemo(() => {
    const explicit = currentPopovers.findIndex((p) => p.initialFocus);
    return explicit >= 0 ? explicit : 0;
  }, [currentPopovers]);
  const shouldFocus = popoverIndex === focusOwnerIndex;
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run on step entry.
  useEffect(() => {
    if (!popoverEl) return;
    if (!shouldFocus) return;
    // A blocked page (`blockPage`) is modal, so focus must be inside the tour: the
    // element that had it may have just become inert, leaving it on <body>. Move it
    // into the popover unless it's already in a blocked tour (this one, or another tour
    // that also blocks the page). The dialog then announces itself, so the step's
    // live-region announcement stays silent.
    const keepFocusInBlockedTour = () => {
      if (opts.blockPage && !actionGated && !focusInBlockingTour()) {
        popoverEl.focus({ preventScroll: true });
        focusPulledForStep.current = stepKey;
      }
    };
    if (initialFocus === "none") {
      keepFocusInBlockedTour();
      return;
    }
    if (initialFocus === "popover") {
      if (!popoverEl.hasAttribute("tabindex")) {
        popoverEl.setAttribute("tabindex", "-1");
      }
      popoverEl.focus({ preventScroll: true });
      return;
    }
    if (initialFocus === "first-button") {
      const order = [
        ".coachmarks-popover-prev-btn",
        ".coachmarks-popover-next-btn",
        ".coachmarks-popover-close-btn",
      ];
      for (const sel of order) {
        const btn = popoverEl.querySelector<HTMLButtonElement>(sel);
        if (btn && !btn.disabled) {
          btn.focus({ preventScroll: true });
          return;
        }
      }
      // No usable button.
      keepFocusInBlockedTour();
    }
  }, [
    popoverEl,
    initialFocus,
    shouldFocus,
    activeIndex,
    seqId,
    degradeSeq,
    opts.blockPage,
    actionGated,
  ]);

  // A blocked page (`blockPage`) is modal, so focus must stay inside the tour. Removing a
  // companion popover (closed, or dropped because its target disappeared) that had focus
  // sends focus to <body>; the primary takes it back, unless focus is in another tour that
  // also blocks the page. This watches the dismissed set, not its size: each step entry
  // stores a new set, so a step change that keeps the same number of dismissed companions
  // (but removes the focused one) still runs it.
  const dismissed = useStore(store, (s) => s.dismissedPopoverIndices);
  useEffect(() => {
    if (!isPrimary || !popoverEl || !opts.blockPage || dismissed.size === 0) {
      return;
    }
    if (!focusInBlockingTour()) {
      popoverEl.focus({ preventScroll: true });
    }
  }, [isPrimary, popoverEl, opts.blockPage, dismissed]);

  // Scroll-into-view (anchored only) — runs on every step transition.
  // Intentionally NOT keyed on `opts.smoothScroll` — changing the option mid-step
  // shouldn't replay the scroll. `spec` and `opts.smoothScroll` are read fresh at
  // effect time but only `activeIndex` / `prefersReducedMotion` retrigger.
  const prefersReducedMotion = useReducedMotion();
  // biome-ignore lint/correctness/useExhaustiveDependencies: only retrigger on step change.
  useEffect(() => {
    if (!anchored || opts.scrollToTarget) return;
    const target = (spec as AnchoredPopover).element;
    scrollTargetIntoView(
      target,
      opts.smoothScroll ?? true,
      prefersReducedMotion,
    );
  }, [activeIndex, prefersReducedMotion, seqId]);

  // The step `scrollToTarget` was last called for. A change in the reduced-motion setting
  // re-runs the effect below within the step; the app's scroll isn't repeated for it.
  const scrolledToTargetFor = useRef<string | null>(null);
  // The delay's timer. Cleared on a step change or unmount, not when the effect below
  // re-runs within the step (it doesn't call scrollToTarget again then).
  const startTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    void stepKey;
    return () => {
      window.clearTimeout(startTimer.current);
      // A later return to this step is a new entry, so the app scrolls again, also when
      // the steps between had no target (they don't call scrollToTarget).
      scrolledToTargetFor.current = null;
    };
  }, [stepKey]);
  // The app's own scroll (`scrollToTarget`), in place of the one above. Only the primary
  // popover calls it, once per step, for the step's main target; companion popovers aren't
  // scrolled into view. It waits for the popover element, so getPopover() returns it: on
  // the first step that comes one render later, still before the step is painted.
  const callScrollToTarget = () => {
    if (!anchored || !opts.scrollToTarget || !isPrimary || !popoverEl) return;
    if (scrolledToTargetFor.current === stepKey) return;
    scrolledToTargetFor.current = stepKey;
    window.clearTimeout(startTimer.current);
    // Full width: measured before the call, since the app may scroll at once.
    const before = fullWidth
      ? measureHighlight(spec as AnchoredPopover, opts, true)
      : null;
    // A delay needs a previous position to hold: none on the first step placed since
    // drive() or highlight(). The app is told, so it knows whether to delay its scroll.
    const canDelay =
      before != null &&
      (fullWidthPlaceRef.current?.stepKey.startsWith(`${seqId}:`) ?? false);
    const result = opts.scrollToTarget((spec as AnchoredPopover).element, {
      smooth: (opts.smoothScroll ?? true) && !prefersReducedMotion,
      getPopover: () => popoverElRef.current,
      canDelay,
    });
    if (!before) return;
    // A return that isn't `{ distance, duration }` with both finite is ignored: the `=> void`
    // type lets any value through. Either way, the spotlight learns the result was handled.
    if (
      !result ||
      !Number.isFinite(result.distance) ||
      !Number.isFinite(result.duration)
    ) {
      store.setState((prev) => ({ ...prev, predictionFor: stepKey }));
      return;
    }
    const delay = canDelay ? usableDelay(result.delay) : 0;
    const prediction: ScrollPrediction = {
      stepKey,
      distance: result.distance,
      duration: Math.max(0, result.duration),
      delay,
      started: delay === 0,
      before,
    };
    store.setState((prev) => ({
      ...prev,
      scrollPrediction: prediction,
      predictionFor: stepKey,
    }));
    if (delay > 0) {
      // The one shared start: the card and the spotlight both move when `started` flips.
      startTimer.current = window.setTimeout(() => {
        store.setState((prev) =>
          prev.scrollPrediction === prediction
            ? { ...prev, scrollPrediction: { ...prediction, started: true } }
            : prev,
        );
      }, delay);
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only retrigger on step change, or once the popover exists.
  useEffect(callScrollToTarget, [
    activeIndex,
    prefersReducedMotion,
    seqId,
    popoverEl,
  ]);

  // Two step changes in one go that end on the same step (`moveNext(); movePrevious();`)
  // reset `predictionFor`, but React sees no step change, so the effect above doesn't run
  // again. It's a new entry all the same: `onDeselected` fired, and the app may have
  // cancelled its scroll there, so ask for it again. Read `predictionFor` from the store:
  // the rendered value is null after every entry until the effect above has run.
  const predictionFor = useStore(store, (s) =>
    isPrimary ? (s.predictionFor ?? null) : null,
  );
  // The placement effect below doesn't run again for this either: nothing it depends on has
  // changed. This count, raised after each call made here, makes it run, so the card uses
  // the new prediction in the same task as the spotlight. Kept with `useSyncState` for that.
  const [replays, setReplays] = useSyncState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: predictionFor going null is the trigger.
  useEffect(() => {
    if (!fullWidth || store.getSnapshot().predictionFor != null) return;
    if (scrolledToTargetFor.current !== stepKey) return;
    scrolledToTargetFor.current = null;
    callScrollToTarget();
    setReplays((n) => n + 1);
  }, [fullWidth, predictionFor, stepKey, store]);

  // refresh() consumption — re-run floating-ui positioning.
  useEffect(() => {
    void refreshTick;
    contextRef.current?.update();
  }, [refreshTick]);

  // ── Full-width layout ──────────────────────────────────────────────────────────────────
  const fwInset = opts.fullWidth?.inset ?? FULL_WIDTH_DEFAULTS.inset;
  const fwGap = opts.fullWidth?.gap ?? FULL_WIDTH_DEFAULTS.gap;
  const fwTopPadding =
    opts.fullWidth?.topPadding ?? FULL_WIDTH_DEFAULTS.topPadding;
  // autoUpdate doesn't watch the boundary's size, so a ResizeObserver re-renders with the
  // new width; the card's own resize then re-runs placement.
  const [boundaryResizeTick, setBoundaryResizeTick] = useState(0);

  useEffect(() => {
    if (!boundaryEl || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBoundaryResizeTick((t) => t + 1));
    ro.observe(boundaryEl);
    return () => ro.disconnect();
  }, [boundaryEl]);

  // Width first: taken from the boundary's rect during render, so the card already has its
  // full width when its height is measured. The above / below choice then uses the height
  // the card really has.
  const fullWidthCardWidth = useMemo(() => {
    void boundaryResizeTick;
    if (!boundaryEl) return null;
    return Math.max(0, boundaryEl.getBoundingClientRect().width - 2 * fwInset);
  }, [boundaryEl, boundaryResizeTick, fwInset]);

  // The current placement, and the step it was made for. Kept with `useSyncState`, not
  // `useState`: when the spotlight moves to a predicted rect (an engine store update), the
  // card placed in the same task then moves in the same frame, not one frame later.
  const [fullWidthPlace, setFullWidthPlace] = useSyncState<{
    result: FullWidthPlacement;
    stepKey: string;
  } | null>(null);
  const fullWidthPlaceRef = useRef(fullWidthPlace);
  fullWidthPlaceRef.current = fullWidthPlace;
  const fullWidthPlacedFor = fullWidthPlace?.stepKey ?? null;
  // Same as the placement, so the slide class arrives with the new position.
  const [sliding, setSliding] = useSyncState(false);
  const canSlide = !prefersReducedMotion && opts.animate !== false;
  // Re-places the card at once, once the step's hold is over; refresh() calls it.
  const placeNowRef = useRef<(() => void) | null>(null);
  // The scroll prediction the card was last placed from, so it is used only once.
  const usedPredictionRef = useRef<ScrollPrediction | null>(null);
  // True while this step's prediction holds for its `delay`. False at all other times, so
  // without a delay it never changes and never re-runs the placement effect.
  const awaitingStart = useStore(store, (s) => {
    const p = s.scrollPrediction;
    return (
      isPrimary &&
      p != null &&
      !p.started &&
      p.stepKey === `${s.seqId}:${s.activeIndex}`
    );
  });

  // Step entry: hold the card where it is until the target's highlighted rect stops
  // moving (its scroll into view has ended), then place it, sliding from the last step's
  // position. Within a step, autoUpdate keeps it on the target with no slide.
  // When the step's scrollToTarget said what it would do, there is no hold: the card is
  // placed at once from where the target will be, and is left there until the scroll and
  // the slide have ended. Then it is placed once more, with no slide, to correct any error.
  // With a `delay`, the card stays where it was (showing the new content) until the
  // prediction has started; the effect re-runs then and places it as above.
  // biome-ignore lint/correctness/useExhaustiveDependencies: stepKey restarts the hold; awaitingStart re-runs it at the delay's end; replays re-runs it when the scroll is asked for again.
  useEffect(() => {
    if (!boundaryEl || !popoverEl) return;
    const anchoredSpec = isAnchored(spec) ? spec : null;
    const prediction = store.getSnapshot().scrollPrediction;
    if (
      anchoredSpec &&
      prediction?.stepKey === stepKey &&
      !prediction.started
    ) {
      return;
    }
    const measureTarget = () =>
      anchoredSpec
        ? highlightRect(anchoredSpec, opts)
        : boundaryEl.getBoundingClientRect();
    let lastPlaced: FullWidthPlacement | null = null;
    const place = (slide: boolean, target?: PlacementRect) => {
      const result = computeFullWidthPlacement(
        anchoredSpec ? (target ?? highlightRect(anchoredSpec, opts)) : null,
        { height: popoverEl.offsetHeight },
        boundaryEl.getBoundingClientRect(),
        {
          inset: fwInset,
          gap: fwGap,
          topPadding: fwTopPadding,
          arrowWidth: opts.arrow?.width ?? 14,
        },
      );
      const same = (a: FullWidthPlacement | null | undefined) =>
        a != null &&
        a.x === result.x &&
        a.y === result.y &&
        a.side === result.side &&
        a.arrowX === result.arrowX;
      setFullWidthPlace((prev) =>
        prev?.stepKey === stepKey && same(prev.result)
          ? prev
          : { result, stepKey },
      );
      if (slide) setSliding(true);
      // Following the target within a step is immediate: a move during the slide ends it.
      // A call that doesn't move the card leaves the slide alone.
      else if (lastPlaced && !same(lastPlaced)) setSliding(false);
      lastPlaced = result;
    };

    const prev = fullWidthPlaceRef.current;
    // The tour's first placed step fades in instead (see `entrance`). A slide from the last
    // tour (drive() again during it) ends here: the card can stay mounted across drive().
    const entering = entrancePhase(store.getSnapshot()) === "pending";
    if (entering) setSliding(false);
    const slide =
      canSlide && prev != null && prev.stepKey !== stepKey && !entering;
    let holding = true;
    let frame = 0;
    let stopWaiting: (() => void) | null = null;
    if (
      anchoredSpec &&
      prediction?.stepKey === stepKey &&
      prediction !== usedPredictionRef.current
    ) {
      usedPredictionRef.current = prediction;
      const { top, left, width, height } = predictedHighlight(prediction);
      place(slide, { top, left, width, height });
      stopWaiting = afterTransitions(popoverEl, prediction.duration, () => {
        holding = false;
        place(false);
      });
    } else {
      let last = "";
      let stableFrames = 0;
      const started = performance.now();
      const tick = () => {
        const r = measureTarget();
        const sig = `${r.top},${r.left},${r.width},${r.height}`;
        stableFrames = sig === last ? stableFrames + 1 : 0;
        last = sig;
        if (
          stableFrames >= SETTLE_FRAMES ||
          performance.now() - started > SETTLE_CAP_MS
        ) {
          holding = false;
          place(slide);
          return;
        }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
    const stopFollowing = autoUpdate(
      anchoredSpec ? ringTargetOf(anchoredSpec) : boundaryEl,
      popoverEl,
      () => {
        if (!holding) place(false);
      },
    );
    // autoUpdate watches the target and the card, not the boundary. A boundary that
    // changes height only (a resized pane, with the window unchanged) can need the card
    // on the other side of its target.
    const boundaryObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (!holding) place(false);
          });
    boundaryObserver?.observe(boundaryEl);
    placeNowRef.current = () => {
      if (!holding) place(false);
    };
    return () => {
      cancelAnimationFrame(frame);
      stopWaiting?.();
      stopFollowing();
      boundaryObserver?.disconnect();
      placeNowRef.current = null;
    };
  }, [
    boundaryEl,
    popoverEl,
    spec,
    stepKey,
    store,
    fwInset,
    fwGap,
    fwTopPadding,
    canSlide,
    awaitingStart,
    replays,
  ]);

  // refresh() re-places the card at once. It doesn't restart the step-entry hold: an app
  // calling it while the page scrolls would otherwise keep the card frozen until the scroll
  // stops. During the hold it does nothing; the hold measures afresh when it ends.
  useEffect(() => {
    void refreshTick;
    placeNowRef.current?.();
  }, [refreshTick]);

  // The slide ends on transitionend; this catches a slide that never ran.
  useEffect(() => {
    if (!sliding) return;
    const t = window.setTimeout(
      () => setSliding(false),
      transitionTimeout(popoverEl, SLIDE_CLEAR_MS),
    );
    return () => window.clearTimeout(t);
  }, [sliding, popoverEl, setSliding]);

  // `entrance`: the card and the spotlight are hidden while it's "pending". Once the card
  // is placed for the current step, it starts: a layout effect, so the store update renders
  // (the card's and the spotlight's entering class, in one render) before the placed card
  // is painted. Under reduced motion or `animate: false` they just appear.
  const entrance = useStore(store, (s) =>
    isPrimary ? entrancePhase(s) : null,
  );

  useLayoutEffect(() => {
    if (entrance !== "pending" || fullWidthPlacedFor !== stepKey) return;
    store.setState((prev) => ({
      ...prev,
      entrance: canSlide ? "running" : null,
    }));
  }, [entrance, fullWidthPlacedFor, stepKey, canSlide, store]);

  // With no boundary, the step falls back to the default layout and shows at once, with no
  // entrance. Once a fallback card is shown, it ends any stored entrance: a "pending" one is
  // used up, and a "running" one (Next during the fade) has lost its card, its timer and
  // its animationend. Either way, a later step with a boundary doesn't fade in. An entrance
  // stays pending until a card is shown, so a moveTo() before then still gets it.
  const storedEntrance = useStore(store, (s) =>
    isPrimary ? (s.entrance ?? null) : null,
  );
  const fallbackShown = !fullWidth && (!floated || isPositioned);
  useEffect(() => {
    if (storedEntrance == null || !fallbackShown) return;
    store.setState((prev) =>
      prev.entrance != null ? { ...prev, entrance: null } : prev,
    );
  }, [storedEntrance, fallbackShown, store]);

  const endEntrance = useCallback(() => {
    store.setState((prev) =>
      prev.entrance === "running" ? { ...prev, entrance: null } : prev,
    );
  }, [store]);

  // The entrance ends on the card's animationend; this catches one that never ran.
  useEffect(() => {
    if (entrance !== "running") return;
    const t = window.setTimeout(
      endEntrance,
      animationTimeout(popoverEl, ENTRANCE_CLEAR_MS),
    );
    return () => window.clearTimeout(t);
  }, [entrance, popoverEl, endEntrance]);

  // Fire onHighlightStarted once per step entry, after the popover has mounted
  // and (for anchored steps) floating-ui has computed its first position. Only
  // the primary popover (popoverIndex === 0) fires it; companions never do.
  // The once-per-entry latch lives in the engine (keyed on `${seqId}:${activeIndex}`),
  // not here, so a gated degrade — which remounts the primary anchored→centered — does
  // NOT re-fire it for the same step. `seqId` stays in deps so a re-entrant highlight()
  // to a new spec (activeIndex 0 → 0) still re-runs the effect; the engine latch dedupes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: seqId retriggers on re-entry.
  useEffect(() => {
    if (!isPrimary) return;
    if (!popoverEl) return;
    if (floated && !isPositioned) return;
    if (fullWidth && fullWidthPlacedFor !== stepKey) return;
    // A return to the step the card is still placed for (Back during the next step's
    // delay) passes the check above right away. If this step has a delay of its own, wait for
    // it: the card is placed again when it starts. Read from the store: the prediction is
    // stored by an effect in this same pass, after this render.
    const p = store.getSnapshot().scrollPrediction;
    if (fullWidth && p?.stepKey === stepKey && !p.started) return;
    store.getSnapshot().fireHighlightStarted(activeIndex);
  }, [
    isPrimary,
    popoverEl,
    floated,
    isPositioned,
    fullWidth,
    fullWidthPlacedFor,
    awaitingStart,
    stepKey,
    seqId,
    activeIndex,
    store,
  ]);

  // Target watcher (anchored only).
  const onTargetRemoved = useCallback(() => {
    // Involuntary hides: a primary anchor going hidden cancels the entire step
    // (no nav owner without it); a companion anchor going hidden under "individual"
    // mode drops just that companion silently — without firing onPopoverDismissed,
    // which is reserved for user-initiated close-button clicks and consumer-imperative
    // dismissPopover() calls. Group mode treats any hidden anchor as a cancel.
    const s = store.getSnapshot();
    if (!s.currentStep) return;
    const behavior = dismissBehaviorOf(s.currentStep);
    if (behavior === "individual" && popoverIndex > 0) {
      s.dropCompanionSilently(popoverIndex);
    } else if (s.options.actionGated && s.options.onTargetLost === "center") {
      // Gated degrade-on-removal (opt-in via onTargetLost: "center"): a removed anchor
      // re-floats the step as a centered popover instead of cancelling (held-during-wait
      // and terminal cases). Default (onTargetLost "close") falls through to cancel.
      s.degradeCurrentStep();
    } else {
      s.cancel();
    }
  }, [store, popoverIndex]);
  // Viewport popovers have no anchor to watch; pass null so the hook short-circuits.
  useTargetWatcher(
    anchored ? (spec as AnchoredPopover).element : null,
    onTargetRemoved,
  );

  // Declarative advance trigger (actionGated only): attach `advanceOn.event` to the resolved
  // primary anchor so performing the app action (e.g. clicking Setup) advances the tour.
  // Routing through moveNext() means a lazy next step transparently waits for its target.
  const advanceOn =
    isPrimary && anchored && actionGated
      ? (spec as AnchoredPopover).advanceOn
      : undefined;
  const onAdvance = useCallback(() => store.getSnapshot().moveNext(), [store]);
  useAdvanceTrigger(
    anchored ? (spec as AnchoredPopover).element : null,
    advanceOn,
    onAdvance,
  );

  // Close-button onClick: bare-popover and "group" steps cancel the step directly;
  // "individual"-mode groups route every popover (primary or companion) through
  // dismissPopover so the engine fires onPopoverDismissed for the dismissed index —
  // and on the primary, follows it with onCancelRequested.
  const onCloseClick = useCallback(() => {
    const s = store.getSnapshot();
    if (dismissBehavior === "group") s.cancel();
    else s.dismissPopover(popoverIndex);
  }, [store, dismissBehavior, popoverIndex]);

  // Keyboard control. Escape always cancels the entire step regardless of which popover
  // (primary or companion) currently holds focus — the keyboard listener is attached only
  // to the primary, so this callback is bound to the primary's instance and `cancel()` is
  // the right action whether focus is on the primary or a companion.
  const onKeyboardClose = useCallback(() => {
    store.getSnapshot().cancel();
  }, [store]);

  useKeyboardControl({
    enabled: (opts.allowKeyboardControl ?? true) && isPrimary,
    allowClose: opts.allowClose ?? true,
    // Gated steps advance only on the student's action — Arrow keys must not skip the gate
    // (ArrowRight) or retreat (ArrowLeft). Escape (cancel) is unaffected.
    allowStepNavigation: !actionGated,
    popoverEl,
    onNext: () => store.getSnapshot().moveNext(),
    onPrev: movePrevious,
    onClose: onKeyboardClose,
  });

  const disabled = new Set(opts.disableButtons ?? []);
  const animationsDisabled = opts.animate === false;
  const draggable = (opts.draggable ?? true) && floated;

  const popoverClass = clsx(
    "coachmarks-popover",
    draggable && "coachmarks-popover--draggable",
    isDragging && "coachmarks-popover--dragging",
    sliding && "coachmarks-popover--sliding",
    entrance === "running" && "coachmarks-popover--entering",
    (prefersReducedMotion || animationsDisabled) &&
      "coachmarks-popover--reduced-motion",
  );

  const popoverContent = spec.popover;
  const hasTitle = Boolean(popoverContent?.title);
  const hasDescription = Boolean(popoverContent?.description);
  const ariaLabelOption = opts.ariaLabel ?? "Help";
  const titleHeadingLevel = opts.titleHeadingLevel ?? 2;
  const TitleTag = `h${titleHeadingLevel}` as
    | "h1"
    | "h2"
    | "h3"
    | "h4"
    | "h5"
    | "h6";

  const closeIcon = opts.closeIcon ?? (
    <CloseIcon className="coachmarks-popover-close-icon" />
  );
  const closeBtnAriaLabel = opts.closeBtnAriaLabel ?? "Close";

  // For anchored popovers, hide until floating-ui has computed its first position —
  // otherwise the popover renders briefly at (0,0) before the transform updates,
  // producing a visible jump on every step entry. Using opacity (rather than
  // visibility/display) keeps the popover queryable by role for a11y tests.
  const viewportArrow =
    anchored || fullWidth
      ? null
      : ((spec as ViewportPopover).popover.arrow ?? null);
  const hideUntilPositioned = floated && !isPositioned;
  let inlineStyles: CSSProperties = floated
    ? {
        ...floatingStyles,
        ...(hideUntilPositioned ? { opacity: 0, pointerEvents: "none" } : null),
      }
    : anchored
      ? {}
      : viewportPositionStyles(
          (spec as ViewportPopover).popover.position,
          (spec as ViewportPopover).popover.viewportOffset,
        );
  const widthOverride = spec.popover?.width;
  if (widthOverride != null) {
    inlineStyles.width = widthOverride;
    inlineStyles.maxWidth = widthOverride;
  }
  // Full width beats `popover.width` and the theme's max width. Hidden until first placed
  // (and while an entrance is pending); after that, a new step shows at the last position
  // until it's placed.
  let fullWidthArrow: { side: "top" | "bottom"; offset: number } | null = null;
  if (fullWidth) {
    const placed = fullWidthPlace?.result;
    inlineStyles = {
      position: "fixed",
      top: placed?.y ?? 0,
      left: placed?.x ?? 0,
      width: fullWidthCardWidth ?? undefined,
      maxWidth: fullWidthCardWidth ?? undefined,
      ...(placed && entrance !== "pending"
        ? null
        : { opacity: 0, pointerEvents: "none" }),
    };
    // The arrow is on the card's top edge when it's below the target, its bottom edge when
    // it's above or pinned. ViewportArrow offsets from the padding box's center; arrowX is
    // from the card's left border edge. The padding box's width comes from the width this
    // render applies, not from the DOM: after a boundary resize, the DOM still has the old
    // width here, and the card's own resize then re-places it at the same spot, which
    // doesn't render again. The borders (and any scrollbar) don't change with the width.
    if (placed && placed.arrowX != null && popoverEl) {
      const leftEdge = popoverEl.clientLeft;
      const rightEdge =
        popoverEl.offsetWidth - popoverEl.clientWidth - popoverEl.clientLeft;
      const paddingBoxWidth =
        fullWidthCardWidth != null
          ? fullWidthCardWidth - leftEdge - rightEdge
          : popoverEl.clientWidth;
      fullWidthArrow = {
        side: placed.side === "below" ? "top" : "bottom",
        offset: placed.arrowX - (leftEdge + paddingBoxWidth / 2),
      };
    }
  }

  return (
    // FloatingPortal's preserveTabOrder sets tabindex="-1" on everything in the portal once
    // focus leaves it. Under blockPage the rest of the page is inert, so Tab would then
    // have nothing to reach and could never come back into the tour. The library doesn't
    // use floating-ui's focus manager, which that option is for.
    <FloatingPortal root={container} preserveTabOrder={!opts.blockPage}>
      <div
        ref={setFloating}
        style={inlineStyles}
        // biome-ignore lint/a11y/useSemanticElements: <dialog> would introduce top-layer / ::backdrop / inert behavior that conflicts with FloatingPortal positioning; <div role="dialog"> gives the SR semantic without those side effects.
        role="dialog"
        // A blocked page (`blockPage`) really is modal to the user, so say so, but only
        // when the step shows this one popover: in a group step, a modal primary would put
        // its still-usable companions out of reach. Otherwise the dialog is non-modal.
        aria-modal={
          isPrimary &&
          opts.blockPage &&
          shownPopovers === 1 &&
          blockingEngines <= 1
            ? "true"
            : "false"
        }
        {...(hasTitle
          ? { "aria-labelledby": titleId }
          : { "aria-label": ariaLabelOption })}
        {...(hasDescription ? { "aria-describedby": descriptionId } : {})}
        tabIndex={-1}
        className={popoverClass}
        data-testid="coachmarks-popover"
        data-coachmarks-popover-index={popoverIndex}
        onPointerDown={draggable ? onPointerDown : undefined}
        onTransitionEnd={
          sliding
            ? (e) => {
                if (e.target === e.currentTarget) setSliding(false);
              }
            : undefined
        }
        onAnimationEnd={
          entrance === "running"
            ? (e) => {
                if (e.target === e.currentTarget) endEntrance();
              }
            : undefined
        }
      >
        <div className="coachmarks-popover-content">
          {isPrimary && (opts.showAvatar ?? true) && (
            <span
              className="coachmarks-popover-avatar"
              aria-hidden="true"
              data-testid="coachmarks-popover-avatar"
            />
          )}
          {hasTitle && (
            <TitleTag
              className="coachmarks-popover-title"
              id={titleId}
              data-testid="coachmarks-popover-title"
            >
              {popoverContent?.title}
            </TitleTag>
          )}
          {popoverContent?.image && (
            <div
              className="coachmarks-popover-figure"
              data-testid="coachmarks-popover-figure"
            >
              {popoverContent.image}
            </div>
          )}
          {hasDescription && (
            <p
              className="coachmarks-popover-description"
              id={descriptionId}
              data-testid="coachmarks-popover-description"
            >
              {(opts.parseMarkdown ?? true)
                ? renderMarkdown(popoverContent?.description ?? "")
                : popoverContent?.description}
            </p>
          )}
          {isPrimary && (
            <div className="coachmarks-popover-buttons">
              {opts.showProgress &&
                kind === "tour" &&
                opts.progressStyle === "dots" && (
                  <>
                    <div
                      className="coachmarks-popover-progress-dots"
                      aria-hidden="true"
                      data-testid="coachmarks-popover-progress-dots"
                    >
                      {Array.from({ length: stepsLength }, (_, i) => (
                        <span
                          // biome-ignore lint/suspicious/noArrayIndexKey: one dot per step; the index is the identity.
                          key={i}
                          className={clsx(
                            "coachmarks-popover-progress-dot",
                            i === activeIndex &&
                              "coachmarks-popover-progress-dot--current",
                          )}
                        />
                      ))}
                    </div>
                    <span
                      className="coachmarks-visually-hidden"
                      data-testid="coachmarks-popover-progress-hidden-text"
                    >
                      {renderProgressText(
                        opts.progressText,
                        activeIndex + 1,
                        stepsLength,
                      )}
                    </span>
                  </>
                )}
              {opts.showProgress &&
                kind === "tour" &&
                opts.progressStyle !== "dots" && (
                  <div
                    className="coachmarks-popover-progress-text"
                    data-testid="coachmarks-popover-progress-text"
                  >
                    {renderProgressText(
                      opts.progressText,
                      activeIndex + 1,
                      stepsLength,
                    )}
                  </div>
                )}
              <div className="coachmarks-popover-button-group">
                {showPrev && (
                  <button
                    type="button"
                    className="coachmarks-popover-prev-btn"
                    data-testid="coachmarks-popover-prev-btn"
                    disabled={disabled.has("previous")}
                    onClick={movePrevious}
                  >
                    {opts.prevBtnText ?? "Previous"}
                  </button>
                )}
                {showNext && (
                  <button
                    ref={nextBtnRef}
                    type="button"
                    className="coachmarks-popover-next-btn"
                    data-testid="coachmarks-popover-next-btn"
                    disabled={disabled.has("next")}
                    onClick={() => store.getSnapshot().moveNext()}
                  >
                    {isLast
                      ? (opts.doneBtnText ?? "Done")
                      : (opts.nextBtnText ?? "Next")}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        {announceSteps && (
          <div
            className="coachmarks-visually-hidden"
            aria-live="polite"
            aria-atomic="true"
            data-testid="coachmarks-popover-live-region"
          >
            {liveText}
          </div>
        )}
        {showButtons.includes("close") && (opts.allowClose ?? true) && (
          <button
            type="button"
            aria-label={closeBtnAriaLabel}
            className="coachmarks-popover-close-btn"
            data-testid="coachmarks-popover-close-btn"
            onClick={onCloseClick}
          >
            {closeIcon}
          </button>
        )}
        {floated && (
          <FloatingArrow
            ref={arrowRef}
            context={context}
            className={`coachmarks-popover-arrow-side-${arrowSide}`}
            fill="var(--coachmarks-popover-bg)"
            stroke="var(--coachmarks-popover-border)"
            strokeWidth={opts.arrow?.strokeWidth ?? 1}
            width={opts.arrow?.width}
            height={opts.arrow?.height}
            tipRadius={opts.arrow?.tipRadius}
            d={opts.arrow?.path}
          />
        )}
        {fullWidthArrow && (
          <ViewportArrow
            side={fullWidthArrow.side}
            offset={fullWidthArrow.offset}
            arrowOpts={opts.arrow}
          />
        )}
        {!anchored && viewportArrow && (
          <ViewportArrow
            side={viewportArrow.side}
            offset={viewportArrow.offset ?? 0}
            arrowOpts={opts.arrow}
          />
        )}
      </div>
    </FloatingPortal>
  );
}
