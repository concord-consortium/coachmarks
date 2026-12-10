import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCoachmarksEngine } from "./engine";
import {
  flushReact,
  makeAnchorButton as makeAnchor,
} from "./test-utils/jsdom-anchor";
import type { CreateCoachmarksEngineArgs, EngineHandle } from "./types";

vi.mock("./scroll-into-view", () => ({ scrollTargetIntoView: vi.fn() }));

let engines: EngineHandle[] = [];
afterEach(() => {
  for (const e of engines) {
    try {
      e.destroy();
    } catch {}
  }
  engines = [];
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function makeEngine(args: CreateCoachmarksEngineArgs = {}) {
  const engine = createCoachmarksEngine(args);
  engines.push(engine);
  return engine;
}

async function wait(ms: number) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
  await flushReact();
}

const rings = () => screen.queryAllByTestId("coachmarks-outline-ring");
const spotlight = () =>
  document.querySelector<HTMLElement>(".coachmarks-outline-ring--spotlight");
const perch = () => screen.queryByTestId("coachmarks-spotlight-perch");
const box = (el: HTMLElement) => ({
  top: el.style.top,
  left: el.style.left,
  width: el.style.width,
  height: el.style.height,
  radius: el.style.borderTopLeftRadius,
});

// Anchor at (100, 100), 50 x 30 (the jsdom-anchor default).
const A = { left: 100, top: 100, width: 50, height: 30 };
const B = { left: 300, top: 400, width: 80, height: 40 };

describe("spotlight", () => {
  it("is drawn with showOutlineRing false, 6px outside the target with a 10px radius", async () => {
    const engine = makeEngine({ spotlight: true, showOutlineRing: false });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(rings()).toHaveLength(1);
    const s = spotlight();
    expect(s).not.toBeNull();
    expect(box(s as HTMLElement)).toEqual({
      top: "94px",
      left: "94px",
      width: "62px",
      height: "42px",
      radius: "10px",
    });
  });

  it("takes its padding and radius from the option", async () => {
    const engine = makeEngine({ spotlight: { padding: 2, radius: 20 } });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(box(spotlight() as HTMLElement)).toEqual({
      top: "98px",
      left: "98px",
      width: "54px",
      height: "34px",
      radius: "20px",
    });
  });

  it("is off by default: the plain ring is unchanged", async () => {
    const engine = makeEngine();
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(spotlight()).toBeNull();
    const ring = rings()[0];
    expect(ring.className).toBe("coachmarks-outline-ring");
    expect(box(ring)).toEqual({
      top: "98px",
      left: "98px",
      width: "54px",
      height: "34px",
      radius: "2px",
    });
  });

  it("only the primary popover gets a spotlight in a group step", async () => {
    const engine = makeEngine({ spotlight: true });
    await act(async () => {
      engine.highlight({
        popovers: [
          { element: makeAnchor(A), popover: { title: "Primary" } },
          { element: makeAnchor(B), popover: { title: "Companion" } },
        ],
      });
    });
    await flushReact();
    expect(rings()).toHaveLength(2);
    expect(
      document.querySelectorAll(".coachmarks-outline-ring--spotlight"),
    ).toHaveLength(1);
    expect(spotlight()?.style.top).toBe("94px");
  });

  it("with showOutlineRing false, a group step draws only the spotlight", async () => {
    const engine = makeEngine({ spotlight: true, showOutlineRing: false });
    await act(async () => {
      engine.highlight({
        popovers: [
          { element: makeAnchor(A), popover: { title: "Primary" } },
          { element: makeAnchor(B), popover: { title: "Companion" } },
        ],
      });
    });
    await flushReact();
    expect(rings()).toHaveLength(1);
    expect(spotlight()).not.toBeNull();
  });

  it("honors the step's ringRect, which receives the padded rect", async () => {
    const ringRect = vi.fn((r: DOMRect) => ({
      top: r.top,
      left: r.left - 4,
      width: r.width + 8,
      height: r.height,
      radius: r.height / 2,
    }));
    const engine = makeEngine({ spotlight: true });
    await act(async () => {
      engine.highlight({
        element: makeAnchor(A),
        ringRect,
        popover: { title: "T" },
      });
    });
    await flushReact();
    const received = ringRect.mock.calls[0][0];
    expect([
      received.top,
      received.left,
      received.width,
      received.height,
    ]).toEqual([94, 94, 62, 42]);
    expect(box(spotlight() as HTMLElement)).toEqual({
      top: "94px",
      left: "90px",
      width: "70px",
      height: "42px",
      radius: "21px",
    });
  });

  it("ringRect works for the plain ring too, which receives the outset rect", async () => {
    const ringRect = vi.fn((r: DOMRect) => ({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height + 10,
    }));
    const engine = makeEngine();
    await act(async () => {
      engine.highlight({
        element: makeAnchor(A),
        ringRect,
        popover: { title: "T" },
      });
    });
    await flushReact();
    const received = ringRect.mock.calls[0][0];
    expect([
      received.top,
      received.left,
      received.width,
      received.height,
    ]).toEqual([98, 98, 54, 34]);
    expect(box(rings()[0])).toEqual({
      top: "98px",
      left: "98px",
      width: "54px",
      height: "44px",
      radius: "2px",
    });
  });

  it("target → no target → target: no spotlight on the middle step, a new one on the third", async () => {
    const engine = makeEngine({ spotlight: true });
    await act(async () => {
      engine.drive([
        { element: makeAnchor(A), popover: { title: "One" } },
        { popover: { position: "center", title: "Two" } },
        { element: makeAnchor(B), popover: { title: "Three" } },
      ]);
    });
    await flushReact();
    const first = spotlight();
    expect(first).not.toBeNull();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    expect(spotlight()).toBeNull();
    expect(rings()).toHaveLength(0);
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    const third = spotlight();
    expect(third).not.toBeNull();
    expect(third).not.toBe(first);
    expect(third?.style.top).toBe("394px");
    // It appears in place: it can't glide from a target that wasn't there.
    expect(third?.classList.contains("coachmarks-outline-ring--moving")).toBe(
      false,
    );
  });

  it("keeps one element between steps with targets and glides only after a step change", async () => {
    const engine = makeEngine({ spotlight: true });
    await act(async () => {
      engine.drive([
        { element: makeAnchor(A), popover: { title: "One" } },
        { element: makeAnchor(B), popover: { title: "Two" } },
      ]);
    });
    await flushReact();
    const first = spotlight() as HTMLElement;
    expect(first.classList.contains("coachmarks-outline-ring--moving")).toBe(
      false,
    );
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    expect(spotlight()).toBe(first);
    expect(first.style.top).toBe("394px");
    expect(first.classList.contains("coachmarks-outline-ring--moving")).toBe(
      true,
    );
    // Once the spotlight has been still for a while, following is immediate again.
    await wait(600);
    expect(first.classList.contains("coachmarks-outline-ring--moving")).toBe(
      false,
    );
  });

  it("glides back to the first step too", async () => {
    const engine = makeEngine({ spotlight: true });
    await act(async () => {
      engine.drive([
        { element: makeAnchor(A), popover: { title: "One" } },
        { element: makeAnchor(B), popover: { title: "Two" } },
      ]);
    });
    await flushReact();
    const s = spotlight() as HTMLElement;
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    // Let the glide to step 2 finish.
    await wait(600);
    expect(s.classList.contains("coachmarks-outline-ring--moving")).toBe(false);
    await act(async () => {
      engine.movePrevious();
    });
    await flushReact();
    expect(spotlight()).toBe(s);
    expect(s.style.top).toBe("94px");
    expect(s.classList.contains("coachmarks-outline-ring--moving")).toBe(true);
  });

  it("lets a glide longer than the default run to the end", async () => {
    const style = document.createElement("style");
    style.textContent =
      ".coachmarks-outline-ring--spotlight { transition-duration: 0.8s; }";
    document.head.appendChild(style);
    try {
      const engine = makeEngine({ spotlight: true });
      await act(async () => {
        engine.drive([
          { element: makeAnchor(A), popover: { title: "One" } },
          { element: makeAnchor(B), popover: { title: "Two" } },
        ]);
      });
      await flushReact();
      await act(async () => {
        engine.moveNext();
      });
      await flushReact();
      const s = spotlight() as HTMLElement;
      // Past the default 500ms, but the 0.8s glide isn't over yet.
      await wait(650);
      expect(s.classList.contains("coachmarks-outline-ring--moving")).toBe(
        true,
      );
      // 0.8s + 50ms.
      await wait(350);
      expect(s.classList.contains("coachmarks-outline-ring--moving")).toBe(
        false,
      );
    } finally {
      style.remove();
    }
  });

  it("adds the reduced-motion class under prefers-reduced-motion", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("reduce"),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    const engine = makeEngine({ spotlight: true });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(
      spotlight()?.classList.contains(
        "coachmarks-outline-ring--reduced-motion",
      ),
    ).toBe(true);
  });

  it("adds the reduced-motion class with animate: false", async () => {
    const engine = makeEngine({ spotlight: true, animate: false });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(
      spotlight()?.classList.contains(
        "coachmarks-outline-ring--reduced-motion",
      ),
    ).toBe(true);
  });
});

