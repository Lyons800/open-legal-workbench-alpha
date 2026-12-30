import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { useInputIntent } from '../../ui/InputIntent.js';

type Editor = HTMLInputElement | HTMLTextAreaElement;
type FieldView = {
  key: string;
  value: string;
  start: number;
  end: number;
  direction: 'forward' | 'backward' | 'none';
  top: number;
  left: number;
};
type EditorSnapshot = {
  owner: string;
  fields: FieldView[];
  scrolls: { key: string; top: number; left: number }[];
  focused: Editor | null;
  focusKey: string | null;
  intentEpoch: number;
};
const fields = (scope: HTMLElement) => [
  ...scope.querySelectorAll<Editor>('[data-conversation-editor]'),
];
const scrolls = (scope: HTMLElement) => [
  ...scope.querySelectorAll<HTMLElement>('[data-conversation-editor-scroll]'),
];

/** Transient native view state only; never authority, draft persistence or native undo history. */
export function useConversationEditorContinuity({
  scope,
  owner,
  checking,
  available,
  authorizationCurrent,
}: {
  scope: RefObject<HTMLElement | null>;
  owner: string;
  checking: boolean;
  available: boolean;
  authorizationCurrent: () => boolean;
}) {
  const currentOwner = useRef(owner),
    initialHeadingOwner = useRef<string | null>(null),
    snapshot = useRef<EditorSnapshot | null>(null);
  const intent = useInputIntent();
  // A different owner/draft can never consume the prior editor's private view state.
  if (currentOwner.current !== owner) {
    currentOwner.current = owner;
    initialHeadingOwner.current = null;
    snapshot.current = null;
  }
  const clear = useCallback(() => {
    snapshot.current = null;
  }, []);
  const capture = useCallback(() => {
    const region = scope.current;
    if (!region || region.hidden || snapshot.current) return;
    const editors = fields(region);
    if (!editors.length) return;
    const focused = editors.find((element) => element === document.activeElement) ?? null;
    const values = editors.flatMap((element): FieldView[] => {
      // An OS composition belongs to the browser; a discarded candidate session is not replayable.
      if (intent.composing.current.has(element)) return [];
      return [
        {
          key: element.dataset.conversationEditor!,
          value: element.value,
          start: element.selectionStart ?? 0,
          end: element.selectionEnd ?? 0,
          direction: element.selectionDirection ?? 'none',
          top: element.scrollTop,
          left: element.scrollLeft,
        },
      ];
    });
    snapshot.current = {
      owner: currentOwner.current,
      fields: values,
      scrolls: scrolls(region).map((element) => ({
        key: element.dataset.conversationEditorScroll!,
        top: element.scrollTop,
        left: element.scrollLeft,
      })),
      focused,
      focusKey:
        focused && !intent.composing.current.has(focused)
          ? focused.dataset.conversationEditor!
          : null,
      intentEpoch: intent.epoch.current,
    };
  }, [intent, scope]);
  useLayoutEffect(() => {
    const saved = snapshot.current,
      region = scope.current;
    if (checking || !available || !authorizationCurrent() || !region || region.hidden || !saved)
      return;
    snapshot.current = null;
    if (saved.owner !== owner) return;
    const restored = new Map<string, Editor>();
    for (const element of fields(region)) {
      const view = saved.fields.find((field) => field.key === element.dataset.conversationEditor);
      if (!view || view.value !== element.value || intent.composing.current.has(element)) continue;
      element.setSelectionRange(view.start, view.end, view.direction);
      restored.set(view.key, element);
    }
    const focused = saved.focusKey ? restored.get(saved.focusKey) : null;
    const active = document.activeElement;
    if (
      focused &&
      !focused.disabled &&
      saved.intentEpoch === intent.epoch.current &&
      (!active ||
        active === document.body ||
        active === document.documentElement ||
        active === saved.focused)
    )
      focused.focus({ preventScroll: true });
    // Native selection/focus can scroll a field; restore its own viewport afterwards.
    for (const view of saved.fields) {
      const element = restored.get(view.key);
      if (element) {
        element.scrollTop = view.top;
        element.scrollLeft = view.left;
      }
    }
    for (const element of scrolls(region)) {
      const view = saved.scrolls.find(
        (item) => item.key === element.dataset.conversationEditorScroll,
      );
      if (view) {
        element.scrollTop = view.top;
        element.scrollLeft = view.left;
      }
    }
  }, [available, authorizationCurrent, checking, intent, owner, scope]);
  const focusNoteHeading = useCallback((heading: HTMLHeadingElement | null) => {
    // Activity can reconnect this effect again after a snapshot was consumed. A draft owns
    // its initial heading focus once, rather than treating each reconnect as a new user action.
    if (!heading || initialHeadingOwner.current === currentOwner.current) return;
    initialHeadingOwner.current = currentOwner.current;
    if (!snapshot.current) heading?.focus();
  }, []);
  return { capture, clear, focusNoteHeading };
}
