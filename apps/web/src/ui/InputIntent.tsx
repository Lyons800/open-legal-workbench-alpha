import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';

/** No text or editor snapshots live here. This lifetime survives an Activity session recheck. */
const InputIntentContext = createContext<{
  epoch: { current: number };
  composing: { current: WeakSet<EventTarget> };
} | null>(null);

export function InputIntentProvider({ children }: { children: ReactNode }) {
  const epoch = useRef(0),
    composing = useRef(new WeakSet<EventTarget>());
  const value = useMemo(() => ({ epoch, composing }), []);
  useEffect(() => {
    const intent = () => {
      ++epoch.current;
    };
    const focus = (event: FocusEvent) => {
      if (event.target !== document.body && event.target !== document.documentElement) intent();
    };
    const start = (event: CompositionEvent) => {
      if (event.target) {
        composing.current.add(event.target);
        intent();
      }
    };
    const end = (event: CompositionEvent) => {
      if (event.target) composing.current.delete(event.target);
    };
    document.addEventListener('pointerdown', intent, true);
    document.addEventListener('keydown', intent, true);
    document.addEventListener('focusin', focus, true);
    document.addEventListener('compositionstart', start, true);
    document.addEventListener('compositionend', end, true);
    return () => {
      document.removeEventListener('pointerdown', intent, true);
      document.removeEventListener('keydown', intent, true);
      document.removeEventListener('focusin', focus, true);
      document.removeEventListener('compositionstart', start, true);
      document.removeEventListener('compositionend', end, true);
    };
  }, []);
  return <InputIntentContext.Provider value={value}>{children}</InputIntentContext.Provider>;
}

export function useInputIntent() {
  const value = useContext(InputIntentContext);
  if (!value) throw new Error('Native editor continuity requires the application input owner.');
  return value;
}
