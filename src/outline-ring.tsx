import { FloatingPortal, autoUpdate } from "@floating-ui/react";
import { clsx } from "clsx";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type EngineLiveState,
  type ScrollPrediction,
  entrancePhase,
  predictedHighlight,
} from "./engine-state";
import {
  type Highlight,
  measureHighlight,
  ringTargetOf,
  usedRadii,
} from "./highlight-rect";
import { type Store, useStore } from "./store";
import { afterTransitions, transitionTimeout } from "./transition-time";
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

  // Re-measure on a step change even when the ring target is unchanged, when the step's
  // spec can change what's drawn (spotlight or ringRect).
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
  // `entrance`: hidden, with no glide, while pending; fades in with the card while running.
  // A step change while running glides as usual, and the fade goes on.
  const entrance = useStore(store, (s) =>
    isSpotlight ? entrancePhase(s) : null,
  );
  // The step this ring last showed. It starts as the step the ring mounted on, so a new
  // ring appears in place; any later step change, including back to that first step, glides.
  const prevStepKey = useRef(stepKey);
  useEffect(() => {
    if (stepKey === prevStepKey.current) return;
    prevStepKey.current = stepKey;
    if (isSpotlight && entrancePhase(store.getSnapshot()) !== "pending") {
      setMoving(true);
    }
  }, [isSpotlight, stepKey, store]);

  // Full width, when the step's scrollToTarget said what it would do: the spotlight goes
  // straight to where the target will be, and stays there (still measuring underneath)
  // until the scroll and the glide have ended. Then it shows the measured rect, at once.
  const prediction = useStore(store, (s) => s.scrollPrediction ?? null);
  // A prediction with a `delay` is used only once it has started.
  const predicted =
    isSpotlight && prediction?.stepKey === stepKey && prediction.started
      ? prediction
      : null;
  const [released, setReleased] = useState<ScrollPrediction | null>(null);
  const held = predicted != null && released !== predicted;
  useEffect(() => {
    if (!held || !predicted) return;
    return afterTransitions(ringEl, predicted.duration, () => {
      setMoving(false);
      setReleased(predicted);
    });
  }, [held, predicted, ringEl]);

  useEffect(() => {
    void rect;
    window.clearTimeout(settleTimer.current);
    if (!moving || held) return;
    settleTimer.current = window.setTimeout(
      () => setMoving(false),
      transitionTimeout(ringEl, SPOTLIGHT_SETTLE_MS),
    );
  }, [moving, rect, ringEl, held]);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);

  useEffect(() => {
    void refreshTick;
    void specDep;
    const measure = () => {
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

  // Full width with scrollToTarget: from step entry until the step's prediction has started
  // (or the popover reports that there is none), the spotlight stays where the previous
  // step left it. Decided during render, so the new step's first render already holds.
  const predictionFor = useStore(store, (s) => s.predictionFor ?? null);
  const mayHold = useStore(
    store,
    (s) =>
      isSpotlight && s.fullWidthBoundary != null && !!s.options.scrollToTarget,
  );
  // The rect last drawn visibly, kept across steps. Null until the ring has shown one.
  const lastShown = useRef<Highlight | null>(null);
  const awaitingStart =
    isSpotlight && prediction?.stepKey === stepKey && !prediction.started;
  const holding =
    mayHold &&
    lastShown.current != null &&
    (predictionFor !== stepKey || awaitingStart);
  // With nothing to hold (a new ring, e.g. after a step with no target), the spotlight is
  // hidden until the step's result is known and any delay has ended. A delayed step's
  // spotlight is hidden where the prediction puts it, and appears there when it starts.
  const hiddenUntilStart =
    mayHold &&
    lastShown.current == null &&
    (predictionFor !== stepKey || awaitingStart);

  const shown = holding
    ? lastShown.current
    : hiddenUntilStart && prediction
      ? predictedHighlight(prediction)
      : held && predicted
        ? predictedHighlight(predicted)
        : rect;
  const hidden = entrance === "pending" || hiddenUntilStart;
  useLayoutEffect(() => {
    if (shown && !hiddenUntilStart) lastShown.current = shown;
  });
  if (!shown) return null;

  const perch = isSpotlight ? (opts.perch ?? null) : null;

  const motionClasses = clsx(
    // `held` too: the prediction can render before `moving` does, and must still glide.
    isSpotlight &&
      !hidden &&
      (moving || held) &&
      "coachmarks-outline-ring--moving",
    entrance === "running" && "coachmarks-outline-ring--entering",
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
          top: shown.top,
          left: shown.left,
          width: shown.width,
          height: shown.height,
          borderTopLeftRadius: shown.radii[0],
          borderTopRightRadius: shown.radii[1],
          borderBottomRightRadius: shown.radii[2],
          borderBottomLeftRadius: shown.radii[3],
          ...(hidden ? { opacity: 0 } : null),
        }}
      />
      {perch != null && (
        <Perch rect={shown} motionClasses={motionClasses} hidden={hidden}>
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
 *  in the prototype); it takes the spotlight's motion classes to glide (and enter) with it. It is
 *  decorative and `inert`, so nothing in it can take focus, clicks or keyboard input,
 *  whatever the app passes. */
function Perch({
  rect,
  motionClasses,
  hidden,
  children,
}: {
  rect: Highlight;
  motionClasses: string;
  hidden: boolean;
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
          ...(hidden ? { opacity: 0 } : null),
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}
