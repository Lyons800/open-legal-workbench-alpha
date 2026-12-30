/** Deliberately ignores admin credentials and refuses URL role/session overrides. */
export function applicationDatabaseUrl(connectionString: string | undefined): string {
  try {
    if (!connectionString?.trim()) throw new Error();
    const address = new URL(connectionString);
    if (
      !['postgres:', 'postgresql:'].includes(address.protocol) ||
      address.username !== 'legal_workbench_app' ||
      address.searchParams.has('user') ||
      address.searchParams.has('options')
    )
      throw new Error();
    return connectionString;
  } catch {
    throw new Error('Explicit application database configuration required.');
  }
}
