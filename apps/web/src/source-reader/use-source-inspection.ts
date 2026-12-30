import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { Passage } from '../selection.js';
import type {
  ReaderContinuation,
  InspectionView,
  ReadingPosition,
} from '../source-search/inspection.js';
import { useInputIntent } from '../ui/InputIntent.js';
import { captureReadingPosition, restoreReadingPosition } from './inspection-position.js';

export function useSourceInspection({
  container,
  text,
  continuation,
  visible,
  passage,
  activeEvidenceId,
  evidenceOpen,
  railView,
  scrollToHighlight,
}: {
  container: RefObject<HTMLPreElement | null>;
  text: string;
  continuation?: ReaderContinuation | undefined;
  visible: boolean;
  passage: Passage | null;
  activeEvidenceId: string | null;
  evidenceOpen: boolean;
  railView: 'text' | 'evidence';
  scrollToHighlight: () => void;
}) {
  const input = useInputIntent();
  const latest = useRef({ text, passage, activeEvidenceId, evidenceOpen, railView });
  latest.current = { text, passage, activeEvidenceId, evidenceOpen, railView };
  const lastPosition = useRef<ReadingPosition | null>(continuation?.view?.position ?? null);
  const applied = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element || !continuation) return;
    const scroll = element.closest<HTMLElement>('.paper-scroll');
    const remember = () => {
      const value = captureReadingPosition(element, latest.current.text);
      if (value) lastPosition.current = value;
    };
    const capture = (): InspectionView => {
      remember();
      const current = latest.current;
      return {
        position: lastPosition.current,
        passage: current.passage
          ? { startByte: current.passage.startByte, endByte: current.passage.endByte }
          : null,
        activeEvidenceId: current.activeEvidenceId,
        evidenceOpen: current.evidenceOpen,
        railView: current.railView,
        focused: element.ownerDocument.activeElement === element,
        inputEpoch: input.epoch.current,
      };
    };
    const unregister = continuation.register(capture);
    scroll?.addEventListener('scroll', remember, { passive: true });
    return () => {
      unregister();
      scroll?.removeEventListener('scroll', remember);
    };
  }, [container, continuation, input, visible]);
  useLayoutEffect(() => {
    const element = container.current;
    if (!continuation || !visible || !element || applied.current === continuation.readId) return;
    if (continuation.view?.position) {
      if (!restoreReadingPosition(element, text, continuation.view.position)) return;
    } else scrollToHighlight();
    applied.current = continuation.readId;
    if (continuation.claimFocus()) element.focus({ preventScroll: true });
    lastPosition.current = captureReadingPosition(element, text);
  }, [container, continuation, visible, text, scrollToHighlight]);
}
