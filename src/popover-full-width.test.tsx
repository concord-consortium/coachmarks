import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCoachmarksEngine } from "./engine";
import {
  flushReact,
  makeAnchorButton as makeAnchor,
  makeLaidOutDiv,
} from "./test-utils/jsdom-anchor";
import type { CreateCoachmarksEngineArgs, EngineHandle } from "./types";

vi.mock("./scroll-into-view", () => ({ scrollTargetIntoView: vi.fn() }));

// jsdom has no layout. The card's width comes from its inline style, and its height from
// `cardHeight(width)`, so a test can make the height depend on the width it was measured at.
let cardHeight: (width: number) => number = () => 100;
const offsetWidthDesc = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetWidth",
);
const offsetHeightDesc = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetHeight",
);
function isCard(el: HTMLElement) {
  return el.getAttribute("data-testid") === "coachmarks-popover";
}

// jsdom has no ResizeObserver; this one records what it observes so a test can fire it.
const observers: FakeResizeObserver[] = [];
class FakeResizeObserver {
  targets = new Set<Element>();
  constructor(private cb: ResizeObserverCallback) {
    observers.push(this);
  }
  observe(el: Element) {
    this.targets.add(el);
  }
  unobserve(el: Element) {
    this.targets.delete(el);
  }
  disconnect() {
    this.targets.clear();
  }
  fire(el: Element) {
    if (!this.targets.has(el)) return;
    this.cb(
      [{ target: el } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
}

/** Wait real time inside act: the hold counts animation frames. */
async function wait(ms: number) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
  await flushReact();
}
/** Long enough for an unmoving target to settle (3 stable frames) and the card to place. */
const settle = () => wait(150);

/** Runs `fn` as a browser task would, outside act(), then lets only microtasks run: no
 *  other task, so no chance for the browser to paint. Returns where the spotlight and the
 *  card are drawn then. */
async function inOneTask(fn: () => void) {
  const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = g.IS_REACT_ACT_ENVIRONMENT;
  g.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    fn();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    return {
      spot: document.querySelector<HTMLElement>(
        ".coachmarks-outline-ring--spotlight",
      )?.style.top,
      card: screen.getByTestId("coachmarks-popover").style.top,
    };
  } finally {
    g.IS_REACT_ACT_ENVIRONMENT = before;
    await flushReact();
  }
}

async function fireResize(el: Element) {
  await act(async () => {
    for (const o of [...observers]) o.fire(el);
  });
  await flushReact();
}

const BOUNDARY = { left: 50, top: 100, width: 390, height: 800 };

let engines: EngineHandle[] = [];
beforeEach(() => {
  cardHeight = () => 100;
  observers.length = 0;
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return isCard(this) ? Number.parseFloat(this.style.width) || 0 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return isCard(this)
        ? cardHeight(Number.parseFloat(this.style.width) || 0)
        : 0;
    },
  });
});
afterEach(() => {
  for (const e of engines) {
    try {
      e.destroy();
    } catch {}
  }
  engines = [];
  vi.unstubAllGlobals();
  if (offsetWidthDesc)
    Object.defineProperty(
      HTMLElement.prototype,
      "offsetWidth",
      offsetWidthDesc,
    );
  if (offsetHeightDesc)
    Object.defineProperty(
      HTMLElement.prototype,
      "offsetHeight",
      offsetHeightDesc,
    );
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function makeEngine(args: CreateCoachmarksEngineArgs) {
  const engine = createCoachmarksEngine({ showOutlineRing: false, ...args });
  engines.push(engine);
  return engine;
}
function fullWidthEngine(
  boundary: HTMLElement,
  args: CreateCoachmarksEngineArgs = {},
) {
  return makeEngine({
    layout: "full-width",
    boundary: () => boundary,
    ...args,
  });
}

const card = () => screen.getByTestId("coachmarks-popover");
const cardPos = () => ({ top: card().style.top, left: card().style.left });
function arrowSide() {
  const svg = card().querySelector("svg[class^='coachmarks-popover-arrow']");
  return (
    svg?.getAttribute("class")?.replace("coachmarks-popover-arrow-side-", "") ??
    null
  );
}
const isSliding = () =>
  card().classList.contains("coachmarks-popover--sliding");

describe('layout: "full-width"', () => {
  it("spans the boundary's width and goes below a target that fits", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 200, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({
        element: anchor,
        popover: { title: "T", side: "left" },
      });
    });
    await settle();
    expect(card().style.width).toBe("366px");
    expect(card().style.maxWidth).toBe("366px");
    expect(card().style.position).toBe("fixed");
    expect(cardPos()).toEqual({ top: "254px", left: "62px" });
    // Below the target → the arrow is on the card's top edge, whatever the step's `side`.
    expect(arrowSide()).toBe("top");
  });

  it("beats popover.width", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 200, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({
        element: anchor,
        popover: { title: "T", width: 200 },
      });
    });
    await settle();
    expect(card().style.width).toBe("366px");
  });

  it("measures the card's height at its full width", async () => {
    // At full width the card is 100px tall and fits below; at any other width it would be
    // 700px tall and could not.
    cardHeight = (w) => (w === 366 ? 100 : 700);
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 500, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    expect(cardPos()).toEqual({ top: "554px", left: "62px" });
    expect(arrowSide()).toBe("top");
  });

  it("re-runs placement when the card's height changes, switching below to above", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 500, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    expect(arrowSide()).toBe("top");

    cardHeight = () => 400;
    await fireResize(card());
    // 540 + 14 + 400 > 900 - 12, so above, but no higher than the boundary's top + 10.
    expect(cardPos()).toEqual({ top: "110px", left: "62px" });
    expect(arrowSide()).toBe("bottom");
    expect(isSliding()).toBe(false);
  });

  it("pins the card at the boundary's top for a target too tall to fit alongside it", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 60, top: 150, width: 370, height: 700 });
    const engine = fullWidthEngine(boundary, { fullWidth: { topPadding: 70 } });
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    expect(cardPos()).toEqual({ top: "170px", left: "62px" });
    expect(arrowSide()).toBe("bottom");
  });

  it("clears the rect the step's ringRect returns", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 200, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({
        element: anchor,
        ringRect: (r) => ({
          top: r.top - 10,
          left: r.left,
          width: r.width,
          height: r.height + 30,
        }),
        popover: { title: "T" },
      });
    });
    await settle();
    // ringRect bottom = 190 + 70 = 260; + 14.
    expect(cardPos().top).toBe("274px");
  });

  it("keeps the card clear of the plain outline ring when it is drawn", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 200, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary, { showOutlineRing: true });
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    // The ring sits 2px (the default ring width) outside the target.
    expect(cardPos().top).toBe("256px");
  });

  it("turns dragging off", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 200, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    expect(card().classList.contains("coachmarks-popover--draggable")).toBe(
      false,
    );
  });

  it("follows a boundary resize with a new width", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 200, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    expect(card().style.width).toBe("366px");

    vi.spyOn(boundary, "getBoundingClientRect").mockReturnValue(
      new DOMRect(50, 100, 300, 800),
    );
    await fireResize(boundary);
    expect(card().style.width).toBe("276px");
  });

  it("keeps the arrow on the target when a boundary resize changes the card's width", async () => {
    // A 1px border on each side. As in a browser, clientWidth is read from the DOM, so
    // during a render it still has the width from before that render.
    const cardOnly = (el: HTMLElement, value: number) =>
      isCard(el) ? value : 0;
    vi.spyOn(HTMLElement.prototype, "clientLeft", "get").mockImplementation(
      function (this: HTMLElement) {
        return cardOnly(this, 1);
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
      function (this: HTMLElement) {
        return cardOnly(this, (Number.parseFloat(this.style.width) || 0) - 2);
      },
    );
    // The arrow's left is `calc(50% - 8px + <offset>px)` (8px is half the arrow's
    // width), which jsdom shortens to one number.
    const arrowLeft = () =>
      card().querySelector<SVGElement>("svg[class^='coachmarks-popover-arrow']")
        ?.style.left;
    const boundary = makeLaidOutDiv(BOUNDARY);
    // The target's center is at x = 140, which is 78px from the card's left edge (x = 62).
    const anchor = makeAnchor({ left: 100, top: 200, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    // The offset is from the center of the padding box: 78 - (1 + 364 / 2) = -105.
    expect(arrowLeft()).toBe("calc(50% - 113px)");

    vi.spyOn(boundary, "getBoundingClientRect").mockReturnValue(
      new DOMRect(50, 100, 300, 800),
    );
    await fireResize(boundary);
    // The card's own resize re-runs placement; its position doesn't change.
    await fireResize(card());
    expect(card().style.width).toBe("276px");
    expect(cardPos().left).toBe("62px");
    // 78 - (1 + 274 / 2) = -60.
    expect(arrowLeft()).toBe("calc(50% - 68px)");
  });

  it("re-places the card when only the boundary's height changes, switching below to above", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const anchor = makeAnchor({ left: 100, top: 500, width: 80, height: 40 });
    const engine = fullWidthEngine(boundary);
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    expect(cardPos().top).toBe("554px");
    expect(arrowSide()).toBe("top");

    // The boundary ends at 600 now: 540 + 14 + 100 > 600 - 12, so the card goes above.
    vi.spyOn(boundary, "getBoundingClientRect").mockReturnValue(
      new DOMRect(50, 100, 390, 500),
    );
    await fireResize(boundary);
    expect(cardPos().top).toBe(`${500 - 14 - 100}px`);
    expect(arrowSide()).toBe("bottom");
    expect(isSliding()).toBe(false);
  });

  describe("refresh()", () => {
    async function placed() {
      const boundary = makeLaidOutDiv(BOUNDARY);
      let top = 200;
      const anchor = makeAnchor({ left: 100, top, width: 80, height: 40 });
      vi.spyOn(anchor, "getBoundingClientRect").mockImplementation(
        () => new DOMRect(100, top, 80, 40),
      );
      const engine = fullWidthEngine(boundary);
      await act(async () => {
        engine.highlight({ element: anchor, popover: { title: "T" } });
      });
      await settle();
      expect(cardPos().top).toBe("254px");
      return {
        engine,
        moveTo: (t: number) => {
          top = t;
        },
      };
    }

    it("re-places the card at once, without waiting for the target to settle", async () => {
      const { engine, moveTo } = await placed();
      moveTo(300);
      await act(async () => {
        engine.refresh();
      });
      await flushReact();
      expect(cardPos().top).toBe(`${300 + 40 + 14}px`);
      expect(isSliding()).toBe(false);
    });

    it("called on every scroll, it doesn't stop the card following the target", async () => {
      const { engine, moveTo } = await placed();
      for (const t of [280, 260, 240]) {
        moveTo(t);
        await act(async () => {
          engine.refresh();
          window.dispatchEvent(new Event("scroll"));
        });
        await flushReact();
        expect(cardPos().top).toBe(`${t + 40 + 14}px`);
      }
    });
  });

  describe("a step with no target", () => {
    it("is centered in the boundary with no arrow, ignoring its position and arrow", async () => {
      const boundary = makeLaidOutDiv(BOUNDARY);
      const engine = fullWidthEngine(boundary);
      await act(async () => {
        engine.highlight({
          popover: {
            position: "top-left",
            title: "T",
            arrow: { side: "top" },
          },
        });
      });
      await settle();
      expect(card().style.width).toBe("366px");
      // 100 + 800 / 2 - 100 / 2
      expect(cardPos()).toEqual({ top: "450px", left: "62px" });
      expect(card().style.transform).toBe("");
      expect(arrowSide()).toBeNull();
    });

    it("re-centers when a scrolling ancestor of the boundary scrolls", async () => {
      const scroller = document.createElement("div");
      scroller.style.overflow = "auto";
      document.body.appendChild(scroller);
      const boundary = makeLaidOutDiv(BOUNDARY);
      scroller.appendChild(boundary);
      const engine = fullWidthEngine(boundary);
      await act(async () => {
        engine.highlight({ popover: { position: "center", title: "T" } });
      });
      await settle();
      expect(cardPos().top).toBe("450px");

      vi.spyOn(boundary, "getBoundingClientRect").mockReturnValue(
        new DOMRect(50, -200, 390, 800),
      );
      await act(async () => {
        scroller.dispatchEvent(new Event("scroll"));
      });
      await flushReact();
      expect(cardPos().top).toBe("150px");
      expect(isSliding()).toBe(false);
    });
  });

  describe("moving between steps", () => {
    async function driveThree(
      args: CreateCoachmarksEngineArgs = {},
      a2 = makeAnchor({ left: 70, top: 300, width: 120, height: 40 }),
    ) {
      const boundary = makeLaidOutDiv(BOUNDARY);
      const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
      const engine = fullWidthEngine(boundary, args);
      await act(async () => {
        engine.drive([
          { element: a1, popover: { title: "One" } },
          { popover: { position: "center", title: "Two" } },
          { element: a2, popover: { title: "Three" } },
        ]);
      });
      await settle();
      return engine;
    }
    async function next(engine: EngineHandle) {
      await act(async () => {
        engine.moveNext();
      });
      await flushReact();
    }

    it("keeps one card element across steps with and without a target", async () => {
      const engine = await driveThree();
      const first = card();
      expect(cardPos().top).toBe("164px");
      await next(engine);
      await settle();
      expect(card()).toBe(first);
      expect(cardPos().top).toBe("450px");
      await next(engine);
      await settle();
      expect(card()).toBe(first);
      expect(cardPos().top).toBe("354px");
    });

    it("slides to each new step, but not on the first step", async () => {
      const engine = await driveThree();
      expect(isSliding()).toBe(false);
      await next(engine);
      await settle();
      expect(isSliding()).toBe(true);
    });

    it("ends the slide on transitionend", async () => {
      const engine = await driveThree();
      await next(engine);
      await settle();
      expect(isSliding()).toBe(true);
      await act(async () => {
        fireEvent.transitionEnd(card());
      });
      expect(isSliding()).toBe(false);
    });

    it("lets a slide longer than the default fallback run to the end", async () => {
      const style = document.createElement("style");
      style.textContent =
        ".coachmarks-popover--sliding { transition-duration: 1.5s; }";
      document.head.appendChild(style);
      try {
        const engine = await driveThree();
        await next(engine);
        await settle();
        expect(isSliding()).toBe(true);
        // Past the 1s fallback, but the 1.5s slide isn't over yet (no transitionend).
        await wait(1000);
        expect(isSliding()).toBe(true);
        // 1.5s + 50ms.
        await wait(600);
        expect(isSliding()).toBe(false);
      } finally {
        style.remove();
      }
    });

    it("holds the card at its last position while the next target is still moving", async () => {
      // The third step's target keeps moving (as during a smooth scroll) until `moving` is
      // cleared.
      const a2 = makeAnchor({ left: 70, top: 300, width: 120, height: 40 });
      let moving = true;
      let top = 700;
      vi.spyOn(a2, "getBoundingClientRect").mockImplementation(() => {
        if (moving) top -= 10;
        return new DOMRect(70, top, 120, 40);
      });
      const engine = await driveThree({}, a2);
      await next(engine);
      await settle();
      expect(cardPos().top).toBe("450px");

      await next(engine);
      await wait(120);
      // Content is the new step's; the position is still the last step's.
      expect(screen.getByTestId("coachmarks-popover-title").textContent).toBe(
        "Three",
      );
      expect(cardPos().top).toBe("450px");

      moving = false;
      await settle();
      expect(cardPos().top).toBe(`${top + 40 + 14}px`);
      expect(isSliding()).toBe(true);
    });

    describe("a scroll during the slide", () => {
      async function slideToThird() {
        let top = 300;
        const a2 = makeAnchor({ left: 70, top, width: 120, height: 40 });
        vi.spyOn(a2, "getBoundingClientRect").mockImplementation(
          () => new DOMRect(70, top, 120, 40),
        );
        const engine = await driveThree({}, a2);
        await next(engine);
        await settle();
        await next(engine);
        await settle();
        expect(cardPos().top).toBe("354px");
        expect(isSliding()).toBe(true);
        return {
          scrollTo: async (newTop: number) => {
            top = newTop;
            await act(async () => {
              window.dispatchEvent(new Event("scroll"));
            });
            await flushReact();
          },
        };
      }

      it("ends the slide when it moves the target: the card follows at once", async () => {
        const { scrollTo } = await slideToThird();
        await scrollTo(250);
        expect(cardPos().top).toBe(`${250 + 40 + 14}px`);
        expect(isSliding()).toBe(false);
      });

      it("keeps the slide when the target hasn't moved", async () => {
        const { scrollTo } = await slideToThird();
        await scrollTo(300);
        expect(cardPos().top).toBe("354px");
        expect(isSliding()).toBe(true);
      });
    });

    it("does not slide under prefers-reduced-motion", async () => {
      vi.spyOn(window, "matchMedia").mockImplementation(
        (query: string) =>
          ({
            matches: query.includes("reduce"),
            media: query,
            addEventListener: () => {},
            removeEventListener: () => {},
          }) as unknown as MediaQueryList,
      );
      const engine = await driveThree();
      await next(engine);
      await settle();
      expect(cardPos().top).toBe("450px");
      expect(isSliding()).toBe(false);
    });

    it("does not slide with animate: false", async () => {
      const engine = await driveThree({ animate: false });
      await next(engine);
      await settle();
      expect(cardPos().top).toBe("450px");
      expect(isSliding()).toBe(false);
    });

    it("is hidden until the first step is placed", async () => {
      const boundary = makeLaidOutDiv(BOUNDARY);
      const engine = fullWidthEngine(boundary);
      await act(async () => {
        engine.highlight({ element: makeAnchor(), popover: { title: "T" } });
      });
      expect(card().style.opacity).toBe("0");
      await settle();
      expect(card().style.opacity).toBe("");
    });

    it("fires onHighlightStarted once per step, after the card is placed", async () => {
      const onHighlightStarted = vi.fn();
      const boundary = makeLaidOutDiv(BOUNDARY);
      const engine = fullWidthEngine(boundary, { onHighlightStarted });
      await act(async () => {
        engine.drive([
          { element: makeAnchor(), popover: { title: "One" } },
          { popover: { position: "center", title: "Two" } },
        ]);
      });
      expect(onHighlightStarted).not.toHaveBeenCalled();
      await settle();
      expect(onHighlightStarted).toHaveBeenCalledTimes(1);
      await next(engine);
      expect(onHighlightStarted).toHaveBeenCalledTimes(1);
      await settle();
      expect(onHighlightStarted).toHaveBeenCalledTimes(2);
      expect(onHighlightStarted.mock.calls[1][2]).toEqual({
        state: { activeIndex: 1 },
      });
    });
  });
});

