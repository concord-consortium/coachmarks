import { useEffect, useRef, useState } from "react";
import {
  type EngineHandle,
  type ScrollToTargetContext,
  createCoachmarksEngine,
} from "../../src";
import { useEngineDefaults } from "../theme-context";

// The theme bundles no fonts. The demo loads the prototype's fonts and points the theme's
// font variables at them, as the DataGOAT app does with its own font tokens.
const FONT_HREF =
  "https://fonts.googleapis.com/css2?family=Barlow:wght@400;600&family=Barlow+Condensed:wght@600;700&display=swap";

function useDataGoatFonts() {
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = FONT_HREF;
    document.head.appendChild(link);
    const root = document.documentElement.style;
    root.setProperty("--coachmarks-font-body", "Barlow, sans-serif");
    root.setProperty(
      "--coachmarks-font-display",
      '"Barlow Condensed", sans-serif',
    );
    return () => {
      link.remove();
      root.removeProperty("--coachmarks-font-body");
      root.removeProperty("--coachmarks-font-display");
    };
  }, []);
}

/** A placeholder for DataGOAT's goat: a simple white animal that walks along the
 *  spotlight's top edge, using --coachmarks-perch-width to know how far it can go. */
function PerchPlaceholder() {
  return (
    <svg
      className="dg-perch"
      width="56"
      height="46"
      viewBox="0 0 56 46"
      aria-hidden="true"
    >
      <g fill="#fff">
        <ellipse cx="26" cy="26" rx="18" ry="10" />
        <circle cx="45" cy="15" r="7" />
        <path d="M42 9 L39 1 L44 7 Z M48 9 L51 1 L46 7 Z" />
        <rect x="12" y="32" width="4" height="14" rx="2" />
        <rect x="20" y="33" width="4" height="13" rx="2" />
        <rect x="30" y="33" width="4" height="13" rx="2" />
        <rect x="37" y="32" width="4" height="14" rx="2" />
      </g>
    </svg>
  );
}

/** The demo's own scroll for `scrollToTarget`: its duration and the delay before it starts,
 *  in ms. The library holds the spotlight and the card for the same delay. */
const SCROLL_MS = 450;
const DELAY_MS = 300;

/** Spacing the demo passes to the engine and also uses in `scrollDistance`, so the two
 *  agree: the space between the sticky heading and the card (`fullWidth.topPadding`, on
 *  top of the heading's height), between the card and the spotlight (`fullWidth.gap`), and
 *  between the spotlight and its target (`spotlight.padding`). */
const CARD_TOP_GAP = 10;
const CARD_GAP = 14;
const SPOTLIGHT_PADDING = 6;

/** Close to the library's glide easing, cubic-bezier(0.4, 0, 0.2, 1). */
function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** How far to scroll `column` to center `el` in it, kept within the column's scroll range.
 *  0 for a target in the sticky header or footer, which the scroll doesn't move. A target
 *  taller than the space between the header and the footer can't be centered: as in the
 *  prototype, its top goes just below the card, which sits above it below the header. */
function scrollDistance(
  column: HTMLElement,
  el: HTMLElement,
  card: HTMLElement | null,
) {
  if (el.closest(".dg-header, .dg-footer")) return 0;
  const c = column.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const header = column.querySelector("header")?.offsetHeight ?? 0;
  const footer = column.querySelector("footer")?.offsetHeight ?? 0;
  let wanted: number;
  if (r.height > c.height - header - footer) {
    // The card's top padding, the card, the card's gap and the spotlight's padding, so
    // the card fits above the spotlight.
    const topAt =
      c.top +
      header +
      CARD_TOP_GAP +
      (card?.offsetHeight ?? 0) +
      CARD_GAP +
      SPOTLIGHT_PADDING;
    wanted = r.top - topAt;
  } else {
    wanted = r.top + r.height / 2 - (c.top + c.height / 2);
  }
  const max = column.scrollHeight - column.clientHeight;
  const to = Math.min(max, Math.max(0, column.scrollTop + wanted));
  return to - column.scrollTop;
}

/** A narrow mock of the DataGOAT app column (dark, sticky heading, controls of several
 *  sizes, one panel taller than the viewport) with a DataGOAT-style tour over it, and a
 *  toggle per feature so each can be tried alone and together. */
