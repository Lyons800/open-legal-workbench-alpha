const maxUnits = 2_097_152;

export function isPageTextBinding(value) {
  return Boolean(
    value &&
    Object.keys(value).sort().join(',') === 'byteLength,sha256' &&
    Number.isSafeInteger(value.byteLength) &&
    value.byteLength >= 0 &&
    value.byteLength <= maxUnits &&
    typeof value.sha256 === 'string' &&
    /^[a-f0-9]{64}$/u.test(value.sha256),
  );
}

export function visualSelectionResult(value) {
  if (!value || typeof value !== 'object') return false;
  const keys = Object.keys(value).sort().join(',');
  if (value.state === 'handoff')
    return (
      keys === 'direction,state' &&
      (value.direction === 'forward' || value.direction === 'backward')
    );

  if (value.state === 'ready' || value.state === 'unavailable' || value.state === 'invalid')
    return keys === 'state';
  return (
    value.state === 'selected' &&
    keys === 'end,quoteSha256,start,state' &&
    Number.isSafeInteger(value.start) &&
    Number.isSafeInteger(value.end) &&
    value.start >= 0 &&
    value.end > value.start &&
    value.end <= maxUnits &&
    typeof value.quoteSha256 === 'string' &&
    /^[a-f0-9]{64}$/u.test(value.quoteSha256)
  );
}
