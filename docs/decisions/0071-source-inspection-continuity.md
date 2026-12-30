# ADR 0071: Current-authority continuation of exact Search inspections

Status: approved bounded contract; topic implementation and verification in progress.

A same-owner session recheck on original c63 and PR72 removes an exact Search-opened reader. The
query/current search returns and a later keyboard focus choice is respected; selected passage and
reading position disappear. Owned Chromium proof used real wheel scroll1539→2139; deliberate reopen
returned to1539. This is an existing connected-workflow gap, not a demonstrated autofocus bug.

Keep only transient owner-bound inspection intent through concealment: exact source/extraction
identities and digests, original search span/quote digest, current draft span bounds, generation
numbers, view controls, logical reading anchor/viewport metadata and focus epoch. Do not retain a
source/hit quotation, filename, DOM node, Range or private cache in that intent. Evict disclosure
before current reads; ADR0069 still clears native Selection and CSS registry ranges. Existing
uncertain evidence-write recovery remains a separate owner and must not retry writes automatically.

Resume only after a fresh authorized exact source GET validates immutable identities, the complete
canonical digest and the original literal span/digest. Current draft span bytes derive from that
same verified canonical source; no normalization or fuzzy quotation lookup occurs. Saved-evidence
selection is only an ID until its ordinary authorized evidence read returns. Never depend on the old
hit remaining on the current result page.

Current owner/matter/query/page/navigation generations fence all responses. Close, mode change,
query/pagination, principal/matter or browser/App navigation cancels inspection. A root navigation
epoch survives Activity concealment, including Back/Forward. Transient source-read failure keeps the
reader concealed and latches an explicit fresh-read retry, including across another focus/session
recheck; no automatic retry or write is sent. Denial, unavailable/invalid source or owner change
clears the intent.

The reader records exact scroll pixels plus a logical UTF16 reading anchor and vertical delta using
read-only native Range geometry. The layout fingerprint includes text width, font/line height and
content origin relative to the scroll viewport plus scroll offset; ordinary wheel movement does not
change that origin. Restore exact pixels when this layout matches; align that same logical anchor
after wrapping/viewport change. This does not change canonical text, install a native Selection,
claim original-page geometry or preserve native undo.

A deliberate open/retry grants focus once for that validated read. Same-owner continuation restores
prior source focus only when the shared input epoch shows no intervening pointer/key/focus choice.
Consume focus ownership before focusing; Activity reconnects and ordinary rerenders cannot renew it.
Use the byte-identical reviewed InputIntent provider/main wrapper from editor commit
0c4d954ed2ef59c5bdaae3cf459bb07cce3a95d0; no second global tracker or conversation changes.

Acceptance requires actual search→inspect→wheel→held session/source read→return, exact passage and
reading position, no-input focus return and later pointer/key/focus ownership, wrap/Unicode anchor
continuity, explicit retry, denial/changed source/identity, stale reads/query/page/close, and actual
Back/Forward while outer Activity is hidden. Verify built/Vite/forwarded Chromium, independent
actual-diff review and pnpm check; engine/physical touch/AT acceptance remains separate.

## Topic verification checkpoint

The owned built Chromium run passes20/20 source-continuity cases, including real no-input and later
pointer/key/focus decisions, repeated checks, initial slow open, exact native Unicode draft bytes,
saved-evidence arrival without another write, source denial, changed principal, actual matter
navigation, query/close/page cancellation, real Back/Forward during the held session, and exact
reading-anchor return after widths820/390. A changed schema-valid canonical body is refused. The
source GET waits behind App's actual session/matter re-entry barrier. The inactive ordinary-file
reader clears its body in Search mode instead of keeping or fetching a second canonical copy.
Source-model tests pass7/7, including metadata-only target reconstruction, whole-source/digest
rejection and exact changed-draft UTF8 bounds. Broader surfaces/repository checks and independent
actual-diff review remain pending at this checkpoint.

Root's c63/published-head red proof is preserved outside Git in source-reader-refresh-focus/
published-red; both original heads lost the reader and wheel reading position while focus integrity
passed. Topic changes are tested as a separate source identity, not relabelled original red.

An additional owned same-width breakpoint control caught12px of reading-point drift after 1440→1280
changed paper padding with the inspector closed. Its real red source/geometry evidence is retained
separately from c63/published-head red. Including the content origin in the layout fingerprint
selects logical-anchor restoration for that case; the widened regression remains a required final
check.
