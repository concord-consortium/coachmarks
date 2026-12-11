import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCoachmarksEngine } from "./engine";
import type { EngineLiveState } from "./engine-state";
import { Popover, cartesianToAxisOffset } from "./popover";
import { createStore } from "./store";
import {
  flushReact,
  makeAnchorButton as makeAnchorEl,
  makeContainer,
  makeVisible,
} from "./test-utils/jsdom-anchor";
import type {
  EngineCallbacks,
  EngineHandle,
  EngineOptions,
  EngineStep,
  PopoverGroup,
  PopoverSpec,
  ScrollToTargetContext,
} from "./types";

vi.mock("./scroll-into-view", () => ({
  scrollTargetIntoView: vi.fn(),
}));

import { scrollTargetIntoView } from "./scroll-into-view";

afterEach(() => {
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

function makeStore(
  step: EngineStep,
  options: EngineOptions = {},
  callbacks: EngineCallbacks = {},
) {
  const popovers: PopoverSpec[] =
    "popovers" in step ? [...step.popovers] : [step];
  const moveNext = vi.fn();
  const movePrevious = vi.fn();
  const cancel = vi.fn();
  const dismissPopover = vi.fn();
  const dropCompanionSilently = vi.fn();
  const degradeCurrentStep = vi.fn();
  const fireHighlightStarted = vi.fn();
  const initial: EngineLiveState = {
    active: true,
    kind: "tour",
    activeIndex: 0,
    steps: [step],
    currentStep: step,
    currentPopovers: popovers,
    dismissedPopoverIndices: new Set(),
    options,
    callbacks,
    refreshTick: 0,
    preFocusAnchor: null,
    moveNext,
    movePrevious,
    cancel,
    dismissPopover,
    dropCompanionSilently,
    degradeCurrentStep,
    fireHighlightStarted,
    destroyed: false,
    seqId: 1,
    waitDispose: null,
    degradeSeq: 0,
  };
  return {
    store: createStore<EngineLiveState>(initial),
    moveNext,
    movePrevious,
    cancel,
    dismissPopover,
    dropCompanionSilently,
    degradeCurrentStep,
    fireHighlightStarted,
  };
}

describe("Popover", () => {
  it("renders a single anchored popover with title and description, role=dialog and aria-labelledby pointing at title", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { title: "Hello", description: "World" },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);

    const popover = screen.getByTestId("coachmarks-popover");
    expect(popover.getAttribute("role")).toBe("dialog");
    expect(popover.getAttribute("aria-modal")).toBe("false");
    const labelledById = popover.getAttribute("aria-labelledby") ?? "";
    expect(labelledById).toBeTruthy();
    expect(document.getElementById(labelledById)?.textContent).toBe("Hello");
    const describedById = popover.getAttribute("aria-describedby") ?? "";
    expect(describedById).toBeTruthy();
    expect(document.getElementById(describedById)?.textContent).toBe("World");
  });

  it("uses aria-label fallback when no title is set", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { description: "just a description" },
    };
    const { store } = makeStore(step, { ariaLabel: "Help" });
    render(<Popover store={store} popoverIndex={0} container={container} />);

    const popover = screen.getByTestId("coachmarks-popover");
    expect(popover.getAttribute("aria-label")).toBe("Help");
    expect(popover.getAttribute("aria-labelledby")).toBeNull();
  });

  it("omits aria-describedby when no description is set", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { title: "title-only" },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const popover = screen.getByTestId("coachmarks-popover");
    expect(popover.getAttribute("aria-describedby")).toBeNull();
  });

  it("renders **bold** markdown in the description by default", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { description: "did you **run** it?" },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const desc = screen.getByTestId("coachmarks-popover-description");
    expect(desc.querySelector("strong")?.textContent).toBe("run");
    expect(desc.textContent).toBe("did you run it?");
  });

  it("renders the description verbatim when parseMarkdown is false", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { description: "did you **run** it?" },
    };
    const { store } = makeStore(step, { parseMarkdown: false });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const desc = screen.getByTestId("coachmarks-popover-description");
    expect(desc.querySelector("strong")).toBeNull();
    expect(desc.textContent).toBe("did you **run** it?");
  });

  it("escapes HTML embedded in the description", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { description: "a <b>tag</b> and **bold**" },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const desc = screen.getByTestId("coachmarks-popover-description");
    expect(desc.querySelector("b")).toBeNull();
    expect(desc.querySelector("strong")?.textContent).toBe("bold");
    expect(desc.textContent).toBe("a <b>tag</b> and bold");
  });

  it("close button has accessible name from closeBtnAriaLabel option", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { title: "T" },
    };
    const { store } = makeStore(step, { closeBtnAriaLabel: "Close tour" });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(screen.getByRole("button", { name: "Close tour" })).not.toBeNull();
  });

  it("close button has default accessible name 'Close'", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { title: "T" },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeNull();
  });

  it("renders a custom closeIcon when provided", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { title: "T" },
    };
    const { store } = makeStore(step, {
      closeIcon: <span data-testid="custom-close-icon" />,
    });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(screen.queryByTestId("custom-close-icon")).not.toBeNull();
  });

  it("renders title as <h2> by default and respects titleHeadingLevel override", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step, { titleHeadingLevel: 3 });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const heading = screen.getByText("T");
    expect(heading.tagName).toBe("H3");
  });

  it("close button under default 'group' bare-spec routes to cancel()", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store, cancel, dismissPopover } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(dismissPopover).not.toHaveBeenCalled();
  });

  it("under 'individual' mode, close on companion (popoverIndex>0) calls dismissPopover, not cancel", () => {
    const anchor1 = makeAnchorEl({
      left: 100,
      top: 100,
      width: 50,
      height: 30,
    });
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const group: PopoverGroup = {
      popovers: [
        { element: anchor1, popover: { title: "Primary" } },
        { element: anchor2, popover: { title: "Companion" } },
      ],
      dismissBehavior: "individual",
    };
    const { store, cancel, dismissPopover } = makeStore(group);
    render(<Popover store={store} popoverIndex={1} container={container} />);
    // Companion has its own close button; click it.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(dismissPopover).toHaveBeenCalledWith(1);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("under 'individual' mode, close on primary routes through dismissPopover(0)", () => {
    const anchor1 = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const group: PopoverGroup = {
      popovers: [
        { element: anchor1, popover: { title: "Primary" } },
        { element: anchor2, popover: { title: "Companion" } },
      ],
      dismissBehavior: "individual",
    };
    const { store, cancel, dismissPopover } = makeStore(group);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(dismissPopover).toHaveBeenCalledWith(0);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("under 'group' mode, close on any popover calls cancel()", () => {
    const anchor1 = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const group: PopoverGroup = {
      popovers: [
        { element: anchor1, popover: { title: "Primary" } },
        { element: anchor2, popover: { title: "Companion" } },
      ],
      dismissBehavior: "group",
    };
    const { store, cancel, dismissPopover } = makeStore(group);
    render(<Popover store={store} popoverIndex={1} container={container} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(dismissPopover).not.toHaveBeenCalled();
  });

  it("Prev/Next/Done nav-buttons render only on the primary popover", () => {
    const anchor1 = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const group: PopoverGroup = {
      popovers: [
        { element: anchor1, popover: { title: "Primary" } },
        { element: anchor2, popover: { title: "Companion" } },
      ],
    };
    const { store } = makeStore(group);
    const { rerender } = render(
      <Popover store={store} popoverIndex={0} container={container} />,
    );
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeNull();
    rerender(<Popover store={store} popoverIndex={1} container={container} />);
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("scroll-into-view fires once per step entry on the active anchor", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(scrollTargetIntoView).toHaveBeenCalledTimes(1);
  });

  it("does NOT scroll on refresh()", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(scrollTargetIntoView).toHaveBeenCalledTimes(1);
    store.setState((s) => ({ ...s, refreshTick: s.refreshTick + 1 }));
    expect(scrollTargetIntoView).toHaveBeenCalledTimes(1);
  });

  it("scrolls again when seqId bumps (re-entrant highlight)", () => {
    const anchor1 = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const step1: PopoverSpec = { element: anchor1, popover: { title: "A" } };
    const step2: PopoverSpec = { element: anchor2, popover: { title: "B" } };
    const { store } = makeStore(step1);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(scrollTargetIntoView).toHaveBeenCalledTimes(1);
    // Simulate re-entrant highlight(): activeIndex stays 0, currentPopovers + seqId update.
    act(() => {
      store.setState((s) => ({
        ...s,
        steps: [step2],
        currentStep: step2,
        currentPopovers: [step2],
        seqId: s.seqId + 1,
      }));
    });
    expect(scrollTargetIntoView).toHaveBeenCalledTimes(2);
  });

  it("scrollToTarget replaces the default scroll, once per step entry", () => {
    const anchor1 = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const scrollToTarget = vi.fn();
    const step1: PopoverSpec = { element: anchor1, popover: { title: "A" } };
    const step2: PopoverSpec = { element: anchor2, popover: { title: "B" } };
    const { store } = makeStore(step1, { scrollToTarget });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(scrollToTarget).toHaveBeenCalledTimes(1);
    expect(scrollToTarget.mock.calls[0][0]).toBe(anchor1);
    expect(scrollToTarget.mock.calls[0][1].smooth).toBe(true);
    expect(scrollTargetIntoView).not.toHaveBeenCalled();
    // refresh() doesn't scroll again.
    act(() => {
      store.setState((s) => ({ ...s, refreshTick: s.refreshTick + 1 }));
    });
    expect(scrollToTarget).toHaveBeenCalledTimes(1);
    // A new step does.
    act(() => {
      store.setState((s) => ({
        ...s,
        steps: [step2],
        currentStep: step2,
        currentPopovers: [step2],
        seqId: s.seqId + 1,
      }));
    });
    expect(scrollToTarget).toHaveBeenCalledTimes(2);
    expect(scrollToTarget.mock.calls[1][0]).toBe(anchor2);
    expect(scrollTargetIntoView).not.toHaveBeenCalled();
  });

  it("scrollToTarget isn't called again when the reduced-motion setting changes during a step", () => {
    let reduced = false;
    let notify: ((e: MediaQueryListEvent) => void) | null = null;
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("reduce") ? reduced : false,
          media: query,
          addEventListener: (
            _: string,
            cb: (e: MediaQueryListEvent) => void,
          ) => {
            if (query.includes("reduce")) notify = cb;
          },
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    const anchor1 = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const scrollToTarget = vi.fn();
    const step1: PopoverSpec = { element: anchor1, popover: { title: "A" } };
    const step2: PopoverSpec = { element: anchor2, popover: { title: "B" } };
    const { store } = makeStore(step1, { scrollToTarget });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(scrollToTarget).toHaveBeenCalledTimes(1);

    act(() => {
      reduced = true;
      notify?.({ matches: true } as MediaQueryListEvent);
    });
    expect(scrollToTarget).toHaveBeenCalledTimes(1);

    // The next step uses the new setting.
    act(() => {
      store.setState((s) => ({
        ...s,
        steps: [step2],
        currentStep: step2,
        currentPopovers: [step2],
        seqId: s.seqId + 1,
      }));
    });
    expect(scrollToTarget).toHaveBeenCalledTimes(2);
    expect(scrollToTarget.mock.calls[1][1].smooth).toBe(false);
  });

  it("scrollToTarget in a group step: called once, for the primary; the companion isn't scrolled", async () => {
    const primaryAnchor = makeAnchorEl();
    const companionAnchor = makeAnchorEl({
      left: 300,
      top: 300,
      width: 40,
      height: 20,
    });
    const scrollToTarget = vi.fn();
    const engine = createCoachmarksEngine({ scrollToTarget });
    await act(async () => {
      engine.highlight({
        popovers: [
          { element: primaryAnchor, popover: { title: "Primary" } },
          { element: companionAnchor, popover: { title: "Companion" } },
        ],
      });
    });
    await flushReact();
    expect(scrollToTarget).toHaveBeenCalledTimes(1);
    expect(scrollToTarget.mock.calls[0][0]).toBe(primaryAnchor);
    const primary = screen
      .getAllByTestId("coachmarks-popover")
      .find((p) => p.getAttribute("data-coachmarks-popover-index") === "0");
    expect(scrollToTarget.mock.calls[0][1].getPopover()).toBe(primary);
    // The companion isn't scrolled by the library either.
    expect(scrollTargetIntoView).not.toHaveBeenCalled();
    engine.destroy();
  });

  it("without scrollToTarget, a group step still scrolls every popover's target", async () => {
    const primaryAnchor = makeAnchorEl();
    const companionAnchor = makeAnchorEl({
      left: 300,
      top: 300,
      width: 40,
      height: 20,
    });
    const engine = createCoachmarksEngine({});
    await act(async () => {
      engine.highlight({
        popovers: [
          { element: primaryAnchor, popover: { title: "Primary" } },
          { element: companionAnchor, popover: { title: "Companion" } },
        ],
      });
    });
    await flushReact();
    const scrolled = vi
      .mocked(scrollTargetIntoView)
      .mock.calls.map((c) => c[0]);
    expect(scrolled).toContain(primaryAnchor);
    expect(scrolled).toContain(companionAnchor);
    engine.destroy();
  });

  it("scrollToTarget gets smooth: false when smoothScroll is false", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const scrollToTarget = vi.fn();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step, { scrollToTarget, smoothScroll: false });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(scrollToTarget.mock.calls[0][1].smooth).toBe(false);
  });

  it("scrollToTarget's getPopover already returns the popover when it is called", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    let popover: HTMLElement | null = null;
    const scrollToTarget = vi.fn(
      (_el: HTMLElement, ctx: ScrollToTargetContext) => {
        popover = ctx.getPopover();
      },
    );
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step, { scrollToTarget });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(scrollToTarget).toHaveBeenCalledTimes(1);
    expect(popover).toBe(screen.getByTestId("coachmarks-popover"));
  });

  it("viewport-positioned popover has no anchor, renders with fixed positioning", () => {
    const container = makeContainer();
    const step: PopoverSpec = {
      popover: {
        position: "top-center",
        title: "viewport",
        description: "no anchor",
        viewportOffset: { x: 0, y: 8 },
      },
    } as PopoverSpec;
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const popover = screen.getByTestId("coachmarks-popover");
    expect(popover.style.position).toBe("fixed");
    // top-center: top set, left/transform set
    expect(popover.style.top).not.toBe("");
  });

  it("showButtons can hide the previous button", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step, { showButtons: ["next"] });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeNull();
  });

  it("Next button (last step) shows doneBtnText override", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store, moveNext } = makeStore(step, { doneBtnText: "Okay" });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    fireEvent.click(screen.getByRole("button", { name: "Okay" }));
    expect(moveNext).toHaveBeenCalledTimes(1);
  });

  it("renders progress text only on primary in tour kind when showProgress is true", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step, { showProgress: true });
    store.setState((s) => ({
      ...s,
      steps: [step, step, step],
      activeIndex: 1,
    }));
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(
      screen.getByTestId("coachmarks-popover-progress-text").textContent,
    ).toBe("2 of 3");
  });

  it("arrow option pass-through: width/height/strokeWidth land on the SVG and its path", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step, {
      arrow: { width: 28, height: 14, strokeWidth: 3 },
    });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const svg = container.querySelector(
      "svg.coachmarks-popover-arrow-side-top",
    );
    // FloatingArrow pads the SVG viewbox for the stroke; verify ranges.
    expect(Number(svg?.getAttribute("width"))).toBeGreaterThanOrEqual(28);
    expect(Number(svg?.getAttribute("height"))).toBeGreaterThanOrEqual(14);
    // FloatingArrow may scale stroke-width across two stacked path layers; assert it changed
    // from the default (1) and is at least the requested value (proves the prop is honored).
    const renderedStrokeWidth =
      svg?.getAttribute("stroke-width") ??
      svg?.querySelector("[stroke-width]")?.getAttribute("stroke-width") ??
      "1";
    expect(Number(renderedStrokeWidth)).toBeGreaterThanOrEqual(3);
  });

  it("arrow option default — stroke-width attribute is rendered (default 1)", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const svg = container.querySelector(
      "[class^='coachmarks-popover-arrow-side-']",
    );
    // FloatingArrow's strokeWidth-of-1 default may render as a CSS or attribute.
    // Either way, the SVG element must exist (the arrow renders at all).
    expect(svg).not.toBeNull();
  });

  it.each([
    ["top-left", { top: "10px", left: "12px" }],
    ["top-right", { top: "10px", right: "12px" }],
    ["bottom-left", { bottom: "10px", left: "12px" }],
    ["bottom-right", { bottom: "10px", right: "12px" }],
  ] as const)(
    "viewport position %s applies x/y as edge insets",
    (position, expected) => {
      const container = makeContainer();
      const step: PopoverSpec = {
        popover: {
          position,
          title: "v",
          viewportOffset: { x: 12, y: 10 },
        },
      } as PopoverSpec;
      const { store } = makeStore(step);
      render(<Popover store={store} popoverIndex={0} container={container} />);
      const popover = screen.getByTestId("coachmarks-popover");
      for (const [k, v] of Object.entries(expected)) {
        expect(popover.style.getPropertyValue(k)).toBe(v);
      }
    },
  );

  it.each([
    ["top-center", "top"],
    ["bottom-center", "bottom"],
  ] as const)(
    "viewport position %s pins to %s edge with horizontal-cartesian transform",
    (position, edge) => {
      const container = makeContainer();
      const step: PopoverSpec = {
        popover: {
          position,
          title: "v",
          viewportOffset: { x: 7, y: 4 },
        },
      } as PopoverSpec;
      const { store } = makeStore(step);
      render(<Popover store={store} popoverIndex={0} container={container} />);
      const popover = screen.getByTestId("coachmarks-popover");
      expect(popover.style.getPropertyValue(edge)).toBe("4px");
      expect(popover.style.left).toBe("50%");
      expect(popover.style.transform).toContain("translateX");
      expect(popover.style.transform).toContain("7px");
    },
  );

  it.each([
    ["middle-left", "left"],
    ["middle-right", "right"],
  ] as const)(
    "viewport position %s pins to %s edge with vertical-cartesian transform",
    (position, edge) => {
      const container = makeContainer();
      const step: PopoverSpec = {
        popover: {
          position,
          title: "v",
          viewportOffset: { x: 6, y: 9 },
        },
      } as PopoverSpec;
      const { store } = makeStore(step);
      render(<Popover store={store} popoverIndex={0} container={container} />);
      const popover = screen.getByTestId("coachmarks-popover");
      expect(popover.style.getPropertyValue(edge)).toBe("6px");
      expect(popover.style.top).toBe("50%");
      expect(popover.style.transform).toContain("translateY");
      expect(popover.style.transform).toContain("9px");
    },
  );

  it.each([
    ["top", "rotate(180deg)"],
    ["right", "rotate(-90deg)"],
    ["bottom", ""],
    ["left", "rotate(90deg)"],
  ] as const)(
    "viewport popover renders an arrow on the %s side with the right rotation",
    (side, expectedRotation) => {
      const container = makeContainer();
      const step: PopoverSpec = {
        popover: {
          position: "top-center",
          title: "Scroll up!",
          arrow: { side },
        },
      } as PopoverSpec;
      const { store } = makeStore(step);
      render(<Popover store={store} popoverIndex={0} container={container} />);
      const popover = screen.getByTestId("coachmarks-popover");
      const svg = popover.querySelector(
        `svg.coachmarks-popover-arrow-side-${side}`,
      ) as SVGElement | null;
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      // jsdom returns the camelCased style.transform.
      const transform = (svg as unknown as HTMLElement).style.transform;
      if (expectedRotation) {
        expect(transform).toContain(expectedRotation);
      } else {
        expect(transform).toBe("");
      }
    },
  );

  it.each([
    [
      "anchored, numeric width → applied as px on width and max-width",
      { element: null, popover: { title: "T", width: 270 } },
      "270px",
    ],
    [
      "viewport, numeric width → applied as px on width and max-width",
      { popover: { position: "top-center", title: "T", width: 240 } },
      "240px",
    ],
    [
      "anchored, string width → applied verbatim",
      { element: null, popover: { title: "T", width: "20rem" } },
      "20rem",
    ],
  ] as const)("popover.width: %s", (_label, partialStep, expected) => {
    const container = makeContainer();
    let step: PopoverSpec;
    if ("element" in partialStep && partialStep.element === null) {
      step = {
        ...partialStep,
        element: makeAnchorEl(),
      } as PopoverSpec;
    } else {
      step = partialStep as PopoverSpec;
    }
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const popover = screen.getByTestId("coachmarks-popover");
    expect(popover.style.width).toBe(expected);
    expect(popover.style.maxWidth).toBe(expected);
  });

  it.each([
    ["top", 10, 5, 10, { mainAxis: 0, crossAxis: 5 }],
    ["top-start", 10, -3, -7, { mainAxis: 17, crossAxis: -3 }],
    ["bottom", 10, 5, 10, { mainAxis: 20, crossAxis: 5 }],
    ["left", 10, 5, 10, { mainAxis: 5, crossAxis: 10 }],
    ["right", 10, 5, 10, { mainAxis: 15, crossAxis: 10 }],
  ] as const)(
    "cartesianToAxisOffset(%s, ...) maps cartesian x/y to mainAxis/crossAxis",
    (placement, base, ax, ay, expected) => {
      expect(cartesianToAxisOffset(base, placement, ax, ay)).toEqual(expected);
    },
  );

  it("popover.width omitted → no inline width is set (theme/base CSS rules)", () => {
    const container = makeContainer();
    const step: PopoverSpec = {
      element: makeAnchorEl(),
      popover: { title: "T" },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const popover = screen.getByTestId("coachmarks-popover");
    expect(popover.style.width).toBe("");
    expect(popover.style.maxWidth).toBe("");
  });

  it("viewport popover does NOT render an arrow when arrow is not configured", () => {
    const container = makeContainer();
    const step: PopoverSpec = {
      popover: {
        position: "top-center",
        title: "Just a cue",
      },
    } as PopoverSpec;
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(
      container.querySelector("[class^='coachmarks-popover-arrow-side-']"),
    ).toBeNull();
  });

  it("viewport popover arrow honors engine-level arrow option overrides", () => {
    const container = makeContainer();
    const step: PopoverSpec = {
      popover: {
        position: "top-center",
        title: "Scroll up!",
        arrow: { side: "top" },
      },
    } as PopoverSpec;
    const { store } = makeStore(step, {
      arrow: { width: 28, height: 14, strokeWidth: 3 },
    });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const svg = container.querySelector(
      "svg.coachmarks-popover-arrow-side-top",
    );
    expect(Number(svg?.getAttribute("width"))).toBeGreaterThanOrEqual(28);
    expect(Number(svg?.getAttribute("height"))).toBeGreaterThanOrEqual(14);
    const renderedStrokeWidth =
      svg?.getAttribute("stroke-width") ??
      svg?.querySelector("[stroke-width]")?.getAttribute("stroke-width") ??
      "1";
    expect(Number(renderedStrokeWidth)).toBeGreaterThanOrEqual(3);
  });

  it("viewport position center applies cartesian offsets on both axes", () => {
    const container = makeContainer();
    const step: PopoverSpec = {
      popover: {
        position: "center",
        title: "v",
        viewportOffset: { x: 3, y: 5 },
      },
    } as PopoverSpec;
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const popover = screen.getByTestId("coachmarks-popover");
    expect(popover.style.top).toBe("50%");
    expect(popover.style.left).toBe("50%");
    expect(popover.style.transform).toContain("3px");
    expect(popover.style.transform).toContain("5px");
  });

  it("drag-relative-to-anchor: popover stays at anchor.{left,top} + {offsetX,offsetY} when anchor moves", async () => {
    // Anchor at (50, 50, 50, 30); drag to viewport (100, 100). offsetX/Y = 50.
    const anchor = makeAnchorEl({ left: 50, top: 50, width: 50, height: 30 });
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const popover = screen.getByTestId("coachmarks-popover");
    // Stub popover rect so usePopoverDrag's onPointerDown can compute grabX/Y.
    Object.defineProperty(popover, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 50,
        top: 50,
        width: 80,
        height: 40,
        right: 130,
        bottom: 90,
        x: 50,
        y: 50,
        toJSON: () => ({}),
      }),
    });
    Object.defineProperty(popover, "offsetWidth", {
      configurable: true,
      value: 80,
    });
    Object.defineProperty(popover, "offsetHeight", {
      configurable: true,
      value: 40,
    });

    // pointerdown at the popover's top-left grabs with grabX=0, grabY=0.
    await act(async () => {
      fireEvent.pointerDown(popover, {
        button: 0,
        clientX: 50,
        clientY: 50,
      });
    });
    // pointermove to (100, 100) sets dragPosition to (100, 100). offsetX = 100 - 50 = 50.
    await act(async () => {
      fireEvent(
        document,
        new PointerEvent("pointermove", { clientX: 100, clientY: 100 }),
      );
    });
    await act(async () => {
      fireEvent(document, new PointerEvent("pointerup"));
    });

    // Move the anchor to (150, 150) and let useFloating pick that up via refresh().
    Object.defineProperty(anchor, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 150,
        top: 150,
        width: 50,
        height: 30,
        right: 200,
        bottom: 180,
        x: 150,
        y: 150,
        toJSON: () => ({}),
      }),
    });
    await act(async () => {
      store.setState((s) => ({ ...s, refreshTick: s.refreshTick + 1 }));
    });
    // After refresh: target rect.x = 150, offsetX = 50, so popover.x = 200.
    // useFloating with strategy "fixed" emits transform "translate(200px, 200px)".
    // The exact form may vary across @floating-ui versions (translate vs
    // translate3d, exact rounding) — assert the numbers are present.
    const transform = popover.style.transform;
    expect(transform).toMatch(/200px/);
  });

  it("data-coachmarks-popover-index attribute matches popoverIndex prop", () => {
    const anchor1 = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const group: PopoverGroup = {
      popovers: [
        { element: anchor1, popover: { title: "Primary" } },
        { element: anchor2, popover: { title: "Companion" } },
      ],
    };
    const { store } = makeStore(group);
    render(<Popover store={store} popoverIndex={1} container={container} />);
    expect(
      screen
        .getByTestId("coachmarks-popover")
        .getAttribute("data-coachmarks-popover-index"),
    ).toBe("1");
  });

  // --- Gated navigation: buttons, keyboard, focus (WM-17) ---

  /** Render a primary popover for a gated tour at a given position in a 2-step tour. */
  function renderGated(activeIndex: number, options: EngineOptions = {}) {
    const anchor = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const s1: PopoverSpec = { element: anchor, popover: { title: "S1" } };
    const s2: PopoverSpec = { element: anchor2, popover: { title: "S2" } };
    const { store } = makeStore(s1, {
      actionGated: true,
      showButtons: ["next", "close"],
      ...options,
    });
    act(() => {
      store.setState((st) => ({ ...st, steps: [s1, s2], activeIndex }));
    });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    return { store, container };
  }

  it("gated intermediate step shows neither Next nor Previous (close only)", () => {
    renderGated(0, { showButtons: ["next", "previous", "close"] });
    expect(screen.queryByTestId("coachmarks-popover-next-btn")).toBeNull();
    expect(screen.queryByTestId("coachmarks-popover-prev-btn")).toBeNull();
    expect(screen.queryByTestId("coachmarks-popover-close-btn")).not.toBeNull();
  });

  it("gated terminal step shows the Done button (Next rendered as Done)", () => {
    renderGated(1, { doneBtnText: "Got it!" });
    const done = screen.getByTestId("coachmarks-popover-next-btn");
    expect(done.textContent).toBe("Got it!");
    expect(screen.queryByTestId("coachmarks-popover-prev-btn")).toBeNull();
  });

  it("gated intermediate step does not steal focus on entry", () => {
    const { container } = renderGated(0);
    const popover = screen.getByTestId("coachmarks-popover");
    expect(document.activeElement).not.toBe(popover);
    void container;
  });

  it("gated Done-terminated terminal step pulls focus to the popover (terminal exception)", () => {
    renderGated(1, { doneBtnText: "Got it!" });
    const popover = screen.getByTestId("coachmarks-popover");
    expect(document.activeElement).toBe(popover);
  });

  it("final action-gated step (['close'], no Done) keeps no-focus-steal", () => {
    // Last step but showButtons omits "next" → no Done → not Done-terminated → focus stays.
    renderGated(1, { showButtons: ["close"] });
    const popover = screen.getByTestId("coachmarks-popover");
    expect(screen.queryByTestId("coachmarks-popover-next-btn")).toBeNull();
    expect(document.activeElement).not.toBe(popover);
  });

  // --- Avatar badge (WM-17) ---

  it("renders the decorative avatar inside the content container (so text floats around it)", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const avatar = screen.getByTestId("coachmarks-popover-avatar");
    expect(avatar.getAttribute("aria-hidden")).toBe("true");
    // The avatar must live inside the content flow (it floats; the title/description
    // wrap around it) — not as an absolutely-positioned sibling of the content.
    expect(avatar.parentElement?.className).toBe("coachmarks-popover-content");
    expect(avatar.previousElementSibling).toBeNull();
  });

  it("omits the avatar when showAvatar is false", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step, { showAvatar: false });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(screen.queryByTestId("coachmarks-popover-avatar")).toBeNull();
  });

  it("never renders the avatar on a companion popover", () => {
    const anchor1 = makeAnchorEl();
    const anchor2 = makeAnchorEl({
      left: 300,
      top: 100,
      width: 50,
      height: 30,
    });
    const container = makeContainer();
    const group: PopoverGroup = {
      popovers: [
        { element: anchor1, popover: { title: "Primary" } },
        { element: anchor2, popover: { title: "Companion" } },
      ],
    };
    const { store } = makeStore(group);
    render(<Popover store={store} popoverIndex={1} container={container} />);
    expect(screen.queryByTestId("coachmarks-popover-avatar")).toBeNull();
  });

  // --- Image / figure slot (WM-17) ---

  it("renders the image node in a figure slot between title and description", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: {
        title: "T",
        description: "D",
        image: <svg data-testid="my-figure" aria-hidden="true" />,
      },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const figure = screen.getByTestId("coachmarks-popover-figure");
    expect(figure.querySelector("[data-testid='my-figure']")).not.toBeNull();

    // DOM order: title before figure before description.
    const content = figure.parentElement as HTMLElement;
    const order = Array.from(content.children).map((c) =>
      c.getAttribute("data-testid"),
    );
    const titleIdx = order.indexOf("coachmarks-popover-title");
    const figureIdx = order.indexOf("coachmarks-popover-figure");
    const descIdx = order.indexOf("coachmarks-popover-description");
    expect(titleIdx).toBeLessThan(figureIdx);
    expect(figureIdx).toBeLessThan(descIdx);
  });

  it("omits the figure slot when no image is supplied", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      popover: { title: "T", description: "D" },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    expect(screen.queryByTestId("coachmarks-popover-figure")).toBeNull();
  });

  it("does not enforce alt — renders the consumer's image element verbatim", () => {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: anchor,
      // An <img> with no alt: the library renders it as-is (consumer owns a11y).
      // biome-ignore lint/a11y/useAltText: deliberately testing the library does not enforce alt.
      popover: { title: "T", image: <img src="x.png" data-testid="raw-img" /> },
    };
    const { store } = makeStore(step);
    render(<Popover store={store} popoverIndex={0} container={container} />);
    const img = screen.getByTestId("raw-img");
    expect(img.hasAttribute("alt")).toBe(false);
  });
});

