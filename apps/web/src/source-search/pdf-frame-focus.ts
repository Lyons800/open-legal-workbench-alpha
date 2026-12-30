const handoffs = new WeakSet<Event>();
let pending: { frame: HTMLIFrameElement; destination: HTMLElement; expires: number } | undefined;

export function isPdfFrameHandoff(event: Event | undefined) {
  if (!event || event.type !== 'focus' || !event.isTrusted) return false;
  if (handoffs.has(event)) return true;
  const intent = pending;
  pending = undefined;
  if (
    !intent ||
    performance.now() > intent.expires ||
    !intent.frame.isConnected ||
    !intent.destination.isConnected ||
    !document.hasFocus() ||
    document.visibilityState !== 'visible'
  )
    return false;
  handoffs.add(event);
  return true;
}

export function focusFromPdfFrame(frame: HTMLIFrameElement, destination: HTMLElement) {
  if (
    !frame.isConnected ||
    !destination.isConnected ||
    document.activeElement !== frame ||
    !document.hasFocus() ||
    document.visibilityState !== 'visible'
  )
    return;
  const intent = { frame, destination, expires: performance.now() + 200 };
  pending = intent;
  const clear = () => {
    if (pending === intent) pending = undefined;
    document.removeEventListener('visibilitychange', clear);
  };
  // Mark the exact browser event when the first authority listener receives it.
  document.addEventListener('visibilitychange', clear, { once: true });
  window.setTimeout(clear, 200);
  destination.focus({ preventScroll: true });
}
