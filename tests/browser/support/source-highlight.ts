import type { Locator } from '@playwright/test';

/** Inspect the actual owned native highlight range, or the explicit mark capability fallback. */
export async function sourceHighlightText(source: Locator): Promise<string> {
  return source.evaluate((element) => {
    const container = element.matches('.source-text')
      ? element
      : element.querySelector('.source-text');
    if (!container) return '';
    const mark = container.querySelector('mark');
    if (mark) return mark.textContent ?? '';
    if (typeof CSS === 'undefined' || !('highlights' in CSS)) return '';
    return [...(CSS.highlights.get('source-evidence') ?? [])]
      .filter(
        (range): range is Range =>
          range instanceof Range &&
          container.contains(range.startContainer) &&
          container.contains(range.endContainer),
      )
      .map((range) => range.toString())
      .join('');
  });
}

export async function sourceHighlightInView(source: Locator): Promise<boolean> {
  return source.evaluate((element) => {
    const scroll = element.closest('.paper-scroll');
    if (!scroll) return false;
    const mark = element.querySelector('mark');
    const range =
      typeof CSS !== 'undefined' && 'highlights' in CSS
        ? [...(CSS.highlights.get('source-evidence') ?? [])].find(
            (item) => element.contains(item.startContainer) && element.contains(item.endContainer),
          )
        : undefined;
    const rect =
      mark?.getBoundingClientRect() ??
      (range instanceof Range ? range.getBoundingClientRect() : null);
    if (!rect || !rect.height) return false;
    const viewport = scroll.getBoundingClientRect();
    return rect.bottom > viewport.top && rect.top < viewport.bottom;
  });
}
