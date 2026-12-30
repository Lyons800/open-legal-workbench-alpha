export interface Passage {
  startByte: number;
  endByte: number;
  quote: string;
}

export class PassageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PassageError';
  }
}

function isBoundary(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) return true;
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return !(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff);
}

/** DOM ranges use UTF-16; the evidence contract addresses half-open UTF-8 bytes. */
export function passageFromOffsets(text: string, start: number, end: number): Passage {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end > text.length ||
    !isBoundary(text, start) ||
    !isBoundary(text, end)
  ) {
    throw new PassageError('Select a complete passage inside this source.');
  }
  const encoder = new TextEncoder();
  return {
    startByte: encoder.encode(text.slice(0, start)).byteLength,
    endByte: encoder.encode(text.slice(0, end)).byteLength,
    quote: text.slice(start, end),
  };
}

/** Matching is literal: no whitespace folding, normalization, trimming, or fuzzy retargeting. */
export function locatePassage(text: string, quote: string): Passage {
  if (quote.length === 0) throw new PassageError('Enter an exact passage from the extracted text.');
  const start = text.indexOf(quote);
  if (start === -1)
    throw new PassageError('This passage does not exactly match the extracted text.');
  if (text.indexOf(quote, start + 1) !== -1) {
    throw new PassageError(
      'This passage appears more than once. Include more text to identify it.',
    );
  }
  return passageFromOffsets(text, start, start + quote.length);
}

export function selectedPassage(container: HTMLElement, text: string): Passage | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer))
    return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(container);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  prefix.setEnd(range.endContainer, range.endOffset);
  const end = prefix.toString().length;
  const passage = passageFromOffsets(text, start, end);
  if (passage.quote !== range.toString()) {
    throw new PassageError('The displayed passage changed. Select it again.');
  }
  return passage;
}

export function characterOffsets(text: string, passage: Passage): { start: number; end: number } {
  const bytes = new TextEncoder().encode(text);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  if (
    passage.startByte < 0 ||
    passage.endByte > bytes.byteLength ||
    passage.endByte <= passage.startByte
  ) {
    throw new PassageError('This passage is outside the displayed extraction.');
  }
  const start = decoder.decode(bytes.slice(0, passage.startByte)).length;
  const quote = decoder.decode(bytes.slice(passage.startByte, passage.endByte));
  if (quote !== passage.quote)
    throw new PassageError('This passage belongs to a different extraction.');
  return { start, end: start + quote.length };
}