describe('layout: "full-width" with a scrollToTarget that says what it will do', () => {
  // Step 1's target (a1) stays still. Step 2's target (a2) starts at `top2` = 700; the
  // app's scroll will move it up by 400, to 300. With the spotlight's 6px padding, its
  // highlight there is top 294, height 52, so the card goes below it at 294 + 52 + 14 = 360.
  let top2 = 700;
  const spot = () =>
    document.querySelector<HTMLElement>(".coachmarks-outline-ring--spotlight");
  const spotTop = () => spot()?.style.top;
  const gliding = () =>
    spot()?.classList.contains("coachmarks-outline-ring--moving") ?? false;
  const SCROLL = { distance: 400, duration: 200 };

  function anchors() {
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    const a2 = makeAnchor({ left: 70, top: 700, width: 120, height: 40 });
    vi.spyOn(a2, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(70, top2, 120, 40),
    );
    return { a1, a2 };
  }
  async function driveTwo(args: CreateCoachmarksEngineArgs = {}) {
    top2 = 700;
    const { a1, a2 } = anchors();
    const scrollToTarget = vi.fn((el: HTMLElement) =>
      el === a2 ? SCROLL : undefined,
    );
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget,
      ...args,
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { element: a2, popover: { title: "Two" } },
      ]);
    });
    await settle();
    expect(cardPos().top).toBe("170px");
    return { engine, scrollToTarget };
  }
  async function next(engine: EngineHandle) {
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
  }
  async function scrollTo(top: number) {
    top2 = top;
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
    });
    await flushReact();
  }

  it("moves the card and the spotlight to where the target will be, in the step-change frame", async () => {
    const { engine } = await driveTwo();
    await next(engine);
    // No animation frame has run: there is no hold.
    expect(cardPos().top).toBe("360px");
    expect(isSliding()).toBe(true);
    expect(spotTop()).toBe("294px");
    expect(gliding()).toBe(true);
  });

  it("moves the card in the same task as the spotlight, so no frame shows one without the other", async () => {
    const { engine } = await driveTwo();
    const moved = await inOneTask(() => engine.moveNext());
    expect(moved).toEqual({ spot: "294px", card: "360px" });
  });

  it("doesn't move them on a scroll during the glide", async () => {
    const { engine } = await driveTwo();
    await next(engine);
    await scrollTo(500);
    expect(cardPos().top).toBe("360px");
    expect(spotTop()).toBe("294px");
    await act(async () => {
      engine.refresh();
    });
    expect(cardPos().top).toBe("360px");
    expect(spotTop()).toBe("294px");
  });

  it("follows the target again once the scroll and the glide have ended", async () => {
    const { engine } = await driveTwo();
    await next(engine);
    await scrollTo(300);
    await wait(300);
    expect(cardPos().top).toBe("360px");
    expect(spotTop()).toBe("294px");
    expect(gliding()).toBe(false);
    await scrollTo(250);
    expect(cardPos().top).toBe("310px");
    expect(spotTop()).toBe("244px");
  });

  it("corrects a prediction that was off, without a glide", async () => {
    const { engine } = await driveTwo();
    await next(engine);
    await scrollTo(302);
    await wait(300);
    expect(cardPos().top).toBe("362px");
    expect(isSliding()).toBe(false);
    expect(spotTop()).toBe("296px");
    expect(gliding()).toBe(false);
  });

  it("moves the perch with the spotlight", async () => {
    const { engine } = await driveTwo({ perch: <span /> });
    await next(engine);
    const perch = screen.getByTestId("coachmarks-spotlight-perch");
    expect(perch.style.top).toBe("294px");
    expect(perch.classList.contains("coachmarks-outline-ring--moving")).toBe(
      true,
    );
    await scrollTo(500);
    expect(perch.style.top).toBe("294px");
  });

  it("places the first step's card at once, and getPopover() already returns it", async () => {
    top2 = 700;
    const { a2 } = anchors();
    let popover: HTMLElement | null = null;
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget: (_el, ctx) => {
        popover = ctx.getPopover();
        return SCROLL;
      },
    });
    await act(async () => {
      engine.highlight({ element: a2, popover: { title: "Two" } });
    });
    await flushReact();
    expect(popover).toBe(card());
    expect(cardPos().top).toBe("360px");
    expect(card().style.opacity).toBe("");
    expect(spotTop()).toBe("294px");
  });

  it("moves without a glide or a slide under animate: false", async () => {
    const { engine } = await driveTwo({ animate: false });
    await next(engine);
    expect(cardPos().top).toBe("360px");
    expect(isSliding()).toBe(false);
    expect(spotTop()).toBe("294px");
    expect(
      spot()?.classList.contains("coachmarks-outline-ring--reduced-motion"),
    ).toBe(true);
  });

  it("doesn't reuse a step's prediction when the tour comes back to that step", async () => {
    // Step 1's first visit predicts a 50px scroll that never happens. Step 2 has no
    // target, so the spotlight is removed and drawn afresh on the way back.
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    let calls = 0;
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget: () =>
        calls++ === 0 ? { distance: 50, duration: 200 } : undefined,
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { popover: { position: "center", title: "Two" } },
      ]);
    });
    await flushReact();
    expect(spotTop()).toBe("64px");
    await next(engine);
    expect(spot()).toBeNull();
    await act(async () => {
      engine.movePrevious();
    });
    await flushReact();
    expect(spotTop()).toBe("114px");
  });

  it("calls scrollToTarget again when the tour comes back through a step with no target", async () => {
    // a1 starts at 120 (spotlight 114); a later scroll moves it to 200 (spotlight 194).
    let top1 = 120;
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    vi.spyOn(a1, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(350, top1, 60, 30),
    );
    const scrollToTarget = vi.fn(() => undefined);
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget,
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { popover: { position: "center", title: "Two" } },
      ]);
    });
    await settle();
    await next(engine);
    await settle();
    await act(async () => {
      engine.movePrevious();
    });
    await settle();
    expect(scrollToTarget).toHaveBeenCalledTimes(2);
    expect(spotTop()).toBe("114px");
    // The spotlight follows the target again, as the card does.
    top1 = 200;
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
    });
    await settle();
    expect(spotTop()).toBe("194px");
    expect(cardPos().top).toBe("250px");
  });

  it("keeps following the target after moving away and back in one go", async () => {
    let top1 = 120;
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    vi.spyOn(a1, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(350, top1, 60, 30),
    );
    const { a2 } = anchors();
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget: () => undefined,
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { element: a2, popover: { title: "Two" } },
      ]);
    });
    await settle();
    // Both moves before React renders: it sees no step change.
    await act(async () => {
      engine.moveNext();
      engine.movePrevious();
    });
    await settle();
    expect(spotTop()).toBe("114px");
    top1 = 200;
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
    });
    await settle();
    expect(spotTop()).toBe("194px");
    expect(cardPos().top).toBe("250px");
  });

  it("asks for the scroll again after moving away and back in one go", async () => {
    // onDeselected fires for the step left, and the app may cancel its scroll there, so the
    // step's scroll is requested again.
    const { a1, a2 } = anchors();
    const calls: string[] = [];
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget: (el) => {
        calls.push(el === a1 ? "a1" : "a2");
      },
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { element: a2, popover: { title: "Two" } },
      ]);
    });
    await settle();
    expect(calls).toEqual(["a1"]);
    await act(async () => {
      engine.moveNext();
      engine.movePrevious();
    });
    await settle();
    // Once more for a1, and not for a2, which React never rendered.
    expect(calls).toEqual(["a1", "a1"]);
  });

  it("moves the card in the same task as the spotlight when the scroll is asked for again", async () => {
    const { engine } = await driveTwo();
    await next(engine);
    await scrollTo(300);
    await settle();
    // The user scrolls step 2's target away again, then the app moves away and back in one
    // go. The scroll asked for again brings the target back to 300.
    await scrollTo(700);
    await settle();
    const moved = await inOneTask(() => {
      engine.movePrevious();
      engine.moveNext();
    });
    expect(moved).toEqual({ spot: "294px", card: "360px" });
  });

  describe("when scrollToTarget returns nothing, or not { distance, duration }", () => {
    const ignored: [string, CreateCoachmarksEngineArgs["scrollToTarget"]][] = [
      ["nothing", () => undefined],
      ["no duration", () => ({ distance: 400 })],
      [
        "a duration that isn't a number",
        () => ({ distance: 400, duration: Number.NaN }),
      ],
      [
        "a distance that isn't a number",
        () => ({ distance: Number.NaN, duration: 200 }),
      ],
      ["a number", () => 400],
    ];
    it.each(ignored)(
      "holds the card until the target stops moving, and the spotlight follows it (%s)",
      async (_name, scrollToTarget) => {
        const { engine } = await driveTwo({ scrollToTarget });
        await next(engine);
        expect(cardPos().top).toBe("170px");
        expect(spotTop()).toBe("694px");
        await scrollTo(500);
        expect(cardPos().top).toBe("170px");
        expect(spotTop()).toBe("494px");
        await settle();
        expect(cardPos().top).toBe("560px");
      },
    );
  });

  describe("in the default layout", () => {
    it("ignores the return value: the spotlight follows the target", async () => {
      top2 = 700;
      const { a1, a2 } = anchors();
      const engine = makeEngine({
        spotlight: true,
        scrollToTarget: () => SCROLL,
      });
      await act(async () => {
        engine.drive([
          { element: a1, popover: { title: "One" } },
          { element: a2, popover: { title: "Two" } },
        ]);
      });
      await settle();
      await next(engine);
      expect(spotTop()).toBe("694px");
      await scrollTo(500);
      expect(spotTop()).toBe("494px");
    });
  });
});

