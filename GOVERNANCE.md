# Governance

Open Legal Workbench is an early open-source project. The current repository implements a local
browser/source/evidence workflow. The complete legal application, supported production deployment
and extension ecosystem remain work to build and verify.

## Decisions and review

Maintainer responsibilities follow the repository host's granted permissions. The repository owner
coordinates releases and handles [private vulnerability reports](SECURITY.md). Contributors can
propose changes by pull request.

Routine changes are reviewed through pull requests with a concrete problem statement and validation.
For changes to public contracts, authorization, document identity, durable execution, migrations,
external data access or licensing, record the decision and its evidence before treating it as
settled. Seek an independent reviewer for those boundaries. Branch protection and required reviewers
must be configured on the host; a document alone does not enforce them.

Prefer one authoritative permission model and document/version model. Shared operations should serve
people, workers and future agents. New packages and services need a demonstrated consumer or
isolation boundary. Architecture is allowed to change when tests reveal a better option.

## Openness and rights

Original project code uses Apache-2.0. Institutional controls such as identity integration, matter
permissions, audit export, retention, model restrictions and recovery are intended parts of the open
product. Paid hosting or support must not make an independent installation depend on an unadvertised
license server or hosted control plane.

Dependencies and materials retain their own terms. Adding copyleft, source-available or commercial
components requires a distribution decision and an accurate component manifest. An optional adapter
or process boundary does not by itself settle compatibility. Do not copy code from another legal AI
application on the assumption that a public repository permits any use.

Future extension APIs should be versioned from observed integrations. Do not promise indefinite
compatibility for the current `0.0.0` development contracts. Any breaking change must update
consumers, generated schemas and migration guidance together.

## Releases and accountability

CI currently validates changes; it does not publish packages, deploy services or access production
systems. Releases require a separately reviewed process with reproducible artifacts, dependency and
rights inventories, upgrade/recovery instructions and truthful capability results.

Track known gaps openly. A stub, schema, configuration file or passing mock test is not a shipped
integration. Legal quality, Word interoperability, local-model behavior and independent self-hosting
require their own acceptance evidence.
