export const LEGACY_SOURCE_MEDIA_TYPES = [
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export function isLegacyMediaType(mediaType: unknown): boolean {
  return LEGACY_SOURCE_MEDIA_TYPES.some((legacy) => legacy === mediaType);
}

export function requireLegacyMediaType(mediaType: unknown): void {
  if (!isLegacyMediaType(mediaType)) throw new SourceProfileUnsupported();
}

export class SourceProfileUnavailable extends Error {
  readonly code = 'SOURCE_PROFILE_UNAVAILABLE';

  constructor() {
    super('The source profile is temporarily unavailable. Refresh to check current access.');
    this.name = 'SourceProfileUnavailable';
  }
}

export class SourceProfileUnsupported extends Error {
  readonly code = 'SOURCE_PROFILE_UNSUPPORTED';

  constructor(
    message = 'This matter has sources outside this collection profile. Use the mixed-source view.',
  ) {
    super(message);
    this.name = 'SourceProfileUnsupported';
  }
}
