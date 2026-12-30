import type { ReadingPosition } from '../source-search/inspection.js';

function point(element: HTMLElement, wanted: number) {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let remaining = wanted;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const length = node.textContent?.length ?? 0;
    if (remaining <= length) return { node, offset: remaining };
    remaining -= length;
  }
  return null;
}
function caretRect(element: HTMLElement, offset: number) {
  const at = point(element, offset);
  if (!at) return null;
  const range = element.ownerDocument.createRange();
  range.setStart(at.node, at.offset);
  range.collapse(true);
  const rect = range.getBoundingClientRect();
  return rect.height ? rect : null;
}
/** Read-only Range geometry; never installs a document Selection or changes source nodes. */
export function captureReadingPosition(element: HTMLElement, text: string): ReadingPosition | null {
  const scroll = element.closest<HTMLElement>('.paper-scroll');
  const view = element.ownerDocument.defaultView;
  if (!scroll || !view || !element.getClientRects().length || element.textContent !== text)
    return null;
  const viewport = scroll.getBoundingClientRect().top + scroll.clientTop;
  const top = Math.max(viewport + 1, element.getBoundingClientRect().top + 1);
  // Canonical pre-wrap text has monotone line geometry. Find its first visible logical position
  // without depending on a browser-specific caret-from-point extension or repeated quote matching.
  let low = 0,
    high = text.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const rect = caretRect(element, middle);
    if (rect && rect.bottom <= top) low = middle + 1;
    else high = middle;
  }
  if (
    low > 0 &&
    low < text.length &&
    text.charCodeAt(low) >= 0xdc00 &&
    text.charCodeAt(low) <= 0xdfff &&
    text.charCodeAt(low - 1) >= 0xd800 &&
    text.charCodeAt(low - 1) <= 0xdbff
  )
    --low;
  const rect = caretRect(element, low);
  if (!rect) return null;
  const style = view.getComputedStyle(element);
  return {
    scrollTop: scroll.scrollTop,
    scrollLeft: scroll.scrollLeft,
    width: element.getBoundingClientRect().width,
    origin: element.getBoundingClientRect().top - viewport + scroll.scrollTop,
    font: style.font,
    lineHeight: style.lineHeight,
    anchor: low,
    delta: rect.top - viewport,
  };
}
export function restoreReadingPosition(
  element: HTMLElement,
  text: string,
  position: ReadingPosition,
) {
  const scroll = element.closest<HTMLElement>('.paper-scroll');
  const view = element.ownerDocument.defaultView;
  if (!scroll || !view || !element.getClientRects().length || element.textContent !== text)
    return false;
  const style = view.getComputedStyle(element);
  if (
    Math.abs(element.getBoundingClientRect().width - position.width) < 0.5 &&
    Math.abs(
      element.getBoundingClientRect().top -
        scroll.getBoundingClientRect().top -
        scroll.clientTop +
        scroll.scrollTop -
        position.origin,
    ) < 0.5 &&
    style.font === position.font &&
    style.lineHeight === position.lineHeight
  ) {
    scroll.scrollTo({ top: position.scrollTop, left: position.scrollLeft, behavior: 'instant' });
    return true;
  }
  const rect = caretRect(element, position.anchor);
  if (!rect) return false;
  scroll.scrollBy({
    top: rect.top - scroll.getBoundingClientRect().top - scroll.clientTop - position.delta,
    behavior: 'instant',
  });
  return true;
}
