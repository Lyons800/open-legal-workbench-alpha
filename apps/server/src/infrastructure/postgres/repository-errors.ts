export class RepositoryAccessDenied extends Error {
  override readonly name = 'RepositoryAccessDenied';
  constructor() {
    super('Resource is unavailable to this principal');
  }
}

export class RepositoryConflict extends Error {
  override readonly name = 'RepositoryConflict';
}
