// One page block is shared by every engine that uses `blockPage`, so two tours open at
// the same time don't block each other's popovers, and the page stays blocked until the
// last of them is released.

/** Containers of the engines blocking the page now, with how many blocks each holds.
 *  They are never made inert. */
const blockers = new Map<Element, number>();
/** The elements this module made inert. Elements that were already inert are not here. */
const blocked = new Set<Element>();
let observer: MutationObserver | null = null;

function block(node: Node) {
  if (!(node instanceof Element) || blockers.has(node)) return;
  if (node.hasAttribute("inert")) return;
  node.setAttribute("inert", "");
  blocked.add(node);
}

/** Makes every child of `<body>` except the containers of blocking engines inert (no
 *  clicks, no focus, hidden from assistive technology), including children added while the
 *  page is blocked. Elements that were already inert are left alone. If `container` was
 *  made inert by another engine's block, it is released from it.
 *
 *  Returns a function that ends this block. The page is unblocked, and `<body>` no longer
 *  watched, when the last block ends; only the elements this module made inert are
 *  cleared. */
export function blockPage(container: HTMLElement): () => void {
  blockers.set(container, (blockers.get(container) ?? 0) + 1);
  if (blocked.delete(container)) container.removeAttribute("inert");
  for (const child of Array.from(document.body.children)) block(child);
  if (!observer) {
    observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (node.parentNode === document.body) block(node);
        }
      }
    });
    observer.observe(document.body, { childList: true });
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (blockers.get(container) ?? 1) - 1;
    if (count > 0) blockers.set(container, count);
    else blockers.delete(container);
    if (blockers.size > 0) return;
    observer?.disconnect();
    observer = null;
    for (const el of blocked) el.removeAttribute("inert");
    blocked.clear();
  };
}
