import { FloatingPortal, autoUpdate } from "@floating-ui/react";
import { clsx } from "clsx";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { EngineLiveState } from "./engine-state";
import {
  type Highlight,
  measureHighlight,
  ringTargetOf,
  usedRadii,
} from "./highlight-rect";
import { type Store, useStore } from "./store";
import { transitionTimeout } from "./transition-time";
import type { AnchoredPopover } from "./types";
import { useReducedMotion } from "./use-reduced-motion";

interface OutlineRingsProps {
  store: Store<EngineLiveState>;
  container: HTMLElement;
}

/** After a step change, the spotlight glides (CSS transition) while it follows its new
 *  target, and stops gliding once the target's rect has been still this long — longer than
 *  the default 0.42s transition, so a glide in progress isn't cut short. A longer
 *  transition set by the app waits for that transition instead. */
const SPOTLIGHT_SETTLE_MS = 500;

/** Outer component: iterates `state.currentPopovers` and renders one inner OutlineRing per
 *  anchored, non-dismissed popover. The inner component owns its own state so each ring's
 *  autoUpdate subscription is scoped correctly. With `spotlight` on, the primary popover's
 *  ring is the spotlight, drawn even when `showOutlineRing` is false; `showOutlineRing`
 *  then governs only the plain rings. */
export function OutlineRings({ store, container }: OutlineRingsProps) {
  const popovers = useStore(store, (s) => s.currentPopovers);
  const dismissed = useStore(store, (s) => s.dismissedPopoverIndices);
  const showOutlineRing = useStore(
    store,
    (s) => s.options.showOutlineRing ?? true,
  );
  const spotlight = useStore(store, (s) => !!s.options.spotlight);
  if (!showOutlineRing && !spotlight) return null;
  return (
    <>
      {popovers.map((spec, i) => {
        if (dismissed.has(i)) return null;
        if (!spec.element) return null;
        const isSpotlight = i === 0 && spotlight;
        if (!isSpotlight && !showOutlineRing) return null;
        const anchored = spec as AnchoredPopover;
        return (
          <OutlineRing
            // biome-ignore lint/suspicious/noArrayIndexKey: index is the stable popover identity here.
            key={i}
            // Ring target defaults to the anchor element, but a step may ring a
            // different element (e.g. ring a button while anchoring to its inner icon).
            target={ringTargetOf(anchored)}
            spec={anchored}
            isSpotlight={isSpotlight}
            store={store}
            container={container}
          />
        );
      })}
    </>
  );
}

interface OneProps {
  target: HTMLElement;
  spec: AnchoredPopover;
  isSpotlight: boolean;
  store: Store<EngineLiveState>;
  container: HTMLElement;
}

