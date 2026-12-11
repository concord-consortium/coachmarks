/** Extra time after a transition's end, so a timer doesn't fire just before it ends. */
const MARGIN_MS = 50;

/** How long to wait before ending an element's transition: `minimumMs`, or the element's
 *  longest transition plus a margin when that's longer. An app can set a longer duration
 *  than the default (e.g. through a CSS variable); a fixed timer would cut it short. */
export function transitionTimeout(
  el: Element | null,
  minimumMs: number,
): number {
  if (!el) return minimumMs;
  const longest = longestTransitionMs(el);
  return longest > 0 ? Math.max(minimumMs, longest + MARGIN_MS) : minimumMs;
}

/** Calls `done` once `minimumMs` has passed and the transitions `el` has by then have ended
 *  (see `transitionTimeout`). The transitions are read when `minimumMs` is up, so a class
 *  that starts them can be added after this is called. Returns a function that cancels it. */
export function afterTransitions(
  el: Element | null,
  minimumMs: number,
  done: () => void,
): () => void {
  let timer = window.setTimeout(() => {
    const rest = transitionTimeout(el, minimumMs) - minimumMs;
    if (rest > 0) timer = window.setTimeout(done, rest);
    else done();
  }, minimumMs);
  return () => window.clearTimeout(timer);
}

/** Like `transitionTimeout`, for the element's CSS animations. */
export function animationTimeout(
  el: Element | null,
  minimumMs: number,
): number {
  if (!el) return minimumMs;
  const style = window.getComputedStyle(el);
  const longest = longestMs(style.animationDuration, style.animationDelay);
  return longest > 0 ? Math.max(minimumMs, longest + MARGIN_MS) : minimumMs;
}

/** The longest duration plus delay among an element's CSS transitions, in ms. 0 when it has
 *  none, or they can't be read. */
export function longestTransitionMs(el: Element): number {
  const style = window.getComputedStyle(el);
  return longestMs(style.transitionDuration, style.transitionDelay);
}

/** The longest duration plus delay, in ms, from a CSS duration list and delay list. */
function longestMs(
  durationList: string | undefined,
  delayList: string | undefined,
): number {
  const durations = parseTimes(durationList);
  const delays = parseTimes(delayList);
  let longest = 0;
  durations.forEach((duration, i) => {
    // CSS repeats a list that is shorter than the others.
    const delay = delays.length > 0 ? delays[i % delays.length] : 0;
    longest = Math.max(longest, duration + delay);
  });
  return longest;
}

/** Parses a CSS time list ("0.42s, 300ms") into ms. A value it can't read counts as 0. */
function parseTimes(value: string | undefined): number[] {
  if (!value) return [];
  return value.split(",").map((part) => {
    const text = part.trim();
    const n = Number.parseFloat(text);
    if (!Number.isFinite(n)) return 0;
    return text.endsWith("ms") ? n : n * 1000;
  });
}
