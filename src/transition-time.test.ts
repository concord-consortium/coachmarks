import { afterEach, describe, expect, it, vi } from "vitest";
import {
  afterTransitions,
  animationTimeout,
  longestTransitionMs,
  transitionTimeout,
} from "./transition-time";

function withTransition(duration: string, delay = "") {
  const el = document.createElement("div");
  el.style.transitionDuration = duration;
  if (delay) el.style.transitionDelay = delay;
  document.body.appendChild(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("longestTransitionMs", () => {
  it("is 0 with no transition", () => {
    expect(longestTransitionMs(document.createElement("div"))).toBe(0);
  });

  it("reads seconds and milliseconds, and takes the longest", () => {
    expect(longestTransitionMs(withTransition("0.42s, 600ms, 0.1s"))).toBe(600);
  });

  it("adds each transition's delay, repeating a shorter delay list", () => {
    // 0.2s + 1s, 0.5s + 0s, 0.1s + 1s (the delay list repeats).
    expect(
      longestTransitionMs(withTransition("0.2s, 0.5s, 0.1s", "1s, 0s")),
    ).toBe(1200);
  });
});

describe("transitionTimeout", () => {
  it("is the minimum when the transition is shorter, or missing", () => {
    // The library's defaults: the card's 0.28s slide, and the spotlight's 0.42s glide.
    expect(transitionTimeout(withTransition("0.28s"), 1000)).toBe(1000);
    expect(transitionTimeout(withTransition("0.42s"), 500)).toBe(500);
    expect(transitionTimeout(document.createElement("div"), 500)).toBe(500);
    expect(transitionTimeout(null, 500)).toBe(500);
  });

  it("is the longest transition plus 50ms when that's longer", () => {
    expect(transitionTimeout(withTransition("2s"), 1000)).toBe(2050);
  });
});

describe("animationTimeout", () => {
  function withAnimation(duration: string, delay = "") {
    const el = document.createElement("div");
    el.style.animationDuration = duration;
    if (delay) el.style.animationDelay = delay;
    document.body.appendChild(el);
    return el;
  }

  it("is the minimum when the animation is shorter, or missing", () => {
    // The entrance's default 0.42s.
    expect(animationTimeout(withAnimation("0.42s"), 1000)).toBe(1000);
    expect(animationTimeout(document.createElement("div"), 1000)).toBe(1000);
    expect(animationTimeout(null, 1000)).toBe(1000);
  });

  it("is the longest animation plus its delay and 50ms when that's longer", () => {
    expect(animationTimeout(withAnimation("1.5s", "200ms"), 1000)).toBe(1750);
  });
});

describe("afterTransitions", () => {
  it("waits the minimum when the element's transition is shorter", () => {
    vi.useFakeTimers();
    const done = vi.fn();
    afterTransitions(withTransition("0.28s"), 420, done);
    vi.advanceTimersByTime(419);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("reads the transition when the minimum is up, and waits for the rest of it", () => {
    vi.useFakeTimers();
    const done = vi.fn();
    const el = document.createElement("div");
    document.body.appendChild(el);
    afterTransitions(el, 200, done);
    // Set after the call, as a class added by the next render would be.
    el.style.transitionDuration = "0.6s";
    vi.advanceTimersByTime(600);
    expect(done).not.toHaveBeenCalled();
    // 0.6s + 50ms.
    vi.advanceTimersByTime(50);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("can be cancelled", () => {
    vi.useFakeTimers();
    const done = vi.fn();
    const cancel = afterTransitions(null, 100, done);
    cancel();
    vi.advanceTimersByTime(1000);
    expect(done).not.toHaveBeenCalled();
  });
});
