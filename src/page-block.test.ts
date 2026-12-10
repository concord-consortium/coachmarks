import { afterEach, describe, expect, it } from "vitest";
import {
  blockingEngineCount,
  blockPage as realBlockPage,
  subscribeBlockingEngines,
} from "./page-block";

// Every block is released after its test, so no test's observer outlives it.
const releases: (() => void)[] = [];
function blockPage(container: HTMLElement) {
  const release = realBlockPage(container);
  releases.push(release);
  return release;
}

afterEach(() => {
  for (const release of releases.splice(0)) release();
  document.body.innerHTML = "";
});

function child(tag = "div") {
  const el = document.createElement(tag);
  document.body.appendChild(el);
  return el;
}

/** MutationObserver callbacks run as microtasks. */
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("blockPage", () => {
  it("makes every child of body inert except the container", () => {
    const a = child();
    const container = child();
    const b = child("main");
    blockPage(container);
    expect(a.hasAttribute("inert")).toBe(true);
    expect(b.hasAttribute("inert")).toBe(true);
    expect(container.hasAttribute("inert")).toBe(false);
  });

  it("release clears inert from the elements it blocked", () => {
    const a = child();
    const container = child();
    const release = blockPage(container);
    release();
    expect(a.hasAttribute("inert")).toBe(false);
  });

  it("leaves elements that were already inert alone, before and after", () => {
    const already = child();
    already.setAttribute("inert", "");
    const container = child();
    const release = blockPage(container);
    expect(already.hasAttribute("inert")).toBe(true);
    release();
    expect(already.hasAttribute("inert")).toBe(true);
  });

  it("blocks children added to body while blocked, and releases them too", async () => {
    const container = child();
    const release = blockPage(container);
    const toast = child();
    await tick();
    expect(toast.hasAttribute("inert")).toBe(true);
    release();
    expect(toast.hasAttribute("inert")).toBe(false);
  });

  it("does not block nodes added deeper than body's children", async () => {
    const wrapper = child();
    const container = child();
    blockPage(container);
    const inner = document.createElement("div");
    wrapper.appendChild(inner);
    await tick();
    expect(inner.hasAttribute("inert")).toBe(false);
  });

  it("stops watching body after release", async () => {
    const container = child();
    const release = blockPage(container);
    release();
    const late = child();
    await tick();
    expect(late.hasAttribute("inert")).toBe(false);
  });

  it("a second release does nothing", () => {
    const a = child();
    const container = child();
    const release = blockPage(container);
    release();
    a.setAttribute("inert", "");
    release();
    expect(a.hasAttribute("inert")).toBe(true);
  });
});

describe("blockPage with two blocks at once", () => {
  it("never blocks a blocking container, and unblocks the page only after the last release", async () => {
    const page = child("main");
    const a = child();
    const releaseA = blockPage(a);
    // B's container is added while A's block is on, so A's observer blocks it...
    const b = child();
    await tick();
    expect(b.hasAttribute("inert")).toBe(true);
    // ...until B blocks too.
    const releaseB = blockPage(b);
    expect(a.hasAttribute("inert")).toBe(false);
    expect(b.hasAttribute("inert")).toBe(false);
    expect(page.hasAttribute("inert")).toBe(true);

    releaseA();
    expect(page.hasAttribute("inert")).toBe(true);
    expect(b.hasAttribute("inert")).toBe(false);
    releaseB();
    expect(page.hasAttribute("inert")).toBe(false);
  });

  it("works in either release order", () => {
    const page = child("main");
    const a = child();
    const b = child();
    const releaseA = blockPage(a);
    const releaseB = blockPage(b);
    releaseB();
    expect(page.hasAttribute("inert")).toBe(true);
    expect(a.hasAttribute("inert")).toBe(false);
    releaseA();
    expect(page.hasAttribute("inert")).toBe(false);
  });

  it("keeps watching body until the last release", async () => {
    const a = child();
    const b = child();
    const releaseA = blockPage(a);
    const releaseB = blockPage(b);
    releaseA();
    const toast = child();
    await tick();
    expect(toast.hasAttribute("inert")).toBe(true);
    releaseB();
    expect(toast.hasAttribute("inert")).toBe(false);
  });

  it("releasing one block twice doesn't end the other", () => {
    const page = child("main");
    const a = child();
    const b = child();
    const releaseA = blockPage(a);
    const releaseB = blockPage(b);
    releaseA();
    releaseA();
    expect(page.hasAttribute("inert")).toBe(true);
    releaseB();
    expect(page.hasAttribute("inert")).toBe(false);
  });
});

describe("blockingEngineCount", () => {
  it("counts engines, not blocks, and notifies only when that number changes", () => {
    const a = child();
    const b = child();
    const calls: number[] = [];
    const unsubscribe = subscribeBlockingEngines(() =>
      calls.push(blockingEngineCount()),
    );
    const releaseA = blockPage(a);
    const releaseA2 = blockPage(a);
    const releaseB = blockPage(b);
    expect(blockingEngineCount()).toBe(2);
    releaseA2();
    releaseA();
    releaseB();
    expect(blockingEngineCount()).toBe(0);
    // A's second block and its first release don't change the number of engines.
    expect(calls).toEqual([1, 2, 1, 0]);
    unsubscribe();
    blockPage(a);
    expect(calls).toEqual([1, 2, 1, 0]);
  });
});
