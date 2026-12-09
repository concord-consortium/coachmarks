/** Makes every child of `<body>` except `container` inert (no clicks, no focus, hidden from
 *  assistive technology), including children added while the page is blocked. Elements
 *  that were already inert are left alone. Returns a function that clears `inert` from
 *  exactly the elements this call made inert and stops watching `<body>`. */
export function blockPage(container: HTMLElement): () => void {
  const blocked: Element[] = [];
  const block = (node: Node) => {
    if (!(node instanceof Element) || node === container) return;
    if (node.hasAttribute("inert")) return;
    node.setAttribute("inert", "");
    blocked.push(node);
  };
  for (const child of Array.from(document.body.children)) block(child);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (node.parentNode === document.body) block(node);
      }
    }
  });
  observer.observe(document.body, { childList: true });
  let released = false;
  return () => {
    if (released) return;
    released = true;
    observer.disconnect();
    for (const el of blocked) el.removeAttribute("inert");
  };
}
