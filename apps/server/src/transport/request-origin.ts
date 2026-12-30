/** Only literal, canonical HTTP loopback authorities qualify for the local preview profile. */
function loopbackOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      url.origin !== value ||
      url.protocol !== 'http:' ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function allowsLocalPreviewOrigin(
  host: string,
  origin: string | undefined,
  fetchSite: string | undefined,
): boolean {
  const requestOrigin = loopbackOrigin(`http://${host}`);
  if (!requestOrigin || fetchSite === 'cross-site') return false;
  if (origin === undefined) return true;
  if (!loopbackOrigin(origin)) return false;
  // A loopback forwarder can rewrite Host. Browsers control Sec-Fetch-Site and mark a
  // same-origin request before forwarding; JavaScript cannot forge that Sec-* header.
  // Other local sites/ports need an exact Origin/Host match, never merely 'same-site'.
  return origin === requestOrigin || fetchSite === 'same-origin';
}
