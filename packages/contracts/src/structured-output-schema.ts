// Derive the provider subset from the canonical owned schema. Admission limits stay enforced
// by the application even when a processor's structured-output dialect omits those keywords.
export function projectStructuredOutputSchema(value: unknown): unknown {
  if (Array.isArray(value)) return Object.freeze(value.map(projectStructuredOutputSchema));
  if (typeof value !== 'object' || value === null) return value;
  const removed = new Set([
    '$id',
    '$schema',
    'format',
    'pattern',
    'minLength',
    'maxLength',
    'minItems',
    'maxItems',
    'uniqueItems',
  ]);
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (removed.has(key)) continue;
    if (key === 'const') result.enum = Object.freeze([child]);
    else result[key] = projectStructuredOutputSchema(child);
  }
  return Object.freeze(result);
}
