# Candidate comparison and observations: delivery evidence

Date: 29 October 2026. Branch: `feat/candidate-comparison-review`, based on draft PR #33 at
`c032b40d8e8967a96f283d08fc17d87bc3961ac9`. This is a topic-branch checkpoint, not a merged platform
release. The independent self-host stack is not included.

Implementation commit: `8b9a0e9438fe9d195f08acfb07cbf4a83628a10d`. Delivery evidence and the plan
checkpoint use a separate documentation commit.

## Delivered boundary

Completed private candidates now expose independently extracted normalized text beside the original
passage and proposed replacement. Mechanical comparison covers the complete extracted text, using
the exact frozen original extraction and half-open UTF-8 replacement range. Extraction warnings and
exact provenance remain visible. The browser independently checks payload digests, identities and
correspondence before disclosure or submission.

Reviewers can append **Matches proposal** or **Needs attention** observations with saved actor, time
and notes. Positive observations require a whole-text match; attention observations require a note.
Each record binds final candidate bytes, proposal and source versions, extraction provenance and
comparison digest. The first successful observation atomically freezes one comparison per candidate;
subsequent reads and records preserve that projection across parser changes or temporary parser
unavailability. An authorized GET does not create a stored comparison.

Current full-review source authorization precedes disclosure, exact replay and atomic snapshot,
observation and outbox commits. Concurrent first saves cannot mix one comparison with another's
history. Historical proposal versions remain explicitly bound. Unknown writes retain their exact
in-memory arguments and block conflicting proposal/candidate actions until reconciled; late
acknowledgements cannot restore another identity's or version's content. See
[ADR 0043](decisions/0043-candidate-comparison-observations.md), the
[workspace guide](workspace.md#comparing-and-reviewing-a-prepared-candidate) and
[operator guidance](candidate-worker.md).

Migration 0011 is an explicit operator action, with immutable comparison/observation records and
restricted application-role grants. Seven additive closed schemas preserve existing candidate and
proposal contracts. No dependency or runtime enforcement policy was changed.

These are normalized-text observations on private unapproved candidates. They do not establish Word
rendering, preservation of every document story, legal quality, artifact approval or download. The
preparation profile remains bounded to ordinary main-body edits and 512 KiB final documents.

## Verification

Verification uses Node 24.22.1, pnpm 10.20.0 and Python 3.13.5 on Debian 13.7. PostgreSQL and
browser tests use owned disposable controllers, synthetic documents and separate test roles. Ambient
servers and development/production databases are not substituted. Test-only producer modes and
control routes remain outside production composition.

| Check                     | Result                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`              | Formatting, lint, types, build and 95 schemas pass; 201 server/contracts, 86 script, 30 web and 22 Python tests pass |
| Boundaries (within check) | 292 modules and 1,245 dependencies; no violations                                                                    |
| `pnpm test:integration`   | 180 reported results pass on disposable PostgreSQL; no skips or retries                                              |
| `pnpm test:browser`       | 166 scenarios pass: 107 manual review, 15 assessments and 44 candidate cases; zero retries                           |

The focused candidate browser cohort and the subsequent complete aggregate run both pass. Built CSP,
Vite and forwarded localhost use the actual durable worker, restricted repository and HTTP surface
with an explicitly synthetic DOCX producer; this proves application behavior, not engine
preservation. The normal integration suite does not opt into the separate compiled-runtime gate; its
file-level result is not counted as evidence that the engine ran.

The separate opt-in `LEGAL_CANDIDATE_REAL_PROOF=1` PostgreSQL gate also passes: the actual compiled
confined worker commits its independently validated final DOCX, the comparison independently
extracts those bytes and an exact attributed observation is saved and read back. It reports one
test, with no skips. An initial staging attempt exhausted this host's nearly full `/tmp` tmpfs while
copying two pinned Node runtimes. The gate now honors the standard `TMPDIR` for its owned runtime
directory; rerunning with workspace-disk staging passes the same confined-adapter and repository
gate. The disposable PostgreSQL controller retains its separate owned cluster and cleanup.

Current files match all 36 read-only and 52 candidate enforcement inventory hashes. Their aggregates
remain `1496a7fd7aca035f5aefa3375fceacd22921ebd5acd269629793af09100c3759` and
`db63f22fc46ec6c4615b0cf5c15bcdbf36f3b44ce3fb442adccf852e0d76fd54`, respectively. This is a source
identity check, not a substitute for execution. Parent #33's four exact-head CI checks are green;
the follow-up's CI remains its own acceptance authority.

## Independent review and corrections

Parallel agents implemented the pure contract/parser boundary, authorized persistence/HTTP and
browser lifecycle/acceptance matrix. Root integrated presentation, proposal action locks, fixtures
and documentation. Independent reviews of actual staged non-authored backend and engine diffs found
no remaining actionable issues after corrections.

Review identified a first-freeze read race: the final authorized read now locks the run and returns
one coherent frozen comparison and observation history. Regression tests exercise that interleaving,
changed-parser reuse, exact replay, source revocation during extraction, immutable SQL grants and
atomic rollback. Browser execution caught an uncertain notice surviving a known acknowledgement
while hidden; reconciliation now retires that notice with the acknowledged command. Existing
metadata-inspection tests use the raw-byte hash specific to that view, since authorized comparison
now legitimately exposes the final-byte hash. Revocation assertions continue to protect final-byte
hashes and extracted source text.

Sixteen actual-viewport captures cover comparison, observation, saved history and expanded exact
bindings at 1440, 768 and 390 pixels, plus phone retry context. Independent fresh visual review
returned **ship**, including the expanded provenance recaptures. Long identifiers wrap within the
column; document width equals viewport width and measured panels have no horizontal overflow. Phone
Save and Retry actions reach 44px. The retry capture has clipped leading characters in the incumbent
matter header/navigation; its new comparison panel and recovery action remain correctly aligned.
That capture limitation does not establish a shell-wide visual acceptance result.

The existing design identity and DESIGN.md remain unchanged. Source lint in app mode has no banned
patterns; its SHA-format padding warning describes data formatting. The mechanical detector's sole
16px advisory matches the existing documented phone source-text rule. No unrelated visual-system or
shell repair was introduced. Browser scenarios, rather than still images, establish lifecycle and
persistence behavior.

## Remaining boundaries

The first saved observation freezes a single comparison per candidate. Explicit re-extraction and
selection among multiple comparison versions require a separate contract. Extraction remains the
existing bounded Python adapter; this milestone does not merge the independent parser-isolation or
self-host assembly stack. A changed or restored parser source requires process restart before new
extractions; already frozen comparisons remain available after fresh authority and byte checks.

Unknown command intent is retained in memory, not across reload. Saved history is authoritative
after a reload, and a lost acknowledgement may represent a committed record. Read revalidation is
not continuous revocation notification. Human observations remain append-only, bounded to 100 per
candidate, and never approve an artifact. Broader owned corpus/Word acceptance and a separately
specified artifact approval/export boundary remain next gates.