export function DataGoatTourSection() {
  useDataGoatFonts();
  const defaults = useEngineDefaults();
  const engineRef = useRef<EngineHandle | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const logRef = useRef<HTMLButtonElement>(null);
  const statsRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);

  const [dots, setDots] = useState(true);
  const [prevOnFirst, setPrevOnFirst] = useState(true);
  const [fullWidth, setFullWidth] = useState(true);
  const [columnWidth, setColumnWidth] = useState(390);
  const [centerColumn, setCenterColumn] = useState(false);
  const [spotlight, setSpotlight] = useState(true);
  const [blockPage, setBlockPage] = useState(true);
  const [perch, setPerch] = useState(true);
  const [entrance, setEntrance] = useState(true);
  const [delay, setDelay] = useState(false);
  const [pageClicks, setPageClicks] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  // The demo's scroll, waiting for its delay or running. The app owns it: the library never
  // starts or cancels it.
  const scrollRef = useRef<{ timer: number; frame: number } | null>(null);
  const cancelScroll = () => {
    if (!scrollRef.current) return;
    window.clearTimeout(scrollRef.current.timer);
    cancelAnimationFrame(scrollRef.current.frame);
    scrollRef.current = null;
  };

  // destroy() cancels the scroll too, through onDestroyed.
  useEffect(() => () => engineRef.current?.destroy(), []);

  // Count clicks that reach the mock page, to show that "Block page" stops them.
  useEffect(() => {
    const column = columnRef.current;
    if (!column) return;
    const onClick = () => setPageClicks((n) => n + 1);
    column.addEventListener("click", onClick);
    return () => column.removeEventListener("click", onClick);
  }, []);

  const startTour = () => {
    const menu = menuRef.current;
    const log = logRef.current;
    const stats = statsRef.current;
    const history = historyRef.current;
    const save = saveRef.current;
    if (!menu || !log || !stats || !history || !save) return;
    engineRef.current?.destroy();
    setMessage(null);
    // With "Delay step changes" on: scroll the column itself, and ask the library to hold
    // the spotlight and the card for DELAY_MS first. Only when `canDelay` says the library
    // will honor it (not on the tour's first step, nor outside the full-width layout), and
    // not when the scroll isn't animated. Otherwise the scroll starts right away.
    const scrollToTarget = (
      el: HTMLElement,
      { smooth, getPopover, canDelay }: ScrollToTargetContext,
    ) => {
      cancelScroll();
      const column = columnRef.current;
      if (!column) return undefined;
      const distance = scrollDistance(column, el, getPopover());
      const wait = canDelay && smooth ? DELAY_MS : 0;
      const duration = smooth ? SCROLL_MS : 0;
      const from = column.scrollTop;
      const pending = { timer: 0, frame: 0 };
      scrollRef.current = pending;
      const run = () => {
        const start = performance.now();
        const step = () => {
          const t =
            duration > 0
              ? Math.min(1, (performance.now() - start) / duration)
              : 1;
          column.scrollTop = from + distance * easeInOut(t);
          if (t < 1) pending.frame = requestAnimationFrame(step);
          else if (scrollRef.current === pending) scrollRef.current = null;
        };
        step();
      };
      if (wait > 0) pending.timer = window.setTimeout(run, wait);
      else run();
      return wait > 0
        ? { distance, duration, delay: wait }
        : { distance, duration };
    };
    const engine = createCoachmarksEngine({
      ...defaults,
      showProgress: true,
      progressStyle: dots ? "dots" : "text",
      progressText: "Step {{current}} of {{total}}",
      prevBtnText: "Back",
      showPreviousOnFirstStep: prevOnFirst,
      ...(fullWidth
        ? {
            layout: "full-width" as const,
            boundary: () => columnRef.current,
            // The column's sticky heading is inside the boundary, so keep the card
            // below it, as the prototype does (heading height + 10px).
            fullWidth: {
              topPadding:
                (columnRef.current?.querySelector("header")?.offsetHeight ??
                  0) + CARD_TOP_GAP,
              gap: CARD_GAP,
            },
          }
        : {}),
      spotlight: spotlight ? { padding: SPOTLIGHT_PADDING } : false,
      blockPage,
      perch: perch ? <PerchPlaceholder /> : undefined,
      entrance,
      ...(delay ? { scrollToTarget } : {}),
      // A step change or the tour's end cancels the demo's scroll, as a real app must:
      // a step with no target makes no scrollToTarget call.
      onDeselected: cancelScroll,
      onPreviousFromFirstStep: () => {
        engine.destroy();
        setMessage("Back to the help card (onPreviousFromFirstStep).");
      },
      onCancelRequested: () => engine.destroy(),
      onDestroyed: () => {
        cancelScroll();
        engineRef.current = null;
      },
    });
    engine.drive([
      {
        element: menu,
        popover: {
          side: "bottom",
          title: "Menu",
          description: "Open the menu to switch screens or change settings.",
        },
      },
      {
        element: log,
        // A pill-shaped control: round the highlight to match it.
        ringRect: (r) => ({
          top: r.top,
          left: r.left,
          width: r.width,
          height: r.height,
          radius: r.height / 2,
        }),
        popover: {
          side: "bottom",
          title: "Log a practice",
          description: "Tap here after every practice to record how it went.",
        },
      },
      {
        // No target: a centered step.
        popover: {
          position: "center",
          title: "Your stats",
          description:
            "Everything you log adds up below. Keep going to see your trends.",
        },
      },
      {
        element: stats,
        popover: {
          side: "bottom",
          title: "This week",
          description: "Your totals for the last seven days.",
        },
      },
      {
        // Pinned to the column's bottom: no room below, so the card goes above.
        element: save,
        popover: {
          title: "Save it",
          description: "Save your changes when you're done.",
        },
      },
      {
        element: history,
        popover: {
          side: "top",
          title: "Season history",
          description:
            "Every practice this season, newest first. Scroll to see more.",
        },
      },
    ]);
    engineRef.current = engine;
  };

  return (
    <section>
      <h2>12. DataGOAT tour</h2>
      <p>
        Opening this section switches to the <code>datagoat</code> theme. The
        tour runs over the mock app column below. Step 3 has no target. The
        full-width card is measured against the column; change its width or
        center it while the tour is open to see the card follow. With "Delay
        step changes" on, the demo scrolls the column itself and, on each Next
        or Back, the spotlight and the card wait 300ms (where the goat would
        crouch), then move together as the scroll starts.
      </p>
      <div className="demo-controls">
        <button type="button" className="demo-target" onClick={startTour}>
          Start tour
        </button>
        <label>
          <input
            type="checkbox"
            checked={dots}
            onChange={(e) => setDots(e.target.checked)}
          />
          Dot progress
        </label>
        <label>
          <input
            type="checkbox"
            checked={prevOnFirst}
            onChange={(e) => setPrevOnFirst(e.target.checked)}
          />
          Previous on the first step
        </label>
        <label>
          <input
            type="checkbox"
            checked={fullWidth}
            onChange={(e) => setFullWidth(e.target.checked)}
          />
          Full-width card
        </label>
        <label>
          Column width
          <select
            value={columnWidth}
            onChange={(e) => setColumnWidth(Number(e.target.value))}
          >
            <option value={360}>360px</option>
            <option value={390}>390px</option>
            <option value={440}>440px</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={centerColumn}
            onChange={(e) => setCenterColumn(e.target.checked)}
          />
          Center the column
        </label>
        <label>
          <input
            type="checkbox"
            checked={spotlight}
            onChange={(e) => setSpotlight(e.target.checked)}
          />
          Spotlight
        </label>
        <label>
          <input
            type="checkbox"
            checked={blockPage}
            onChange={(e) => setBlockPage(e.target.checked)}
          />
          Block page
        </label>
        <label>
          <input
            type="checkbox"
            checked={perch}
            onChange={(e) => setPerch(e.target.checked)}
          />
          Perch (needs Spotlight)
        </label>
        <label>
          <input
            type="checkbox"
            checked={entrance}
            onChange={(e) => setEntrance(e.target.checked)}
          />
          Entrance (needs Full width)
        </label>
        <label>
          <input
            type="checkbox"
            checked={delay}
            onChange={(e) => setDelay(e.target.checked)}
          />
          Delay step changes (300ms, needs Full width)
        </label>
      </div>
      <p className="dg-message" aria-live="polite">
        {message}
      </p>
      <p className="dg-message">
        Clicks on the mock page: {pageClicks}. With "Block page" on, clicking
        the page during the tour doesn't count.
      </p>

      <div
        ref={columnRef}
        className="dg-column"
        data-testid="dg-column"
        style={{
          width: columnWidth,
          marginInline: centerColumn ? "auto" : undefined,
        }}
      >
        <header className="dg-header">
          <span className="dg-logo">DataGOAT</span>
          <button ref={menuRef} type="button" className="dg-icon-btn">
            Menu
          </button>
        </header>
        <div className="dg-body">
          <div className="dg-help-card">
            <strong>New here?</strong> Take a quick tour of this screen.
          </div>
          <button ref={logRef} type="button" className="dg-pill">
            + Log practice
          </button>
          <div ref={statsRef} className="dg-card">
            <div className="dg-card-title">This week</div>
            <div className="dg-stats">
              <span>
                <b>4</b> practices
              </span>
              <span>
                <b>6.5</b> hours
              </span>
              <span>
                <b>82%</b> goals
              </span>
            </div>
          </div>
          <div ref={historyRef} className="dg-card dg-tall">
            <div className="dg-card-title">Season history</div>
            {Array.from({ length: 24 }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static mock rows.
              <div key={i} className="dg-row">
                Practice {24 - i}
              </div>
            ))}
          </div>
        </div>
        <footer className="dg-footer">
          <button ref={saveRef} type="button" className="dg-save">
            Save
          </button>
        </footer>
      </div>
    </section>
  );
}