describe('layout: "full-width" with a scrollToTarget that returns a delay', () => {
  // Step 1's target (a1) puts the card at 170. Step 2's (a2) is at 700; a 400px scroll puts
  // the card at 360. Step 3's (a3) is at 400; a 50px scroll puts the card at 410. The app's
  // scroll isn't run: the library never scrolls for these steps, so a test moves a2 itself.
  // The spotlight (6px padding) is at 114 on step 1, 694 on a2 before the scroll, 294 on a2
  // after it, and 344 on a3 after its scroll.
  type Result = ReturnType<
    NonNullable<CreateCoachmarksEngineArgs["scrollToTarget"]>
  >;
  const DELAYED = { distance: 400, duration: 200, delay: 300 };

  async function driveThree(
    results: { a2?: Result; a3?: Result } = {},
    args: CreateCoachmarksEngineArgs = {},
  ) {
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    top2 = 700;
    const a2 = makeAnchor({ left: 70, top: 700, width: 120, height: 40 });
    vi.spyOn(a2, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(70, top2, 120, 40),
    );
    const a3 = makeAnchor({ left: 70, top: 400, width: 120, height: 40 });
    const onHighlightStarted = vi.fn();
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      onHighlightStarted,
      scrollToTarget: (el) =>
        el === a2
          ? (results.a2 ?? DELAYED)
          : el === a3
            ? results.a3
            : undefined,
      ...args,
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { element: a2, popover: { title: "Two" } },
        { element: a3, popover: { title: "Three" } },
      ]);
    });
    await settle();
    expect(cardPos().top).toBe("170px");
    onHighlightStarted.mockClear();
    return { engine, onHighlightStarted, a2 };
  }
  async function next(engine: EngineHandle) {
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
  }
  const title = () =>
    card().querySelector(".coachmarks-popover-title")?.textContent;
  let top2 = 700;
  async function scrollTo(top: number) {
    top2 = top;
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
    });
    await flushReact();
  }
  const spot = () =>
    document.querySelector<HTMLElement>(".coachmarks-outline-ring--spotlight");
  const spotTop = () => spot()?.style.top;
  const gliding = () =>
    spot()?.classList.contains("coachmarks-outline-ring--moving") ?? false;
  /** Every `top` `el` is drawn at from now on, including ones replaced in the same frame. */
  function recordTops(el: HTMLElement) {
    const tops: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        tops.push(/top: ([^;]+);/.exec(r.oldValue ?? "")?.[1] ?? "");
      }
    });
    observer.observe(el, {
      attributeFilter: ["style"],
      attributeOldValue: true,
    });
    return async () => {
      await flushReact();
      for (const r of observer.takeRecords()) {
        tops.push(/top: ([^;]+);/.exec(r.oldValue ?? "")?.[1] ?? "");
      }
      observer.disconnect();
      return [...tops, el.style.top];
    };
  }

  it("holds the spotlight and the perch from the step's first render until the delay ends", async () => {
    const { engine } = await driveThree({}, { perch: <span /> });
    const perch = screen.getByTestId("coachmarks-spotlight-perch");
    expect(spotTop()).toBe("114px");
    const spotTops = recordTops(spot() as HTMLElement);
    const perchTops = recordTops(perch);
    await next(engine);
    expect(spotTop()).toBe("114px");
    expect(perch.style.top).toBe("114px");
    await wait(200);
    expect(spotTop()).toBe("114px");
    expect(perch.style.top).toBe("114px");
    // The step's own target, or the scroll, can't move it during the hold.
    await scrollTo(650);
    expect(spotTop()).toBe("114px");
    // Never the new target's rect, not even for one render.
    expect(new Set(await spotTops())).toEqual(new Set(["114px"]));
    expect(new Set(await perchTops())).toEqual(new Set(["114px"]));
  });

  it("starts the spotlight, the perch and the card together when the delay ends", async () => {
    const { engine } = await driveThree({}, { perch: <span /> });
    const perch = screen.getByTestId("coachmarks-spotlight-perch");
    await next(engine);
    await wait(250);
    expect(spotTop()).toBe("114px");
    expect(cardPos().top).toBe("170px");
    await wait(100);
    expect(spotTop()).toBe("294px");
    expect(gliding()).toBe(true);
    expect(perch.style.top).toBe("294px");
    expect(perch.classList.contains("coachmarks-outline-ring--moving")).toBe(
      true,
    );
    expect(cardPos().top).toBe("360px");
    expect(isSliding()).toBe(true);
  });

  it("starts the card in the same task as the spotlight when the delay ends", async () => {
    // Capture the start timer, so the test can run it as the browser would: as a task.
    const realSetTimeout = window.setTimeout;
    let start: (() => void) | null = null;
    vi.spyOn(window, "setTimeout").mockImplementation(((
      fn: () => void,
      ms?: number,
    ) => {
      if (ms === DELAYED.delay && !start) {
        start = fn;
        return 0;
      }
      return realSetTimeout(fn, ms);
    }) as typeof window.setTimeout);
    const { engine } = await driveThree();
    await next(engine);
    vi.mocked(window.setTimeout).mockRestore();
    expect(start).not.toBeNull();
    expect(spotTop()).toBe("114px");
    expect(cardPos().top).toBe("170px");
    const moved = await inOneTask(() => (start as unknown as () => void)());
    expect(moved).toEqual({ spot: "294px", card: "360px" });
  });

  it("doesn't follow the target until the delay and the scroll have ended", async () => {
    const { engine } = await driveThree();
    await next(engine);
    await wait(350);
    // The app's scroll, under way.
    await scrollTo(500);
    expect(spotTop()).toBe("294px");
    expect(cardPos().top).toBe("360px");
    await scrollTo(300);
    // Released after the scroll (200ms) and the glides: then it follows again.
    await wait(400);
    expect(gliding()).toBe(false);
    await scrollTo(250);
    expect(spotTop()).toBe("244px");
    expect(cardPos().top).toBe("310px");
  });

  it("holds the spotlight, then glides from the old target to the new one, when the distance is 0", async () => {
    const { engine } = await driveThree({
      a2: { distance: 0, duration: 450, delay: 300 },
    });
    await next(engine);
    await wait(200);
    expect(spotTop()).toBe("114px");
    await wait(150);
    expect(spotTop()).toBe("694px");
    expect(gliding()).toBe(true);
  });

  it("doesn't show step 2's target when step 3 comes during the delay", async () => {
    const { engine } = await driveThree({
      a3: { distance: 50, duration: 200, delay: 300 },
    });
    const tops = recordTops(spot() as HTMLElement);
    await next(engine);
    await wait(150);
    await next(engine);
    await wait(200);
    expect(spotTop()).toBe("114px");
    await wait(150);
    expect(spotTop()).toBe("344px");
    expect(new Set(await tops())).toEqual(new Set(["114px", "344px"]));
  });

  it("hides a new spotlight until the delay ends, after a step with no target", async () => {
    top2 = 700;
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    const a2 = makeAnchor({ left: 70, top: 700, width: 120, height: 40 });
    vi.spyOn(a2, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(70, top2, 120, 40),
    );
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      perch: <span />,
      scrollToTarget: (el) => (el === a2 ? DELAYED : undefined),
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { popover: { position: "center", title: "Two" } },
        { element: a2, popover: { title: "Three" } },
      ]);
    });
    await settle();
    await next(engine);
    await settle();
    expect(spot()).toBeNull();
    const centered = cardPos().top;

    // Every state a spotlight is drawn in from here on: "hidden", or its top when visible.
    const drawn: string[] = [];
    const stateOf = (style: string) =>
      /opacity: 0/.test(style)
        ? "hidden"
        : (/top: ([^;]+);/.exec(style)?.[1] ?? "");
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as HTMLElement;
        if (r.type === "attributes" && el.matches(".coachmarks-outline-ring")) {
          drawn.push(stateOf(r.oldValue ?? ""));
        }
        for (const n of r.addedNodes) {
          const ring =
            n instanceof HTMLElement
              ? n.matches(".coachmarks-outline-ring")
                ? n
                : n.querySelector<HTMLElement>(".coachmarks-outline-ring")
              : null;
          if (ring) drawn.push("added");
        }
      }
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributeFilter: ["style"],
      attributeOldValue: true,
    });

    await next(engine);
    const perch = screen.getByTestId("coachmarks-spotlight-perch");
    expect(spot()?.style.opacity).toBe("0");
    expect(perch.style.opacity).toBe("0");
    expect(gliding()).toBe(false);
    expect(cardPos().top).toBe(centered);
    await wait(200);
    expect(spot()?.style.opacity).toBe("0");
    expect(cardPos().top).toBe(centered);
    await wait(150);
    // Appears in place, where the scroll will leave the target, with the card.
    expect(spot()?.style.opacity).toBe("");
    expect(spotTop()).toBe("294px");
    expect(perch.style.opacity).toBe("");
    expect(cardPos().top).toBe("360px");

    await flushReact();
    observer.disconnect();
    drawn.push(stateOf(spot()?.getAttribute("style") ?? ""));
    // It was never visible anywhere but where it appears.
    expect(new Set(drawn.filter((d) => d !== "added"))).toEqual(
      new Set(["hidden", "294px"]),
    );
  });

  it("keeps a new spotlight hidden when the next step comes during its delay", async () => {
    // A step with no target, then a2 (delayed), then a3 (delayed) during a2's delay. a2's
    // target is skipped: the spotlight must never show it, and first appears at a3's
    // predicted rect (344).
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    const a2 = makeAnchor({ left: 70, top: 700, width: 120, height: 40 });
    const a3 = makeAnchor({ left: 70, top: 400, width: 120, height: 40 });
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      perch: <span />,
      scrollToTarget: (el) =>
        el === a2
          ? DELAYED
          : el === a3
            ? { distance: 50, duration: 200, delay: 300 }
            : undefined,
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { popover: { position: "center", title: "Two" } },
        { element: a2, popover: { title: "Three" } },
        { element: a3, popover: { title: "Four" } },
      ]);
    });
    await settle();
    await next(engine);
    await settle();
    expect(spot()).toBeNull();

    // Every state a spotlight is drawn in from here on: "hidden", or its top when visible.
    const drawn: string[] = [];
    const stateOf = (style: string) =>
      /opacity: 0/.test(style)
        ? "hidden"
        : (/top: ([^;]+);/.exec(style)?.[1] ?? "");
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as HTMLElement;
        if (r.type === "attributes" && el.matches(".coachmarks-outline-ring")) {
          drawn.push(stateOf(r.oldValue ?? ""));
        }
      }
    });
    observer.observe(document.body, {
      subtree: true,
      attributeFilter: ["style"],
      attributeOldValue: true,
    });

    await next(engine);
    expect(spot()?.style.opacity).toBe("0");
    await wait(150);
    await next(engine);
    expect(title()).toBe("Four");
    const perch = screen.getByTestId("coachmarks-spotlight-perch");
    expect(spot()?.style.opacity).toBe("0");
    expect(perch.style.opacity).toBe("0");
    await wait(200);
    expect(spot()?.style.opacity).toBe("0");
    await wait(150);
    expect(spot()?.style.opacity).toBe("");
    expect(spotTop()).toBe("344px");
    expect(perch.style.opacity).toBe("");
    expect(cardPos().top).toBe("410px");

    await flushReact();
    observer.disconnect();
    drawn.push(stateOf(spot()?.getAttribute("style") ?? ""));
    // Hidden until it appears at a3's predicted rect: never visible anywhere else.
    expect(new Set(drawn)).toEqual(new Set(["hidden", "344px"]));
  });

  it("lets a glide and a slide in progress go on during the delay", async () => {
    const { engine } = await driveThree(
      {
        a2: { distance: 400, duration: 200 },
        a3: { distance: 50, duration: 200, delay: 300 },
      },
      { perch: <span /> },
    );
    const perch = screen.getByTestId("coachmarks-spotlight-perch");
    await next(engine);
    expect(gliding()).toBe(true);
    expect(isSliding()).toBe(true);
    // Next again during step 2's glide and slide: they keep their classes, so the CSS
    // transitions go on toward step 2's positions, which are what is held.
    await next(engine);
    expect(title()).toBe("Three");
    expect(spotTop()).toBe("294px");
    expect(gliding()).toBe(true);
    expect(perch.style.top).toBe("294px");
    expect(perch.classList.contains("coachmarks-outline-ring--moving")).toBe(
      true,
    );
    expect(cardPos().top).toBe("360px");
    expect(isSliding()).toBe(true);
    // Then they move to step 3 when the delay ends.
    await wait(350);
    expect(spotTop()).toBe("344px");
    expect(gliding()).toBe(true);
    expect(cardPos().top).toBe("410px");
    expect(isSliding()).toBe(true);
  });

  it("shows the spotlight at once on the tour's first step", async () => {
    top2 = 700;
    const a2 = makeAnchor({ left: 70, top: 700, width: 120, height: 40 });
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget: () => DELAYED,
    });
    await act(async () => {
      engine.drive([{ element: a2, popover: { title: "Two" } }]);
    });
    await flushReact();
    expect(spotTop()).toBe("294px");
    // Visible, not held hidden for a delay.
    expect(spot()?.style.opacity).toBe("");
  });

  it("stops holding the spotlight at once when scrollToTarget returns nothing", async () => {
    const { engine } = await driveThree(
      {},
      { scrollToTarget: () => undefined },
    );
    await next(engine);
    expect(spotTop()).toBe("694px");
  });

  it("holds the card where it was, with the new content, until the delay ends", async () => {
    const { engine } = await driveThree();
    await next(engine);
    expect(title()).toBe("Two");
    expect(cardPos().top).toBe("170px");
    expect(isSliding()).toBe(false);
    await wait(200);
    expect(cardPos().top).toBe("170px");
    await wait(150);
    expect(cardPos().top).toBe("360px");
    expect(isSliding()).toBe(true);
  });

  it("fires onHighlightStarted once, after the delay", async () => {
    const { engine, onHighlightStarted } = await driveThree();
    await next(engine);
    await wait(200);
    expect(onHighlightStarted).not.toHaveBeenCalled();
    await wait(400);
    expect(onHighlightStarted).toHaveBeenCalledTimes(1);
  });

  it("holds, then slides from the old target to the new one, when the distance is 0", async () => {
    const { engine } = await driveThree({
      a2: { distance: 0, duration: 450, delay: 300 },
    });
    await next(engine);
    await wait(200);
    expect(cardPos().top).toBe("170px");
    await wait(150);
    expect(cardPos().top).toBe("760px");
    expect(isSliding()).toBe(true);
  });

  it("fires onHighlightStarted again on a Back to the last step during the delay", async () => {
    const { engine, onHighlightStarted } = await driveThree();
    await next(engine);
    await wait(100);
    await act(async () => {
      engine.movePrevious();
    });
    await settle();
    expect(title()).toBe("One");
    expect(cardPos().top).toBe("170px");
    expect(onHighlightStarted).toHaveBeenCalledTimes(1);
    // Step 2 never started, so it never fires.
    await wait(300);
    expect(onHighlightStarted).toHaveBeenCalledTimes(1);
  });

  it("fires onHighlightStarted after the delay on a Back to a step with a delay of its own", async () => {
    // a1 and a2 both ask for a delay. a1's is ignored on the tour's first step, but
    // honored on the return to it.
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    const a2 = makeAnchor({ left: 70, top: 700, width: 120, height: 40 });
    const onHighlightStarted = vi.fn();
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      onHighlightStarted,
      scrollToTarget: (el) =>
        el === a1 ? { distance: 0, duration: 200, delay: 300 } : DELAYED,
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { element: a2, popover: { title: "Two" } },
      ]);
    });
    await settle();
    expect(onHighlightStarted).toHaveBeenCalledTimes(1);
    onHighlightStarted.mockClear();
    await next(engine);
    await wait(100);
    await act(async () => {
      engine.movePrevious();
    });
    await flushReact();
    expect(title()).toBe("One");
    // a1's own delay is running: not yet.
    await wait(200);
    expect(onHighlightStarted).not.toHaveBeenCalled();
    await wait(200);
    expect(onHighlightStarted).toHaveBeenCalledTimes(1);
  });

  it("drops the pending start when the step changes during the delay", async () => {
    const { engine, onHighlightStarted } = await driveThree({
      a3: { distance: 50, duration: 200, delay: 300 },
    });
    await next(engine);
    await wait(150);
    await next(engine);
    expect(title()).toBe("Three");
    expect(cardPos().top).toBe("170px");
    // Step 2's start would have come here.
    await wait(200);
    expect(cardPos().top).toBe("170px");
    expect(onHighlightStarted).not.toHaveBeenCalled();
    await wait(150);
    expect(cardPos().top).toBe("410px");
    expect(onHighlightStarted).toHaveBeenCalledTimes(1);
  });

  it("applies a later step's result with no delay at once", async () => {
    const { engine } = await driveThree({
      a3: { distance: 50, duration: 200 },
    });
    await next(engine);
    await wait(150);
    await next(engine);
    expect(cardPos().top).toBe("410px");
  });

  it("cancels the pending start on destroy(), with no errors", async () => {
    const errors = vi.spyOn(console, "error");
    const { engine, onHighlightStarted } = await driveThree();
    // Note the start timer's id, to check that destroy() clears it.
    const realSetTimeout = window.setTimeout;
    let startId: number | undefined;
    vi.spyOn(window, "setTimeout").mockImplementation(((
      fn: () => void,
      ms?: number,
    ) => {
      const id = realSetTimeout(fn, ms);
      if (ms === DELAYED.delay && startId === undefined) startId = id;
      return id;
    }) as typeof window.setTimeout);
    const clearTimeout = vi.spyOn(window, "clearTimeout");
    await next(engine);
    expect(startId).toBeDefined();
    await act(async () => {
      engine.destroy();
    });
    await flushReact();
    expect(clearTimeout).toHaveBeenCalledWith(startId);
    await wait(400);
    expect(onHighlightStarted).not.toHaveBeenCalled();
    // This file's tests log React's act() warnings anyway; anything else is a failure.
    const other = errors.mock.calls.filter(
      ([msg]) => !String(msg).includes("not wrapped in act"),
    );
    expect(other).toEqual([]);
  });

  it("tells scrollToTarget whether a delay will be honored (canDelay)", async () => {
    const a1 = makeAnchor({ left: 350, top: 120, width: 60, height: 30 });
    const a2 = makeAnchor({ left: 70, top: 700, width: 120, height: 40 });
    const seen: [string, boolean][] = [];
    const record: CreateCoachmarksEngineArgs["scrollToTarget"] = (
      el,
      { canDelay },
    ) => {
      seen.push([el === a1 ? "a1" : "a2", canDelay]);
    };
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget: record,
    });
    await act(async () => {
      engine.drive([
        { element: a1, popover: { title: "One" } },
        { element: a2, popover: { title: "Two" } },
      ]);
    });
    await settle();
    await next(engine);
    await settle();
    await act(async () => {
      engine.highlight({ element: a1, popover: { title: "One" } });
    });
    await settle();
    // The tour's first step: no; the next step: yes; highlight(): no.
    expect(seen).toEqual([
      ["a1", false],
      ["a2", true],
      ["a1", false],
    ]);

    // The default layout never honors a delay.
    seen.length = 0;
    const floating = makeEngine({ scrollToTarget: record });
    await act(async () => {
      floating.drive([
        { element: a1, popover: { title: "One" } },
        { element: a2, popover: { title: "Two" } },
      ]);
    });
    await settle();
    await act(async () => {
      floating.moveNext();
    });
    await settle();
    expect(seen).toEqual([
      ["a1", false],
      ["a2", false],
    ]);
  });

  it("ignores a delay on the tour's first step", async () => {
    const a2 = makeAnchor({ left: 70, top: 700, width: 120, height: 40 });
    const engine = fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      scrollToTarget: () => DELAYED,
    });
    await act(async () => {
      engine.drive([{ element: a2, popover: { title: "Two" } }]);
    });
    await flushReact();
    expect(cardPos().top).toBe("360px");
  });

  it("ignores a delay in highlight()", async () => {
    const { engine, a2 } = await driveThree();
    await act(async () => {
      engine.highlight({ element: a2, popover: { title: "Two" } });
    });
    await flushReact();
    expect(cardPos().top).toBe("360px");
  });

  const ignored: [string, unknown][] = [
    ["not a number", Number.NaN],
    ["negative", -5],
    ["zero", 0],
    ["a string", "300"],
  ];
  it.each(ignored)("ignores a delay that is %s", async (_name, delay) => {
    const { engine } = await driveThree({
      a2: { distance: 400, duration: 200, delay } as Result,
    });
    await next(engine);
    // No timer or animation frame has run.
    expect(cardPos().top).toBe("360px");
  });

  it("caps a delay at 2000ms", async () => {
    const { engine } = await driveThree({
      a2: { distance: 400, duration: 200, delay: 5000 },
    });
    await next(engine);
    await wait(1850);
    expect(cardPos().top).toBe("170px");
    await wait(300);
    expect(cardPos().top).toBe("360px");
  });
});

