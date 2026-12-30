export interface ContractIssue {
  readonly path: string;
  readonly keyword: string;
  readonly message: string;
}

interface ValidatorIssue {
  readonly instancePath: string;
  readonly keyword: string;
  readonly message?: string;
}

/** Shared by server and browser validators; never retains input or validator contexts. */
export class ContractValidationError extends Error {
  readonly issues: readonly ContractIssue[];

  constructor(
    readonly contract: string,
    errors: readonly (ContractIssue | ValidatorIssue)[],
  ) {
    super(`Invalid ${contract} contract`);
    this.name = 'ContractValidationError';
    this.issues = Object.freeze(
      errors.map((error) =>
        Object.freeze({
          path: 'instancePath' in error ? error.instancePath : error.path,
          keyword: error.keyword,
          message: error.message ?? 'Invalid value',
        }),
      ),
    );
  }
}
