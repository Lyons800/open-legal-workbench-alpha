const pureDomain =
  '^apps/server/src/modules/[^/]+/(domain\\.ts$|assessment\\.ts$|source-binding\\.ts$|kernel\\.ts$|policy[^/]*\\.ts$|domain/)';
const confinedEntry =
  '^services/document-candidates/(confined-runtime-proof|confined-candidate-proof)/worker\\.mjs$';
const testFile = '(^|/)(__tests__|tests)/|\\.(test|spec)\\.[cm]?[jt]sx?$';

module.exports = {
  forbidden: [
    {
      name: 'document-candidate-runtime-has-one-public-interface',
      severity: 'error',
      from: { path: '^apps/' },
      to: {
        path: '^services/document-candidates/',
        pathNot: '^services/document-candidates/index\\.(mjs|d\\.mts)$',
      },
    },
    {
      name: 'no-circular-dependencies',
      severity: 'error',
      comment: 'Keep domain and package dependencies acyclic.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-unresolved-imports',
      severity: 'error',
      from: { pathNot: confinedEntry },
      to: { couldNotResolve: true },
    },
    {
      name: 'confined-entries-use-only-fixed-staged-imports',
      severity: 'error',
      comment:
        'These exact virtual files are verified and mounted by the fixed bundle, never resolved from the application host.',
      from: { path: confinedEntry },
      to: {
        couldNotResolve: true,
        pathNot:
          '^(?:/runtime/core\\.js|/literal-engine\\.mjs|/candidate-protocol\\.mjs|/protocol\\.mjs|\\./bindings\\.mjs)$',
      },
    },
    {
      name: 'web-cannot-import-server',
      severity: 'error',
      comment: 'The browser consumes public contracts, never server internals.',
      from: { path: '^apps/web/' },
      to: { path: '^apps/server/' },
    },
    {
      name: 'product-cannot-import-experiments',
      severity: 'error',
      comment:
        'Runtime code uses owned service adapters; experiments remain independent acceptance consumers.',
      from: { path: '^(apps|services)/', pathNot: testFile },
      to: { path: '^experiments/' },
    },
    {
      name: 'contracts-cannot-import-applications',
      severity: 'error',
      from: { path: '^packages/contracts/' },
      to: { path: '^apps/' },
    },
    {
      name: 'contracts-have-no-node-runtime-dependency',
      severity: 'error',
      comment: 'Wire contracts must remain usable in a browser; tests may use node:test.',
      from: { path: '^packages/contracts/src/', pathNot: testFile },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'domain-cannot-import-infrastructure',
      severity: 'error',
      comment: 'Domain and policy decisions do not depend on adapters or transports.',
      from: { path: pureDomain, pathNot: testFile },
      to: {
        path: '(^|/)(infra|infrastructure|transport|adapters)(/|\\.)',
      },
    },
    {
      name: 'domain-has-no-node-runtime-dependency',
      severity: 'error',
      comment: 'Domain decisions must receive runtime effects through application boundaries.',
      from: { path: pureDomain, pathNot: testFile },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'domain-cannot-import-runtime-packages',
      severity: 'error',
      comment: 'Pure domain code consumes contracts, not runtime or framework packages.',
      from: { path: pureDomain, pathNot: testFile },
      to: {
        dependencyTypes: [
          'npm',
          'npm-dev',
          'npm-peer',
          'npm-optional',
          'npm-bundled',
          'npm-no-pkg',
          'npm-unknown',
        ],
        pathNot: '^packages/contracts/|(^|/)@open-legal-workbench/contracts($|/)',
      },
    },
  ],
  options: {
    doNotFollow: { path: '(^|/)node_modules/' },
    exclude: { path: '(^|/)(dist|coverage)(/|$)' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['types', 'import', 'node', 'default'],
    },
    reporterOptions: { dot: { collapsePattern: 'node_modules/[^/]+' } },
  },
};
