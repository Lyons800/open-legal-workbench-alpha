# Security policy

## Current status

This alpha supports local development with fictional data only. There are no supported release
lines, security certifications, independent audit claims or response-time commitments. Security
fixes target the current development branch. Before any privileged client pilot, the project needs
an operational security review, a configured private reporting channel and tested
deployment/recovery controls.

## Report a vulnerability privately

Use **Security → Report a vulnerability** on GitHub to contact the maintainers privately. If the
form is unavailable, request a private contact route from the repository owner. Keep security
details, logs, attachments and credentials out of public issues and pull requests.

Provide the affected revision, a minimal synthetic reproduction, the violated boundary and the
impact. Include useful environment details without secret values. Do not test against another
person's data or deployment without authorization. If you discover exposed credentials, report their
location privately rather than copying the credential into the report.

## Security expectations for changes

- Authorization must cover source bytes, extracted text, citations, jobs and artifacts, including
  worker and extension paths. A valid connection or a model's instruction is not an authorization
  grant.
- Secrets must remain outside Git, public fixtures, logs and browser bundles. Ignoring a file does
  not remove a secret already committed to history.
- Parse untrusted documents in a bounded execution environment. Executable extensions must not
  inherit the application's ambient filesystem access or provider credentials.
- Separate document originals and immutable versions from derived extraction/search state. Make
  stale edits and recovery failures explicit.
- External effects need an authorization decision and safe retry behavior. Cloud CLI authentication
  or CI success does not authorize deployment, provider sends or production data access.

CI checks are evidence about the tested revision, not a guarantee of security or legal correctness.