function OutlineRing({
  target,
  spec,
  isSpotlight,
  store,
  container,
}: OneProps) {
  const refreshTick = useStore(store, (s) => s.refreshTick);
  const opts = useStore(store, (s) => s.options);
  const [rect, setRect] = useState<Highlight | null>(null);
  // Held in state, not a ref, so populating it re-runs the effect below: FloatingPortal
  // mounts its children on a later render than this component's first commit, so the
  // element does not exist yet when the effect first runs.
  const [ringEl, setRingEl] = useState<HTMLDivElement | null>(null);

  // Re-measure on a step change even when the ring target is the same element, but only
  // when the step's spec can change what's drawn (spotlight or ringRect); otherwise the
  // plain ring's effect runs exactly as before.
  const specDep = isSpotlight || spec.ringRect ? spec : null;
  const specRef = useRef(spec);
  specRef.current = spec;

  // Spotlight: glide between steps. `moving` is set on each step change and cleared once
  // the spotlight's rect has been still for SPOTLIGHT_SETTLE_MS (or its own transition, when
  // that's longer), so following a scroll or resize within a step is immediate.
  const stepKey = useStore(store, (s) => `${s.seqId}:${s.activeIndex}`);
  const prefersReducedMotion = useReducedMotion();
  const reducedMotion = prefersReducedMotion || opts.animate === false;
  const [moving, setMoving] = useState(false);
  const settleTimer = useRef<number | undefined>(undefined);
  // The step this ring last showed. It starts as the step the ring mounted on, so a new
  // ring appears in place; any later step change, including back to that first step, glides.
  const prevStepKey = useRef(stepKey);
  useEffect(() => {
    if (stepKey === prevStepKey.current) return;
    prevStepKey.current = stepKey;
    if (isSpotlight) setMoving(true);
  }, [isSpotlight, stepKey]);
  useEffect(() => {
    void rect;
    if (!moving) return;
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(
      () => setMoving(false),
      transitionTimeout(ringEl, SPOTLIGHT_SETTLE_MS),
    );
  }, [moving, rect, ringEl]);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);

  useEffect(() => {
    void refreshTick;
    void specDep;
    const measure = () => {
      // Follow the target's own corner radii so the ring hugs pill/tab-shaped controls
      // (different corners per button) instead of a fixed radius. The ring sits outset
      // px outside the target on every side (= the themed stroke width, so the stroke is
      // flush just outside it), with the outset added to each corner to keep the stroke
      // parallel to the target's corner. The spotlight uses its own padding and radius.
      const next = measureHighlight(specRef.current, opts, isSpotlight);
      setRect((prev) =>
        prev?.top === next.top &&
        prev?.left === next.left &&
        prev?.width === next.width &&
        prev?.height === next.height &&
        prev?.radii[0] === next.radii[0] &&
        prev?.radii[1] === next.radii[1] &&
        prev?.radii[2] === next.radii[2] &&
        prev?.radii[3] === next.radii[3]
          ? prev
          : next,
      );
    };
    // Before the ring element exists, measure once so the first paint is positioned;
    // the effect re-runs with the element and subscribes properly.
    if (!ringEl) {
      measure();
      return;
    }
    // The same tracker the popover uses, so the ring and the bubble it belongs to follow
    // the target on identical triggers. Its `layoutShift` observer is what keeps the ring
    // on a target that MOVES without resizing (a neighboring panel opening and re-centering
    // it, say): scroll, window-resize and ResizeObserver all stay silent in that case.
    return autoUpdate(target, ringEl, measure);
  }, [target, refreshTick, ringEl, specDep, opts, isSpotlight]);

  if (!rect) return null;

  const perch = isSpotlight ? (opts.perch ?? null) : null;

  const motionClasses = clsx(
    isSpotlight && moving && "coachmarks-outline-ring--moving",
    isSpotlight && reducedMotion && "coachmarks-outline-ring--reduced-motion",
  );

  return (
    <FloatingPortal root={container}>
      <div
        ref={setRingEl}
        aria-hidden="true"
        data-testid="coachmarks-outline-ring"
        className={clsx(
          "coachmarks-outline-ring",
          isSpotlight && "coachmarks-outline-ring--spotlight",
          motionClasses,
        )}
        style={{
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          borderTopLeftRadius: rect.radii[0],
          borderTopRightRadius: rect.radii[1],
          borderBottomRightRadius: rect.radii[2],
          borderBottomLeftRadius: rect.radii[3],
        }}
      />
      {perch != null && (
        <Perch rect={rect} motionClasses={motionClasses}>
          {perch}
        </Perch>
      )}
    </FloatingPortal>
  );
}

/** Set `inert` through the DOM: React 18 ignores `inert={true}` and React 19 reads
 *  `inert=""` as off, so neither prop form works in both. */
function makeInert(el: HTMLElement | null) {
  el?.setAttribute("inert", "");
}

/** The perch: a zero-height strip on the spotlight's top edge, along its straight part
 *  (inside the rounded corners). Its content is centered and bottom-aligned on the edge.
 *  It is a sibling of the spotlight, not a child, so it can be drawn above the popover (as
 *  in the prototype); it takes the spotlight's motion classes to glide with it. It is
 *  decorative and `inert`, so nothing in it can take focus, clicks or keyboard input,
 *  whatever the app passes. */
function Perch({
  rect,
  motionClasses,
  children,
}: {
  rect: Highlight;
  motionClasses: string;
  children: ReactNode;
}) {
  // The corners as drawn: radii too large for the rect are scaled down by the browser.
  const [tl, tr] = usedRadii(rect.width, rect.height, rect.radii);
  const width = Math.max(0, rect.width - tl - tr);
  return (
    <div
      ref={makeInert}
      className={clsx("coachmarks-spotlight-perch", motionClasses)}
      aria-hidden="true"
      data-testid="coachmarks-spotlight-perch"
      style={
        {
          top: rect.top,
          left: rect.left + tl,
          width,
          "--coachmarks-perch-width": `${width}px`,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}