describe('layout: "full-width" with entrance', () => {
  // a1's card goes below its spotlight at 120 + 30 + 6 + 14 = 170; a2's at
  // 400 + 40 + 6 + 14 = 460.
  const spot = () =>
    document.querySelector<HTMLElement>(".coachmarks-outline-ring--spotlight");
  const cardEntering = () =>
    card().classList.contains("coachmarks-popover--entering");
  const spotEntering = () =>
    spot()?.classList.contains("coachmarks-outline-ring--entering") ?? false;

  // jsdom has no AnimationEvent, so React listens for the prefixed name there.
  async function animationEnd(el: Element) {
    await act(async () => {
      el.dispatchEvent(new Event("webkitAnimationEnd", { bubbles: true }));
    });
  }

  function steps() {
    return [
      {
        element: makeAnchor({ left: 350, top: 120, width: 60, height: 30 }),
        popover: { title: "One" },
      },
      {
        element: makeAnchor({ left: 70, top: 400, width: 120, height: 40 }),
        popover: { title: "Two" },
      },
    ];
  }
  function entranceEngine(args: CreateCoachmarksEngineArgs = {}) {
    return fullWidthEngine(makeLaidOutDiv(BOUNDARY), {
      spotlight: true,
      entrance: true,
      ...args,
    });
  }
  async function start(args: CreateCoachmarksEngineArgs = {}) {
    const engine = entranceEngine(args);
    await act(async () => {
      engine.drive(steps());
    });
    return engine;
  }
  function preferReducedMotion() {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("reduce"),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
  }

  it("hides the card and the spotlight until the card is placed, then starts both together", async () => {
    // Step animation frames by hand, to see each frame of the hold.
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    await start({ perch: <span /> });
    const perch = screen.getByTestId("coachmarks-spotlight-perch");
    expect(card().style.opacity).toBe("0");
    expect(spot()?.style.opacity).toBe("0");
    expect(perch.style.opacity).toBe("0");
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
    let placedOnFrame = -1;
    for (let i = 0; i < 10 && placedOnFrame < 0; i++) {
      await act(async () => {
        for (const cb of frames.splice(0)) cb(performance.now());
      });
      await flushReact();
      const shown = card().style.opacity !== "0";
      // Never one without the other.
      expect(cardEntering()).toBe(shown);
      expect(spotEntering()).toBe(shown);
      expect(spot()?.style.opacity).toBe(shown ? "" : "0");
      if (shown) placedOnFrame = i;
    }
    expect(placedOnFrame).toBeGreaterThan(0);
    expect(cardPos().top).toBe("170px");
    expect(perch.classList.contains("coachmarks-outline-ring--entering")).toBe(
      true,
    );
    expect(perch.style.opacity).toBe("");
    // The first step doesn't glide or slide in.
    expect(isSliding()).toBe(false);
    expect(spot()?.classList.contains("coachmarks-outline-ring--moving")).toBe(
      false,
    );
  });

  it("keeps the card queryable by role and focused while it enters", async () => {
    await start({ blockPage: true });
    expect(screen.getByRole("dialog")).toBe(card());
    await settle();
    expect(cardEntering()).toBe(true);
    expect(screen.getByRole("dialog")).toBe(card());
    expect(document.activeElement).toBe(card());
  });

  it("ends on the card's animationend", async () => {
    await start();
    await settle();
    expect(cardEntering()).toBe(true);
    // One from inside the card doesn't count.
    await animationEnd(card().querySelector("h2") as HTMLElement);
    expect(cardEntering()).toBe(true);
    await animationEnd(card());
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
    expect(card().style.opacity).toBe("");
    expect(spot()?.style.opacity).toBe("");
  });

  it("ends by the fallback timer when no animationend comes", async () => {
    await start();
    await settle();
    expect(cardEntering()).toBe(true);
    await wait(1100);
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
  });

  it("doesn't run on later steps, which glide and slide as before", async () => {
    const engine = await start();
    await settle();
    await animationEnd(card());
    await act(async () => {
      engine.moveNext();
    });
    await settle();
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
    expect(isSliding()).toBe(true);
    expect(spot()?.classList.contains("coachmarks-outline-ring--moving")).toBe(
      true,
    );
  });

  it("runs on the step placed first when moveTo() follows drive() at once", async () => {
    const engine = entranceEngine();
    await act(async () => {
      engine.drive(steps());
      engine.moveTo(1);
    });
    expect(card().style.opacity).toBe("0");
    expect(spot()?.style.opacity).toBe("0");
    await settle();
    // Placed for step 2 (400 + 40 + 6 + 14), with no slide or glide from step 1.
    expect(cardPos().top).toBe("460px");
    expect(screen.getByRole("dialog", { name: "Two" })).toBe(card());
    expect(cardEntering()).toBe(true);
    expect(spotEntering()).toBe(true);
    expect(isSliding()).toBe(false);
    expect(spot()?.classList.contains("coachmarks-outline-ring--moving")).toBe(
      false,
    );
  });

  it("glides and slides to the next step when Next comes during the entrance, and the fade goes on", async () => {
    const engine = await start({ perch: <span /> });
    await settle();
    expect(cardEntering()).toBe(true);
    await act(async () => {
      engine.moveNext();
    });
    await settle();
    const perch = screen.getByTestId("coachmarks-spotlight-perch");
    // Step 2: 400 + 40 + 6 + 14.
    expect(cardPos().top).toBe("460px");
    expect(isSliding()).toBe(true);
    expect(spot()?.classList.contains("coachmarks-outline-ring--moving")).toBe(
      true,
    );
    expect(perch.classList.contains("coachmarks-outline-ring--moving")).toBe(
      true,
    );
    expect(cardEntering()).toBe(true);
    expect(spotEntering()).toBe(true);
    await animationEnd(card());
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
  });

  it("drops a slide from the last tour when drive() comes during it", async () => {
    const engine = await start();
    await settle();
    await animationEnd(card());
    await act(async () => {
      engine.moveNext();
    });
    await settle();
    expect(isSliding()).toBe(true);
    const first = card();
    await act(async () => {
      engine.drive(steps());
    });
    await settle();
    // The same card element, entering its first step with no slide.
    expect(card()).toBe(first);
    expect(cardPos().top).toBe("170px");
    expect(cardEntering()).toBe(true);
    expect(isSliding()).toBe(false);
  });

  it("is used up by a first step that falls back to the default layout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const boundary = makeLaidOutDiv(BOUNDARY);
    let hasBoundary = false;
    const engine = makeEngine({
      layout: "full-width",
      boundary: () => (hasBoundary ? boundary : null),
      spotlight: true,
      entrance: true,
    });
    await act(async () => {
      engine.drive(steps());
    });
    await settle();
    // Step 1 shows at once, in the default layout.
    expect(spot()?.style.opacity).toBe("");
    expect(cardEntering()).toBe(false);
    hasBoundary = true;
    await act(async () => {
      engine.moveNext();
    });
    // Step 2 has a boundary: the spotlight stays shown and glides, with no entrance.
    expect(spot()?.style.opacity).toBe("");
    expect(spot()?.classList.contains("coachmarks-outline-ring--moving")).toBe(
      true,
    );
    await settle();
    expect(cardPos().top).toBe("460px");
    expect(card().style.opacity).toBe("");
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
  });

  it("is ended by a step with no boundary during the fade, so a later step doesn't fade in", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const boundary = makeLaidOutDiv(BOUNDARY);
    let hasBoundary = true;
    const engine = makeEngine({
      layout: "full-width",
      boundary: () => (hasBoundary ? boundary : null),
      spotlight: true,
      entrance: true,
    });
    const [s1, s2] = steps();
    const s3 = {
      element: makeAnchor({ left: 70, top: 200, width: 120, height: 40 }),
      popover: { title: "Three" },
    };
    await act(async () => {
      engine.drive([s1, s2, s3]);
    });
    await settle();
    expect(cardEntering()).toBe(true);
    // Next during the fade, to a step with no boundary (the default layout).
    hasBoundary = false;
    await act(async () => {
      engine.moveNext();
    });
    await settle();
    expect(spotEntering()).toBe(false);
    // Back to a boundary: no entrance.
    hasBoundary = true;
    await act(async () => {
      engine.moveNext();
    });
    await settle();
    expect(screen.getByRole("dialog", { name: "Three" })).toBe(card());
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
  });

  it("runs again on the next drive() of the same engine", async () => {
    const engine = await start();
    await settle();
    await animationEnd(card());
    await act(async () => {
      engine.drive(steps());
    });
    expect(card().style.opacity).toBe("0");
    await settle();
    expect(cardEntering()).toBe(true);
  });

  it("works with a scrollToTarget that says what it will do", async () => {
    const engine = entranceEngine({
      scrollToTarget: () => ({ distance: 0, duration: 0 }),
    });
    await act(async () => {
      engine.drive(steps());
    });
    await flushReact();
    expect(cardPos().top).toBe("170px");
    expect(cardEntering()).toBe(true);
    expect(spotEntering()).toBe(true);
  });

  it("just shows them under prefers-reduced-motion", async () => {
    preferReducedMotion();
    await start();
    expect(card().style.opacity).toBe("0");
    await settle();
    expect(card().style.opacity).toBe("");
    expect(spot()?.style.opacity).toBe("");
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
  });

  it("just shows them with animate: false", async () => {
    await start({ animate: false });
    await settle();
    expect(card().style.opacity).toBe("");
    expect(spot()?.style.opacity).toBe("");
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
  });

  it("doesn't run with the option off", async () => {
    await start({ entrance: false });
    // The spotlight shows at once, as before.
    expect(spot()?.style.opacity).toBe("");
    await settle();
    expect(card().style.opacity).toBe("");
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
  });

  it("doesn't run for highlight()", async () => {
    const engine = entranceEngine();
    await act(async () => {
      engine.highlight(steps()[0]);
    });
    expect(spot()?.style.opacity).toBe("");
    await settle();
    expect(cardEntering()).toBe(false);
    expect(spotEntering()).toBe(false);
  });
});