describe("perch", () => {
  it("renders the app's node on the spotlight's top edge, inside its corners", async () => {
    const engine = makeEngine({
      spotlight: true,
      perch: <span data-testid="goat">goat</span>,
    });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    const p = perch() as HTMLElement;
    expect(p).not.toBeNull();
    // A sibling of the spotlight (so it can be drawn above the popover), not its child.
    expect(p.parentElement).toBe(spotlight()?.parentElement);
    expect(p.getAttribute("aria-hidden")).toBe("true");
    // Nothing in it can take focus or input, even if the app passes a button.
    expect(p.hasAttribute("inert")).toBe(true);
    // Spotlight 94, 94, 62 wide, radius 10: the straight part of its top edge.
    expect(p.style.top).toBe("94px");
    expect(p.style.left).toBe("104px");
    expect(p.style.width).toBe("42px");
    expect(p.style.getPropertyValue("--coachmarks-perch-width")).toBe("42px");
    expect(screen.getByTestId("goat").textContent).toBe("goat");
  });

  it("follows the spotlight's width and radius from step to step", async () => {
    const engine = makeEngine({ spotlight: true, perch: <span /> });
    await act(async () => {
      engine.drive([
        { element: makeAnchor(A), popover: { title: "One" } },
        {
          element: makeAnchor(B),
          ringRect: (r) => ({
            top: r.top,
            left: r.left,
            width: r.width,
            height: r.height,
            radius: 16,
          }),
          popover: { title: "Two" },
        },
      ]);
    });
    await flushReact();
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    const p = perch() as HTMLElement;
    // Spotlight 394, 294, 92 wide, radius 16.
    expect(p.style.top).toBe("394px");
    expect(p.style.left).toBe("310px");
    // 92 - 16 - 16
    expect(p.style.width).toBe("60px");
    expect(p.style.getPropertyValue("--coachmarks-perch-width")).toBe("60px");
    // It glides with the spotlight.
    expect(p.classList.contains("coachmarks-outline-ring--moving")).toBe(true);
    expect(
      spotlight()?.classList.contains("coachmarks-outline-ring--moving"),
    ).toBe(true);
  });

  it("takes the spotlight's reduced-motion class", async () => {
    const engine = makeEngine({
      spotlight: true,
      perch: <span />,
      animate: false,
    });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(
      perch()?.classList.contains("coachmarks-outline-ring--reduced-motion"),
    ).toBe(true);
  });

  it("is drawn above the popover and never takes clicks (base.css)", () => {
    const css = readFileSync(resolve(__dirname, "styles/base.css"), "utf8");
    const rule =
      /\.coachmarks-spotlight-perch \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("z-index: calc(var(--coachmarks-z-index) + 1);");
    expect(rule).toContain("pointer-events: none;");
    expect(css).toMatch(
      /\.coachmarks-spotlight-perch \* \{\s*pointer-events: none;\s*\}/,
    );
    // The content keeps its own size, so it stays on the line over a narrow target.
    expect(css).toMatch(
      /\.coachmarks-spotlight-perch > \* \{\s*flex: none;\s*\}/,
    );
  });

  it("uses the corners as drawn when the radius is too large for the spotlight", async () => {
    // A is 50 x 30. CSS draws radius 40 as 15 (30 / (40 + 40) = 0.375), so the straight
    // top edge runs from left + 15, 20px wide, centered on the spotlight.
    const engine = makeEngine({
      spotlight: { padding: 0, radius: 40 },
      perch: <span />,
    });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(perch()?.style.left).toBe(`${A.left + 15}px`);
    expect(perch()?.style.width).toBe("20px");
    expect(perch()?.style.getPropertyValue("--coachmarks-perch-width")).toBe(
      "20px",
    );
  });

  it("is not drawn without the spotlight", async () => {
    const engine = makeEngine({ perch: <span /> });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(perch()).toBeNull();
  });

  it("is not drawn without a perch", async () => {
    const engine = makeEngine({ spotlight: true });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await flushReact();
    expect(perch()).toBeNull();
  });

  it("is not drawn on a step with no target", async () => {
    const engine = makeEngine({ spotlight: true, perch: <span /> });
    await act(async () => {
      engine.highlight({ popover: { position: "center", title: "T" } });
    });
    await flushReact();
    expect(perch()).toBeNull();
  });
});

