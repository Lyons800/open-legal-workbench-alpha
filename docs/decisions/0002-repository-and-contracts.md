# 0002 Small monorepo and owned wire contracts

Status: Accepted

## Decision

Use pnpm workspaces and one committed lockfile for TypeScript. Node 24 LTS is the initial runtime;
exact direct dependencies and a tested CI patch are pinned. Use strict TypeScript project
references. Add Python with uv and a lockfile only when the real document service arrives; add its
complete verification then.

The initial packages are `apps/server` and `packages/contracts`. Add the browser, document service
and deployment files with executable consumers. A folder diagram does not justify empty packages or
duplicate tooling.

TypeBox is the initial schema source for shared wire records. Export JSON Schema deterministically
for non-TypeScript consumers. Check generated output drift in CI. Domain types remain owned by their
module; shared contracts do not expose ORM, HTTP-framework or model-provider types.

## Alternatives and consequences

Nx/Turborepo caching, generated public SDKs and multiple schema-definition systems are deferred
until actual consumers establish a need. Dependency-cruiser plus compiler references enforce the
initial graph. New public fields and semantics require explicit compatibility review; this initial
private contract is provisional.

## Verification

Frozen, script-restricted installs; strict compilation; lint; cycle/boundary tests; schema drift
checks; and meaningful behavioral tests run through `pnpm check`.
