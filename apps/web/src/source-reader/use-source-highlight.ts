import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

const highlightName = 'source-evidence';

interface Offsets {
  start: number;
  end: number;
}

interface NativeSelection {
  identity: string;
  text: string;
  anchor: number;
  focus: number;
}

function logicalOffset(container: HTMLElement, node: Node | null, offset: number): number | null {
  if (!node || !container.contains(node)) return null;
  const prefix = container.ownerDocument.createRange();
  prefix.selectNodeContents(container);
  prefix.setEnd(node, offset);
  return prefix.toString().length;
}

function textPoint(container: HTMLElement, offset: number): { node: Node; offset: number } | null {
  if (!Number.isSafeInteger(offset) || offset < 0) return null;
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const length = node.textContent?.length ?? 0;
    if (remaining <= length) return { node, offset: remaining };
    remaining -= length;
  }
  return null;
}

function sourceRange(container: HTMLElement, text: string, offsets: Offsets): Range | null {
  if (container.textContent !== text || offsets.end <= offsets.start) return null;
  const start = textPoint(container, offsets.start);
  const end = textPoint(container, offsets.end);
  if (!start || !end) return null;
  const range = container.ownerDocument.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range.toString() === text.slice(offsets.start, offsets.end) ? range : null;
}

/** Vertical jump for this wrapped canonical reader; never changes selection, focus or markup. */
function scrollRange(range: Range, container: HTMLElement) {
  const view = container.ownerDocument.defaultView;
  if (!view) return;
  for (let parent = container.parentElement; parent; parent = parent.parentElement) {
    if (
      parent === container.ownerDocument.scrollingElement ||
      parent.scrollHeight <= parent.clientHeight ||
      !/auto|scroll|hidden/u.test(view.getComputedStyle(parent).overflowY)
    )
      continue;
    const target = range.getBoundingClientRect();
    const viewport = parent.getBoundingClientRect();
    parent.scrollBy({
      top:
        target.top + target.height / 2 - viewport.top - parent.clientTop - parent.clientHeight / 2,
      behavior: 'instant',
    });
  }
  if (container.ownerDocument.documentElement.scrollHeight > view.innerHeight) {
    const target = range.getBoundingClientRect();
    view.scrollBy({
      top: target.top + target.height / 2 - view.innerHeight / 2,
      behavior: 'instant',
    });
  }
}

/**
 * Native CSS painting leaves the source and Selection untouched. The older-browser fallback
 * owns only a validated event-to-layout snapshot, never a selection across reauthorization.
 */