describe("entrance outside the full-width layout", () => {
  it("is ignored by the default layout", async () => {
    const engine = makeEngine({ spotlight: true, entrance: true });
    await act(async () => {
      engine.drive([{ element: makeAnchor(), popover: { title: "T" } }]);
    });
    await flushReact();
    const spot = document.querySelector<HTMLElement>(
      ".coachmarks-outline-ring--spotlight",
    );
    expect(spot?.style.opacity).toBe("");
    expect(spot?.classList.contains("coachmarks-outline-ring--entering")).toBe(
      false,
    );
    expect(card().classList.contains("coachmarks-popover--entering")).toBe(
      false,
    );
  });
});

describe("the default layout", () => {
  it("ignores boundary and fullWidth", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const boundarySpy = vi.fn(() => boundary);
    const anchor = makeAnchor({ left: 100, top: 200, width: 80, height: 40 });
    const engine = makeEngine({
      boundary: boundarySpy,
      fullWidth: { inset: 0 },
    });
    await act(async () => {
      engine.highlight({ element: anchor, popover: { title: "T" } });
    });
    await settle();
    expect(boundarySpy).not.toHaveBeenCalled();
    expect(card().style.width).toBe("");
    expect(card().classList.contains("coachmarks-popover--draggable")).toBe(
      true,
    );
  });

  it("still remounts the card between steps with and without a target", async () => {
    const boundary = makeLaidOutDiv(BOUNDARY);
    const engine = makeEngine({ boundary: () => boundary });
    await act(async () => {
      engine.drive([
        { element: makeAnchor(), popover: { title: "One" } },
        { popover: { position: "top-left", title: "Two" } },
      ]);
    });
    await settle();
    const first = card();
    await act(async () => {
      engine.moveNext();
    });
    await settle();
    expect(card()).not.toBe(first);
    expect(cardPos()).toEqual({ top: "0px", left: "0px" });
    expect(card().style.width).toBe("");
  });
});

describe('layout: "full-width" with no boundary', () => {
  it("warns once and falls back to the default layout", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const engine = makeEngine({ layout: "full-width", boundary: () => null });
    await act(async () => {
      engine.drive([
        { element: makeAnchor(), popover: { title: "One" } },
        { popover: { position: "top-left", title: "Two" } },
      ]);
    });
    await settle();
    expect(card().style.width).toBe("");
    expect(card().classList.contains("coachmarks-popover--draggable")).toBe(
      true,
    );
    await act(async () => {
      engine.moveNext();
    });
    await settle();
    expect(cardPos()).toEqual({ top: "0px", left: "0px" });
    const boundaryWarnings = warn.mock.calls.filter((c) =>
      String(c[0]).includes("boundary"),
    );
    expect(boundaryWarnings).toHaveLength(1);
  });

  it("warns when boundary is not set at all", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const engine = makeEngine({ layout: "full-width" });
    await act(async () => {
      engine.highlight({ element: makeAnchor(), popover: { title: "T" } });
    });
    await settle();
    expect(
      warn.mock.calls.filter((c) => String(c[0]).includes("boundary")),
    ).toHaveLength(1);
  });
});
