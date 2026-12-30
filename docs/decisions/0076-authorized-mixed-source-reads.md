# ADR 0076: Authorized mixed-original reads

Date: 5 November 2026. Status: **internal implementation; no routes or PDF admission**. Depends on
ADRs 0070, 0073 and 0074. No migration or new dependency is introduced.

## Original inventory and identity

The v2 reader starts with all currently authorized committed originals and creator-only retained
inputs. It applies firm, principal, matter membership and document grants before ordering or
pagination. Other creators' unfinished or failed input never becomes matter-shared data. A completed
input is represented by its genuine committed original, not an invented extraction or a second
retained row. Following an older retained reference after completion requires current document
access and the exact original ID/hash/length/MIME/name binding. Original-byte reads never fall back
to retained input after that grant is revoked.

Lists return at most 20 summaries with an ID-only 21st sentinel and an explicit next cursor. The
stable total key is database creation time, reserved/committed original UUID and authority rank.
Creators retain their own intake creation order across completion; other document readers see only
publication time, not another creator's private intake timestamp. Cursor version/profile,
principal/matter binding, canonical encoding, exact UTC microseconds and total-order fields are
validated on every request. Every page reauthorizes; a cursor grants no access and is not a frozen
whole-corpus manifest. Source changes can require refreshing the page. A null cursor is pagination
state, never extraction/index readiness or whole-collection model eligibility.

## Current authority and coherent disclosure

The reader holds current matter and selected document policy locks inside one transaction, including
the sentinel's authorization. It takes job run SHARE locks with NOWAIT only after selecting
authorized IDs, and the lock query itself binds the current creator. The expected lock-not-available
outcome becomes a generic refresh conflict; it must not wait while holding policy locks against the
worker's run-before-policy order. Other database errors remain failures. The selected keyset is
rechecked before and after sequential validation; there is no partial successful page when authority
or identity changes during a wait.

Committed detail independently validates extraction identity/text hashes and exact PDF page/config
bindings through the existing caller-transaction PDF owner. Missing extraction, missing map,
unsupported profile, invalid representation and profile limits remain visible unavailable states.
No-text maps retain physical empty pages and exact UTF-8 text; they do not assert a scan or legal
emptiness. Original bytes remain available under their own current authority when representation
validation fails. No blob is fetched merely to discover an unauthorized source.

## Compatibility and bounded work

Older committed owners accepted any nonempty filename and unbounded string warning disclosures. The
proposed, unshipped v2 committed read shapes therefore preserve those values exactly as text,
including spelling, Unicode, control characters, order and duplicates. New uploads and retained-job
names keep their strict 255-code-point/control/path restrictions. Existing v1 schema bytes do not
change. Names are never filesystem paths, URLs, HTML or diagnostic payloads. A future download
adapter must encode a safe header separately without rewriting immutable source metadata.

UUID selectors use ordinary UUID case equivalence for SQL, while serialized immutable v1 document
and extraction metadata retain their original spelling. Source text, filename and hash identity are
never normalized or fuzzy-retargeted.

Sequential full validation keeps original/text/map payloads out of the returned summary array. This
profile refuses metadata over 256 KiB and canonical text over 2 MiB explicitly instead of hiding a
row or fabricating a complete-looking collection. Bounds measure serialized/decompressed metadata,
not compressed TOAST storage. Extraction text has its separate allowance; remaining extraction
metadata is bounded independently. Only status and attempt are projected from mutable run JSON.
Original reads retain the existing 5 MiB bound, checked before fetching blobs, and preserve genuine
historical empty committed originals as an empty base64 string. Empty originals remain explicitly
unavailable for representation in this profile; new uploads and retained input still require bytes.
The ID limit does not establish a total SQL scan/sort work bound or a product latency guarantee.
Resource observations must record actual process peak RSS and elapsed time, distinguish fixture
setup from reads, and remain observations rather than unsupported product latency acceptance.

## Remaining gates

Synthetic metadata tests measure authorization, storage identity and projection mechanics; they do
not prove parser truth or rendering. Actual parser/package tests remain separate. The current class
is inactive: no HTTP route, capability, frontend list/source renderer or model dispatch is enabled.
Before admission, complete the legacy collection/direct-source guard matrix, v2 consumers, mixed
index/context/notes, researched interaction/selection recovery and browser acceptance. Full source
authorization, legal/model usefulness, Word fidelity and independent firm operation remain distinct
requirements of the complete frontier legal OS goal.
