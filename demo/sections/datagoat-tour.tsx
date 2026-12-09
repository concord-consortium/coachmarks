import { useEffect, useRef, useState } from "react";
import { type EngineHandle, createCoachmarksEngine } from "../../src";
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

/** A narrow mock of the DataGOAT app column (dark, sticky heading, controls of several
 *  sizes, one panel taller than the viewport) with a DataGOAT-style tour over it. Later
 *  phases add toggles here for full-width placement, the spotlight, page blocking and the
 *  perch. */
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
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => () => engineRef.current?.destroy(), []);

  const startTour = () => {
    const menu = menuRef.current;
    const log = logRef.current;
    const stats = statsRef.current;
    const history = historyRef.current;
    const save = saveRef.current;
    if (!menu || !log || !stats || !history || !save) return;
    engineRef.current?.destroy();
    setMessage(null);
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
                  0) + 10,
            },
          }
        : {}),
      onPreviousFromFirstStep: () => {
        engine.destroy();
        setMessage("Back to the help card (onPreviousFromFirstStep).");
      },
      onCancelRequested: () => engine.destroy(),
      onDestroyed: () => {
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
        center it while the tour is open to see the card follow.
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
      </div>
      <p className="dg-message" aria-live="polite">
        {message}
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