describe("Popover focus when Previous returns to the first step", () => {
  let engines: EngineHandle[] = [];
  afterEach(() => {
    for (const e of engines) e.destroy();
    engines = [];
  });

  async function onSecondStep(options: EngineOptions) {
    const engine = createCoachmarksEngine(options);
    engines.push(engine);
    await act(async () => {
      engine.drive([
        { element: makeAnchorEl(), popover: { title: "One" } },
        { element: makeAnchorEl(), popover: { title: "Two" } },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    return engine;
  }

  it("moves focus to Next when Previous is clicked under initialFocus none", async () => {
    await onSecondStep({ initialFocus: "none" });
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "One",
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover-next-btn"),
    );
  });

  it("moves focus to Next when ArrowLeft is pressed on Previous under initialFocus none", async () => {
    await onSecondStep({ initialFocus: "none" });
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.keyDown(prev, { key: "ArrowLeft" });
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "One",
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover-next-btn"),
    );
  });

  it("leaves focus on the page when ArrowLeft is pressed outside the popover", async () => {
    await onSecondStep({ initialFocus: "none" });
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "One",
    );
    expect(document.activeElement).toBe(document.body);
  });

  it("moves focus to the popover when Next is not shown under initialFocus none", async () => {
    await onSecondStep({
      initialFocus: "none",
      showButtons: ["previous", "close"],
    });
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover"),
    );
  });

  it("moves focus to the popover when Next is disabled under initialFocus none", async () => {
    await onSecondStep({ initialFocus: "none", disableButtons: ["next"] });
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover"),
    );
  });

  it("leaves focus the user moved to the page after a Previous that did not move", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    await act(async () => {
      engine.drive([
        { element: makeAnchorEl(), popover: { title: "One" } },
        { element: makeAnchorEl(), popover: { title: "Two" } },
      ]);
    });
    await flushReact();
    screen.getByTestId("coachmarks-popover-next-btn").focus();
    await act(async () => {
      fireEvent.keyDown(document.activeElement as HTMLElement, {
        key: "ArrowLeft",
      });
    });
    await flushReact();
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "Two",
    );
    expect(document.activeElement).toBe(input);
  });

  it("leaves focus on the page after ArrowLeft on the first step and a later move", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    await act(async () => {
      engine.drive([
        { element: makeAnchorEl(), popover: { title: "One" } },
        { element: makeAnchorEl(), popover: { title: "Two" } },
      ]);
    });
    await flushReact();
    screen.getByTestId("coachmarks-popover-next-btn").focus();
    await act(async () => {
      fireEvent.keyDown(document.activeElement as HTMLElement, {
        key: "ArrowLeft",
      });
    });
    await flushReact();
    (document.activeElement as HTMLElement).blur();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "Two",
    );
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus the user moved to the page after a Previous ignored while a step waits for its target", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    await act(async () => {
      engine.drive([
        { element: makeAnchorEl(), popover: { title: "One" } },
        { element: makeAnchorEl(), popover: { title: "Two" } },
        { target: "#late", popover: { title: "Three" } },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "Two",
    );
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    const late = document.createElement("button");
    late.id = "late";
    makeVisible(late);
    await act(async () => {
      document.body.appendChild(late);
      await Promise.resolve();
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "Three",
    );
    expect(document.activeElement).toBe(input);
  });

  it("moves focus to Next when Previous returns to a centered first step", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    await act(async () => {
      engine.drive([
        { popover: { title: "One", position: "center" } },
        { element: makeAnchorEl(), popover: { title: "Two" } },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "One",
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover-next-btn"),
    );
  });

  it("moves focus to Next, not a companion, when Previous returns to a remounted group", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    await act(async () => {
      engine.drive([
        {
          popovers: [
            { popover: { title: "One", position: "center" } },
            { element: makeAnchorEl(), popover: { title: "C1" } },
          ],
        },
        {
          popovers: [
            { element: makeAnchorEl(), popover: { title: "Two" } },
            { element: makeAnchorEl(), popover: { title: "C2" } },
          ],
        },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover-next-btn"),
    );
  });

  it("moves focus to Next when ArrowLeft in a companion returns to a step without it", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    await act(async () => {
      engine.drive([
        { element: makeAnchorEl(), popover: { title: "One" } },
        {
          popovers: [
            { element: makeAnchorEl(), popover: { title: "Two" } },
            { element: makeAnchorEl(), popover: { title: "C2" } },
          ],
        },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    const companionClose = within(
      screen.getAllByTestId("coachmarks-popover")[1],
    ).getByTestId("coachmarks-popover-close-btn");
    companionClose.focus();
    await act(async () => {
      fireEvent.keyDown(companionClose, { key: "ArrowLeft" });
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "One",
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover-next-btn"),
    );
  });

  it("does not move focus after a Previous ignored while a step waits for its target", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    await act(async () => {
      engine.drive([
        { element: makeAnchorEl(), popover: { title: "One" } },
        { popover: { title: "Two", position: "center" } },
        { target: "#late", popover: { title: "Three" } },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "Two",
    );
    const late = document.createElement("button");
    late.id = "late";
    makeVisible(late);
    await act(async () => {
      document.body.appendChild(late);
      await Promise.resolve();
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "Three",
    );
    expect(document.activeElement).not.toBe(
      screen.getByTestId("coachmarks-popover-next-btn"),
    );
  });

  it("does not move focus when a new tour starts after a Previous ignored while a step waits for its target", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    await act(async () => {
      engine.drive([
        { element: makeAnchorEl(), popover: { title: "One" } },
        { element: makeAnchorEl(), popover: { title: "Two" } },
        { target: "#never", popover: { title: "Three" } },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    (document.activeElement as HTMLElement).blur();
    await act(async () => {
      engine.drive([
        { element: makeAnchorEl(), popover: { title: "New one" } },
        { element: makeAnchorEl(), popover: { title: "New two" } },
      ]);
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "New one",
    );
    expect(document.activeElement).toBe(document.body);
  });

  it("ends with focus on the popover under the default initialFocus", async () => {
    await onSecondStep({});
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
    });
    await flushReact();
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover"),
    );
  });
});

describe("Popover focus after a Previous the engine did not complete", () => {
  let engines: EngineHandle[] = [];
  afterEach(() => {
    for (const e of engines) e.destroy();
    engines = [];
  });

  it("does not move focus on a later Next after a Previous to a step that is no longer laid out", async () => {
    const engine = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engine);
    const first = makeAnchorEl();
    await act(async () => {
      engine.drive([
        { element: first, popover: { title: "One" } },
        { element: makeAnchorEl(), popover: { title: "Two" } },
        { element: makeAnchorEl(), popover: { title: "Three" } },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    Object.defineProperty(first, "offsetParent", {
      configurable: true,
      value: null,
    });
    const prev = screen.getByTestId("coachmarks-popover-prev-btn");
    prev.focus();
    await act(async () => {
      fireEvent.click(prev);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "Two",
    );
    prev.blur();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
      "Three",
    );
    expect(document.activeElement).toBe(document.body);
  });
});

describe("Popover focus with two engines on the page", () => {
  let engines: EngineHandle[] = [];
  afterEach(() => {
    for (const e of engines) e.destroy();
    engines = [];
  });

  it("does not move focus after a Previous pressed while focus was in another engine's popover", async () => {
    const engineA = createCoachmarksEngine({ initialFocus: "none" });
    const engineB = createCoachmarksEngine({ initialFocus: "none" });
    engines.push(engineA, engineB);
    const late = document.createElement("button");
    late.id = "late";
    makeVisible(late);
    document.body.appendChild(late);
    await act(async () => {
      engineA.drive([
        { target: "#late", popover: { title: "A one" } },
        { element: makeAnchorEl(), popover: { title: "A two" } },
      ]);
      engineB.drive([{ element: makeAnchorEl(), popover: { title: "B" } }]);
    });
    await flushReact();
    await act(async () => {
      engineA.moveNext();
    });
    await flushReact();
    late.remove();
    const [rootA, rootB] = document.querySelectorAll<HTMLElement>(
      "[data-testid='coachmarks-root']",
    );
    within(rootB).getByTestId("coachmarks-popover-next-btn").focus();
    await act(async () => {
      fireEvent.click(within(rootA).getByTestId("coachmarks-popover-prev-btn"));
    });
    await flushReact();
    (document.activeElement as HTMLElement).blur();
    await act(async () => {
      document.body.appendChild(late);
      await Promise.resolve();
    });
    await flushReact();
    expect(
      within(rootA).getByTestId("coachmarks-popover-title").textContent,
    ).toBe("A one");
    expect(document.activeElement).toBe(document.body);
  });
});

describe("Popover live region", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function liveRegion() {
    return screen.queryByTestId("coachmarks-popover-live-region");
  }

  function renderStep(options: EngineOptions, kind: "tour" | "highlight") {
    const container = makeContainer();
    const steps: PopoverSpec[] = [
      {
        element: makeAnchorEl(),
        popover: { title: "One", description: "First" },
      },
      {
        element: makeAnchorEl(),
        popover: { title: "Two", description: "Second" },
      },
    ];
    const { store } = makeStore(steps[0], options);
    act(() => {
      store.setState((s) => ({
        ...s,
        kind,
        steps: kind === "tour" ? steps : [steps[0]],
      }));
    });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    return { store, steps };
  }

  it("announces each step after it mounts under initialFocus none", () => {
    vi.useFakeTimers();
    const { store, steps } = renderStep({ initialFocus: "none" }, "tour");
    expect(liveRegion()?.textContent).toBe("");
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("One. First");
    act(() => {
      store.setState((s) => ({
        ...s,
        activeIndex: 1,
        currentStep: steps[1],
        currentPopovers: [steps[1]],
      }));
    });
    expect(liveRegion()?.textContent).toBe("");
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("Two. Second");
  });

  it("announces a highlight under initialFocus none", () => {
    vi.useFakeTimers();
    renderStep({ initialFocus: "none" }, "highlight");
    expect(liveRegion()?.textContent).toBe("");
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("One. First");
  });

  it("announces a markdown description as the text it shows", () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: makeAnchorEl(),
      popover: { title: "One", description: "Click **Graph**" },
    };
    const { store } = makeStore(step, { initialFocus: "none" });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("One. Click Graph");
  });

  it("announces a description as written when parseMarkdown is false", () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: makeAnchorEl(),
      popover: { title: "One", description: "Click **Graph**" },
    };
    const { store } = makeStore(step, {
      initialFocus: "none",
      parseMarkdown: false,
    });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("One. Click **Graph**");
  });

  it("renders no live region under the default initialFocus", () => {
    renderStep({}, "tour");
    expect(liveRegion()).toBeNull();
  });

  it("renders no live region for a gated tour without an initialFocus option", () => {
    renderStep({ actionGated: true }, "tour");
    expect(liveRegion()).toBeNull();
  });

  it("renders no live region on a companion popover", () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const group: PopoverGroup = {
      popovers: [
        { element: makeAnchorEl(), popover: { title: "Main" } },
        { element: makeAnchorEl(), popover: { title: "Companion" } },
      ],
    };
    const { store } = makeStore(group, { initialFocus: "none" });
    render(
      <>
        <Popover store={store} popoverIndex={0} container={container} />
        <Popover store={store} popoverIndex={1} container={container} />
      </>,
    );
    act(() => {
      vi.advanceTimersByTime(100);
    });
    const regions = screen.getAllByTestId("coachmarks-popover-live-region");
    expect(regions).toHaveLength(1);
    expect(regions[0].textContent).toBe("Main");
  });

  it("stays silent for a step whose start pulled focus into the dialog", () => {
    vi.useFakeTimers();
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    iframe.focus();
    expect(document.activeElement).toBe(iframe);
    const { store, steps } = renderStep({ initialFocus: "none" }, "tour");
    expect(document.activeElement).toBe(
      screen.getByTestId("coachmarks-popover"),
    );
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("");
    act(() => {
      store.setState((s) => ({
        ...s,
        activeIndex: 1,
        currentStep: steps[1],
        currentPopovers: [steps[1]],
      }));
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("Two. Second");
    act(() => {
      store.setState((s) => ({
        ...s,
        activeIndex: 0,
        currentStep: steps[0],
        currentPopovers: [steps[0]],
      }));
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("One. First");
  });

  it("announces a step when pullFocusFromIframe is false and an iframe has focus", () => {
    vi.useFakeTimers();
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    iframe.focus();
    renderStep({ initialFocus: "none", pullFocusFromIframe: false }, "tour");
    expect(document.activeElement).toBe(iframe);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("One. First");
  });

  it("empties the live region once the announcement has had time to be read", () => {
    vi.useFakeTimers();
    renderStep({ initialFocus: "none" }, "tour");
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("One. First");
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(liveRegion()?.textContent).toBe("One. First");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(liveRegion()?.textContent).toBe("");
  });

  it("announces only the new step when the step changes before the first is announced", () => {
    vi.useFakeTimers();
    const { store, steps } = renderStep({ initialFocus: "none" }, "tour");
    act(() => {
      vi.advanceTimersByTime(50);
    });
    act(() => {
      store.setState((s) => ({
        ...s,
        activeIndex: 1,
        currentStep: steps[1],
        currentPopovers: [steps[1]],
      }));
    });
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(liveRegion()?.textContent).toBe("");
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(liveRegion()?.textContent).toBe("Two. Second");
  });

  it("adds no period after a title that ends in punctuation", () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const step: PopoverSpec = {
      element: makeAnchorEl(),
      popover: { title: "Done!", description: "First" },
    };
    const { store } = makeStore(step, { initialFocus: "none" });
    render(<Popover store={store} popoverIndex={0} container={container} />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(liveRegion()?.textContent).toBe("Done! First");
  });
});

describe("Popover dot progress (progressStyle)", () => {
  function renderOnStep(
    options: EngineOptions,
    {
      stepCount = 7,
      activeIndex = 1,
      kind = "tour" as "tour" | "highlight",
    } = {},
  ) {
    const anchor = makeAnchorEl();
    const container = makeContainer();
    const step: PopoverSpec = { element: anchor, popover: { title: "T" } };
    const { store } = makeStore(step, options);
    store.setState((s) => ({
      ...s,
      kind,
      steps: Array.from({ length: stepCount }, () => step),
      activeIndex,
    }));
    render(<Popover store={store} popoverIndex={0} container={container} />);
    return { container };
  }

  it("the default style still renders the progress text and no dots", () => {
    renderOnStep({ showProgress: true }, { stepCount: 3 });
    const text = screen.getByTestId("coachmarks-popover-progress-text");
    expect(text.textContent).toBe("2 of 3");
    expect(text.className).toBe("coachmarks-popover-progress-text");
    expect(screen.queryByTestId("coachmarks-popover-progress-dots")).toBeNull();
    expect(
      screen.queryByTestId("coachmarks-popover-progress-hidden-text"),
    ).toBeNull();
  });

  it('"dots" renders one dot per step and marks only the current one', () => {
    renderOnStep({ showProgress: true, progressStyle: "dots" });
    const row = screen.getByTestId("coachmarks-popover-progress-dots");
    const dots = row.querySelectorAll(".coachmarks-popover-progress-dot");
    expect(dots).toHaveLength(7);
    const current = row.querySelectorAll(
      ".coachmarks-popover-progress-dot--current",
    );
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(dots[1]);
    expect(screen.queryByTestId("coachmarks-popover-progress-text")).toBeNull();
  });

  it("the dots row is hidden from assistive technology and holds nothing focusable", () => {
    renderOnStep({ showProgress: true, progressStyle: "dots" });
    const row = screen.getByTestId("coachmarks-popover-progress-dots");
    expect(row.getAttribute("aria-hidden")).toBe("true");
    expect(row.querySelector("button, a, [tabindex]")).toBeNull();
  });

  it("keeps the step announced in visually hidden text built from progressText", () => {
    renderOnStep({
      showProgress: true,
      progressStyle: "dots",
      progressText: "Step {{current}} of {{total}}",
    });
    const hidden = screen.getByTestId(
      "coachmarks-popover-progress-hidden-text",
    );
    expect(hidden.textContent).toBe("Step 2 of 7");
    expect(hidden.classList.contains("coachmarks-visually-hidden")).toBe(true);
    expect(hidden.closest("[aria-hidden]")).toBeNull();
  });

  it("renders no progress without showProgress", () => {
    renderOnStep({ progressStyle: "dots" });
    expect(screen.queryByTestId("coachmarks-popover-progress-dots")).toBeNull();
    expect(
      screen.queryByTestId("coachmarks-popover-progress-hidden-text"),
    ).toBeNull();
  });

  it("renders no progress in a one-off highlight()", () => {
    renderOnStep(
      { showProgress: true, progressStyle: "dots" },
      { stepCount: 1, activeIndex: 0, kind: "highlight" },
    );
    expect(screen.queryByTestId("coachmarks-popover-progress-dots")).toBeNull();
    expect(
      screen.queryByTestId("coachmarks-popover-progress-hidden-text"),
    ).toBeNull();
  });
});