describe("blockPage", () => {
  function pageContent() {
    const main = document.createElement("main");
    const button = document.createElement("button");
    main.appendChild(button);
    document.body.appendChild(main);
    return { main, button };
  }
  const root = () => screen.getByTestId("coachmarks-root");
  const dialog = () => screen.getByTestId("coachmarks-popover");

  async function startTour(args: CreateCoachmarksEngineArgs) {
    const { main } = pageContent();
    const engine = makeEngine(args);
    await act(async () => {
      engine.drive([
        { element: makeAnchor(A), popover: { title: "One" } },
        { element: makeAnchor(B), popover: { title: "Two" } },
      ]);
    });
    await flushReact();
    return { engine, main };
  }

  it("makes the page outside the library's container inert, and the dialog modal", async () => {
    const { main } = await startTour({ blockPage: true });
    expect(main.hasAttribute("inert")).toBe(true);
    expect(root().hasAttribute("inert")).toBe(false);
    expect(dialog().getAttribute("aria-modal")).toBe("true");
  });

  it("does nothing by default", async () => {
    const { main } = await startTour({});
    expect(main.hasAttribute("inert")).toBe(false);
    expect(document.querySelector("[inert]")).toBeNull();
    expect(dialog().getAttribute("aria-modal")).toBe("false");
  });

  it("Done releases the page", async () => {
    const { engine, main } = await startTour({ blockPage: true });
    await act(async () => {
      engine.moveNext();
    });
    await flushReact();
    expect(main.hasAttribute("inert")).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByTestId("coachmarks-popover-next-btn"));
    });
    await flushReact();
    expect(main.hasAttribute("inert")).toBe(false);
  });

  it("destroy() releases the page", async () => {
    const { engine, main } = await startTour({ blockPage: true });
    await act(async () => {
      engine.destroy();
    });
    expect(main.hasAttribute("inert")).toBe(false);
  });

  it("a close the consumer doesn't act on keeps the page blocked until destroy()", async () => {
    const onCancelRequested = vi.fn();
    const { engine, main } = await startTour({
      blockPage: true,
      onCancelRequested,
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("coachmarks-popover-close-btn"));
    });
    await act(async () => {
      fireEvent.keyDown(dialog(), { key: "Escape" });
    });
    await flushReact();
    expect(onCancelRequested).toHaveBeenCalledTimes(2);
    expect(main.hasAttribute("inert")).toBe(true);
    await act(async () => {
      engine.destroy();
    });
    expect(main.hasAttribute("inert")).toBe(false);
  });

  it("releases before focus returns to the page", async () => {
    const { engine } = await startTour({ blockPage: true });
    // Focus is in the popover, so destroy() returns it to the anchor of step 1.
    const anchor = document.querySelectorAll("body > button")[0] as HTMLElement;
    expect(dialog().contains(document.activeElement)).toBe(true);
    let inertWhenFocused: boolean | null = null;
    const focus = vi.spyOn(anchor, "focus").mockImplementation(function (
      this: HTMLElement,
    ) {
      inertWhenFocused = this.closest("[inert]") != null;
    });
    await act(async () => {
      engine.destroy();
    });
    expect(focus).toHaveBeenCalled();
    expect(inertWhenFocused).toBe(false);
  });

  it("a repeated drive() doesn't stack a second block", async () => {
    const { engine, main } = await startTour({ blockPage: true });
    await act(async () => {
      engine.drive([{ element: makeAnchor(A), popover: { title: "Again" } }]);
    });
    await flushReact();
    expect(main.hasAttribute("inert")).toBe(true);
    await act(async () => {
      engine.destroy();
    });
    expect(document.querySelector("[inert]")).toBeNull();
  });

  it("two engines with blockPage: both usable, page blocked until both are destroyed", async () => {
    const { engine: first, main } = await startTour({ blockPage: true });
    // A second engine, created while the first tour is open.
    const second = makeEngine({ blockPage: true });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      second.highlight({
        element: makeAnchor(B),
        popover: { title: "Second" },
      });
    });
    await flushReact();
    const [rootA, rootB] = screen.getAllByTestId("coachmarks-root");
    expect(rootA.hasAttribute("inert")).toBe(false);
    expect(rootB.hasAttribute("inert")).toBe(false);
    expect(main.hasAttribute("inert")).toBe(true);

    await act(async () => {
      first.destroy();
    });
    expect(main.hasAttribute("inert")).toBe(true);
    expect(screen.getByText("Second").closest("[inert]")).toBeNull();
    await act(async () => {
      second.destroy();
    });
    expect(main.hasAttribute("inert")).toBe(false);
  });

  it("two blocking engines open at once: neither is modal, until one is destroyed", async () => {
    const { engine: first } = await startTour({ blockPage: true });
    expect(dialog().getAttribute("aria-modal")).toBe("true");
    const second = makeEngine({ blockPage: true });
    await act(async () => {
      second.highlight({
        element: makeAnchor(B),
        popover: { title: "Second" },
      });
    });
    await flushReact();
    const dialogs = screen.getAllByTestId("coachmarks-popover");
    expect(dialogs).toHaveLength(2);
    for (const d of dialogs) expect(d.getAttribute("aria-modal")).toBe("false");

    await act(async () => {
      first.destroy();
    });
    await flushReact();
    expect(dialog().getAttribute("aria-modal")).toBe("true");
    expect(screen.getByText("Second")).toBeTruthy();
  });

  it("destroying one of two blocking tours moves focus to the other, leaving the page alone", async () => {
    pageContent();
    const anchorA = makeAnchor(A);
    const anchorB = makeAnchor(B);
    const first = makeEngine({ blockPage: true });
    await act(async () => {
      first.highlight({ element: anchorA, popover: { title: "First" } });
    });
    await flushReact();
    const second = makeEngine({ blockPage: true });
    await act(async () => {
      second.highlight({ element: anchorB, popover: { title: "Second" } });
    });
    await flushReact();
    const [firstPopover, secondPopover] =
      screen.getAllByTestId("coachmarks-popover");
    firstPopover.focus();

    await act(async () => {
      first.destroy();
    });
    await flushReact();
    // The page is still blocked by the second tour, so focus goes there, and the first
    // tour's anchor isn't touched (no tabindex).
    expect(document.activeElement).toBe(secondPopover);
    expect(anchorA.hasAttribute("tabindex")).toBe(false);

    await act(async () => {
      second.destroy();
    });
    await flushReact();
    // The last block ended: focus returns to the page as usual.
    expect(document.activeElement).toBe(anchorB);
  });

  describe("with two blocking tours, focus in one isn't taken by the other", () => {
    async function twoTours(firstArgs: CreateCoachmarksEngineArgs) {
      pageContent();
      const first = makeEngine({ blockPage: true, ...firstArgs });
      await act(async () => {
        first.drive([
          {
            popovers: [
              { element: makeAnchor(A), popover: { title: "First" } },
              { element: makeAnchor(B), popover: { title: "Companion" } },
            ],
          },
          { element: makeAnchor(A), popover: { title: "First, step 2" } },
        ]);
      });
      await flushReact();
      const second = makeEngine({ blockPage: true });
      await act(async () => {
        second.highlight({
          element: makeAnchor(B),
          popover: { title: "Second" },
        });
      });
      await flushReact();
      const secondPopover = screen
        .getByText("Second")
        .closest<HTMLElement>("[data-testid='coachmarks-popover']");
      secondPopover?.focus();
      expect(document.activeElement).toBe(secondPopover);
      return { first, secondPopover };
    }

    it("when the first tour removes a companion", async () => {
      const { first, secondPopover } = await twoTours({});
      await act(async () => {
        first.dismissPopover(1);
      });
      await flushReact();
      expect(document.activeElement).toBe(secondPopover);
    });

    it('when the first tour enters a step with initialFocus: "none"', async () => {
      const { first, secondPopover } = await twoTours({ initialFocus: "none" });
      await act(async () => {
        first.moveNext();
      });
      await wait(50);
      expect(screen.getByText("First, step 2")).toBeTruthy();
      expect(document.activeElement).toBe(secondPopover);
    });
  });

  it("a blocked group step marks none of its popovers modal, until only the primary is left", async () => {
    pageContent();
    const engine = makeEngine({ blockPage: true });
    await act(async () => {
      engine.highlight({
        popovers: [
          { element: makeAnchor(A), popover: { title: "Primary" } },
          { element: makeAnchor(B), popover: { title: "Companion" } },
        ],
      });
    });
    await flushReact();
    const dialogs = screen.getAllByTestId("coachmarks-popover");
    expect(dialogs).toHaveLength(2);
    for (const d of dialogs) expect(d.getAttribute("aria-modal")).toBe("false");
    await act(async () => {
      engine.dismissPopover(1);
    });
    await flushReact();
    expect(dialog().getAttribute("aria-modal")).toBe("true");
  });

  describe('with initialFocus: "none"', () => {
    async function startFromPageButton(args: CreateCoachmarksEngineArgs) {
      const { button } = pageContent();
      button.focus();
      expect(document.activeElement).toBe(button);
      const engine = makeEngine({ initialFocus: "none", ...args });
      await act(async () => {
        engine.drive([
          { element: makeAnchor(A), popover: { title: "One" } },
          { element: makeAnchor(B), popover: { title: "Two" } },
        ]);
      });
      await flushReact();
      return { engine, button };
    }

    it("moves focus into the popover when the page is blocked", async () => {
      await startFromPageButton({ blockPage: true });
      expect(document.activeElement).toBe(dialog());
    });

    it("leaves focus alone when it's already in the tour", async () => {
      const { engine } = await startFromPageButton({ blockPage: true });
      const next = screen.getByTestId("coachmarks-popover-next-btn");
      next.focus();
      await act(async () => {
        engine.moveNext();
      });
      await flushReact();
      expect(document.activeElement).toBe(next);
    });

    it("doesn't also announce the step it moved focus to", async () => {
      await startFromPageButton({ blockPage: true });
      await wait(150);
      expect(
        screen.getByTestId("coachmarks-popover-live-region").textContent,
      ).toBe("");
    });

    it("is unchanged without blockPage: focus stays on the page", async () => {
      const { button } = await startFromPageButton({});
      expect(document.activeElement).toBe(button);
    });

    it("is unchanged in an action-gated tour", async () => {
      const { button } = await startFromPageButton({
        blockPage: true,
        actionGated: true,
      });
      expect(document.activeElement).toBe(button);
    });
  });

  describe("when focus leaves the tour", () => {
    async function focusOut(args: CreateCoachmarksEngineArgs) {
      const { button } = pageContent();
      const engine = makeEngine(args);
      await act(async () => {
        engine.drive([
          { element: makeAnchor(A), popover: { title: "One" } },
          { element: makeAnchor(B), popover: { title: "Two" } },
        ]);
      });
      await flushReact();
      screen.getByTestId("coachmarks-popover-close-btn").focus();
      // Focus moves out of the tour (in a browser: to its toolbar, past the last button).
      await act(async () => {
        button.focus();
      });
      return within(dialog())
        .getAllByRole("button")
        .map((b) => b.getAttribute("tabindex"));
    }

    it("keeps the popover's buttons in the Tab order when the page is blocked", async () => {
      // Under blockPage they're the only things Tab can reach; without them, focus could
      // never come back into the tour.
      const tabindexes = await focusOut({ blockPage: true });
      expect(tabindexes.length).toBeGreaterThan(0);
      for (const t of tabindexes) expect(t).toBeNull();
    });

    it("is unchanged without blockPage (floating-ui takes them out of the Tab order)", async () => {
      const tabindexes = await focusOut({});
      for (const t of tabindexes) expect(t).toBe("-1");
    });
  });

  describe('with initialFocus: "first-button"', () => {
    async function startFromPageButton(args: CreateCoachmarksEngineArgs) {
      const { button } = pageContent();
      button.focus();
      const engine = makeEngine({ initialFocus: "first-button", ...args });
      await act(async () => {
        engine.drive([
          { element: makeAnchor(A), popover: { title: "One" } },
          { element: makeAnchor(B), popover: { title: "Two" } },
        ]);
      });
      await flushReact();
      return { engine, button };
    }

    it("focuses the first usable button when the page is blocked", async () => {
      await startFromPageButton({ blockPage: true });
      expect(document.activeElement).toBe(
        screen.getByTestId("coachmarks-popover-next-btn"),
      );
    });

    it("moves focus into the popover when no button is usable", async () => {
      await startFromPageButton({ blockPage: true, showButtons: [] });
      expect(document.activeElement).toBe(dialog());
    });

    it("is unchanged without blockPage: with no usable button, focus stays on the page", async () => {
      const { button } = await startFromPageButton({ showButtons: [] });
      expect(document.activeElement).toBe(button);
    });
  });

  describe("removing a companion that has focus", () => {
    async function blockedGroup(args: CreateCoachmarksEngineArgs) {
      pageContent();
      const companionAnchor = makeAnchor(B);
      const engine = makeEngine(args);
      await act(async () => {
        engine.highlight({
          popovers: [
            { element: makeAnchor(A), popover: { title: "Primary" } },
            { element: companionAnchor, popover: { title: "Companion" } },
          ],
        });
      });
      await flushReact();
      const [primary, companion] = screen.getAllByTestId("coachmarks-popover");
      return { engine, primary, companion, companionAnchor };
    }
    async function closeFocused(companion: HTMLElement) {
      const close = within(companion).getByTestId(
        "coachmarks-popover-close-btn",
      );
      close.focus();
      await act(async () => {
        fireEvent.click(close);
      });
      await flushReact();
    }

    for (const initialFocus of ["popover", "none"] as const) {
      it(`closing it moves focus to the primary popover (initialFocus "${initialFocus}")`, async () => {
        const { primary, companion } = await blockedGroup({
          blockPage: true,
          initialFocus,
        });
        await closeFocused(companion);
        expect(document.activeElement).toBe(primary);
      });
    }

    it("dropping it because its target disappeared moves focus to the primary popover", async () => {
      const { primary, companion, companionAnchor } = await blockedGroup({
        blockPage: true,
      });
      within(companion).getByTestId("coachmarks-popover-close-btn").focus();
      await act(async () => {
        companionAnchor.remove();
        await new Promise((r) => setTimeout(r, 0));
      });
      await flushReact();
      expect(screen.getAllByTestId("coachmarks-popover")).toHaveLength(1);
      expect(document.activeElement).toBe(primary);
    });

    it("a step change that drops the focused companion moves focus to the primary, even with as many companions dropped as before", async () => {
      pageContent();
      const engine = makeEngine({ blockPage: true });
      await act(async () => {
        engine.drive([
          {
            popovers: [
              { element: makeAnchor(A), popover: { title: "One" } },
              { element: makeAnchor(B), popover: { title: "Companion" } },
              { target: "#missing-1", popover: { title: "Gone" } },
            ],
          },
          {
            popovers: [
              { element: makeAnchor(A), popover: { title: "Two" } },
              // The focus owner, but its target is missing, so it's dropped on entry.
              {
                target: "#missing-2",
                initialFocus: true,
                popover: { title: "Gone too" },
              },
              { element: makeAnchor(B), popover: { title: "Other" } },
            ],
          },
        ]);
      });
      await flushReact();
      const [, companion] = screen.getAllByTestId("coachmarks-popover");
      within(companion).getByTestId("coachmarks-popover-close-btn").focus();

      await act(async () => {
        engine.moveNext();
      });
      await wait(50);
      expect(screen.getByText("Two")).toBeTruthy();
      const [primary] = screen.getAllByTestId("coachmarks-popover");
      expect(document.activeElement).toBe(primary);
    });

    it("leaves focus alone when it's elsewhere in the tour", async () => {
      const { engine, primary } = await blockedGroup({ blockPage: true });
      const close = within(primary).getByTestId("coachmarks-popover-close-btn");
      close.focus();
      await act(async () => {
        engine.dismissPopover(1);
      });
      await flushReact();
      expect(document.activeElement).toBe(close);
    });

    it("doesn't move focus without blockPage", async () => {
      const { companion } = await blockedGroup({});
      await closeFocused(companion);
      expect(document.activeElement).toBe(document.body);
    });
  });

  it("leaves elements that were already inert alone", async () => {
    const already = document.createElement("aside");
    already.setAttribute("inert", "");
    document.body.appendChild(already);
    const { engine } = await startTour({ blockPage: true });
    await act(async () => {
      engine.destroy();
    });
    expect(already.hasAttribute("inert")).toBe(true);
  });
});

describe("full-width card with a spotlight", () => {
  it("is placed clear of the spotlight's padding", async () => {
    const boundary = document.createElement("div");
    document.body.appendChild(boundary);
    vi.spyOn(boundary, "getBoundingClientRect").mockReturnValue(
      new DOMRect(50, 50, 390, 800),
    );
    const engine = makeEngine({
      spotlight: true,
      layout: "full-width",
      boundary: () => boundary,
    });
    await act(async () => {
      engine.highlight({ element: makeAnchor(A), popover: { title: "T" } });
    });
    await wait(150);
    // Target bottom 130 + spotlight padding 6 + gap 14.
    expect(screen.getByTestId("coachmarks-popover").style.top).toBe("150px");
  });
});