export function useSourceHighlight({
  container,
  identity,
  text,
  offsets,
  visible,
  evidenceTab,
}: {
  container: RefObject<HTMLPreElement | null>;
  identity: string;
  text: string;
  offsets: Offsets | null;
  visible: boolean;
  evidenceTab: boolean;
}) {
  const [customHighlights] = useState(
    () =>
      typeof Highlight === 'function' &&
      typeof CSS !== 'undefined' &&
      'highlights' in CSS &&
      CSS.supports('selector(::highlight(source-evidence))'),
  );
  const [narrowQuery] = useState(() => window.matchMedia('(max-width: 1280px)'));
  const [narrow, setNarrow] = useState(narrowQuery.matches);
  useLayoutEffect(() => {
    const update = () => setNarrow(narrowQuery.matches);
    update(); // Re-read after Activity concealment, when the subscription was disconnected.
    narrowQuery.addEventListener('change', update);
    return () => narrowQuery.removeEventListener('change', update);
  }, [narrowQuery]);
  const paneVisible = visible && (!narrow || !evidenceTab);
  const pending = useRef<NativeSelection | null>(null);
  const start = offsets?.start;
  const end = offsets?.end;

  useLayoutEffect(() => {
    if (!paneVisible) return;
    const element = container.current;
    if (!element) return;
    return () => {
      pending.current = null;
      const selection = element.ownerDocument.getSelection();
      // Activity can retain hidden DOM and its native Selection. Relinquish only this reader's
      // range synchronously; another focused surface owns its own selection.
      if (!selection) return;
      const ranges = Array.from({ length: selection.rangeCount }, (_, index) =>
        selection.getRangeAt(index),
      );
      for (const range of ranges) if (range.intersectsNode(element)) selection.removeRange(range);
    };
  }, [container, identity, text, paneVisible]);

  useLayoutEffect(() => {
    if (!customHighlights || !paneVisible || start === undefined || end === undefined) return;
    const element = container.current;
    if (!element) return;
    const range = sourceRange(element, text, { start, end });
    if (!range) return;
    const highlight = new Highlight(range);
    CSS.highlights.set(highlightName, highlight);
    return () => {
      // A newer visible owner must not be deleted by an older reader's cleanup.
      if (CSS.highlights.get(highlightName) === highlight) CSS.highlights.delete(highlightName);
      highlight.clear();
    };
  }, [container, identity, text, start, end, customHighlights, paneVisible]);

  useLayoutEffect(() => {
    if (customHighlights) return;
    const cancel = () => {
      pending.current = null;
    };
    const document = container.current?.ownerDocument;
    document?.addEventListener('pointerdown', cancel, true);
    document?.addEventListener('keydown', cancel, true);
    document?.addEventListener('focusin', cancel, true);
    return () => {
      cancel();
      document?.removeEventListener('pointerdown', cancel, true);
      document?.removeEventListener('keydown', cancel, true);
      document?.removeEventListener('focusin', cancel, true);
    };
  }, [container, customHighlights, paneVisible]);

  useLayoutEffect(() => {
    const snapshot = pending.current;
    pending.current = null;
    if (!snapshot || !paneVisible || snapshot.identity !== identity || snapshot.text !== text)
      return;
    const element = container.current;
    if (
      !element?.isConnected ||
      element.ownerDocument.activeElement !== element ||
      element.textContent !== text
    )
      return;
    const selection = element.ownerDocument.getSelection();
    if (
      !selection ||
      logicalOffset(element, selection.anchorNode, selection.anchorOffset) === null ||
      logicalOffset(element, selection.focusNode, selection.focusOffset) === null
    )
      return;
    const anchor = textPoint(element, snapshot.anchor);
    const focus = textPoint(element, snapshot.focus);
    if (!anchor || !focus) return;
    if (
      logicalOffset(element, selection.anchorNode, selection.anchorOffset) === snapshot.anchor &&
      logicalOffset(element, selection.focusNode, selection.focusOffset) === snapshot.focus
    )
      return;
    selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
  });

  const captureNativeSelection = useCallback(() => {
    pending.current = null;
    if (customHighlights || !paneVisible) return;
    const element = container.current;
    if (!element || element.ownerDocument.activeElement !== element || element.textContent !== text)
      return;
    const selection = element.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
    const anchor = logicalOffset(element, selection.anchorNode, selection.anchorOffset);
    const focus = logicalOffset(element, selection.focusNode, selection.focusOffset);
    if (
      anchor === null ||
      focus === null ||
      selection.toString() !== text.slice(Math.min(anchor, focus), Math.max(anchor, focus))
    )
      return;
    pending.current = { identity, text, anchor, focus };
  }, [container, identity, text, customHighlights, paneVisible]);

  const scrollToHighlight = useCallback(() => {
    const element = container.current;
    if (!element || !paneVisible || start === undefined || end === undefined) return;
    if (!customHighlights) {
      element.querySelector('mark')?.scrollIntoView({ block: 'center', behavior: 'instant' });
      return;
    }
    const range = sourceRange(element, text, { start, end });
    if (range) scrollRange(range, element);
  }, [container, text, start, end, customHighlights, paneVisible]);

  return { customHighlights, captureNativeSelection, scrollToHighlight, paneVisible, narrow };
}
