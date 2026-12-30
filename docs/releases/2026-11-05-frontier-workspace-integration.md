# Local frontier workspace integration review

Status: **local combined verification passed; release remains NO-GO** pending root review, private
candidate publication and combined exact-head CI. The frozen tested source passed 680 repository
tests, the build and 647 browser cases across 22 owned controllers, with no failures, skips or
flakes and every fresh cluster removed.

This is an engineering review checkpoint only; it does not authorize source PR/default-branch merges
or deployment. Database schema remains 23; PDF product intake and parser/renderer adoption remain
disabled. The scope combines reviewed UX improvements, a pure PDF evidence foundation and separate
PDF experiments, not the complete PDF workflow or frontier legal OS.

PR76's original 720-second Vite deadline failure remains historical evidence: 162 passed and 13
unrun, including the interrupted test. The reviewed two-shard harness preserves all 175 cases
without changing workers, retries or timeouts. Both shards and all 12 current PR76 checks passed;
those topic-head results remain separate from the combined source proof below.

## Exact inputs and dependency graph

Baseline: merged #68 at `c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f`, tree
`c77de832ee7fe14911701c070e695beb7f88e967`.

| Reviewed PR | Exact head                                 | Exact tree                                 | Included prerequisites          |
| ----------- | ------------------------------------------ | ------------------------------------------ | ------------------------------- |
| #69         | `4a2cb863c60b98cf9204efb831c237024f031e4c` | `8f6bece61ac6c08de446417c7bd0409ec0038c99` | Full-product goal/research      |
| #70         | `0c4d954ed2ef59c5bdaae3cf459bb07cce3a95d0` | `75c2550c8815fe041d1044895085abe66e1d1374` | Editor continuity               |
| #74         | `b29d142594b5747ad42acc8c403d3c76ddee920e` | `f0ff41ee7097b55603efcde1913017a89a5f6632` | #71 PDF workflow contracts      |
| #75         | `882e9b13e829d36d8e0e62a6cddd5af9aa6a0abf` | `18f9ab02de43793c4657283b90393884419ff6c7` | #73 page-map foundation and #71 |
| #76         | `b1fd52cd2fb9b0293e7798e0d009dc84fc79e96b` | `e8525378259a6671fce9652358a9a3341018956c` | #72 native source selection     |

```mermaid
flowchart TD
  M["#68 merged c63, schema 23"] --> R["#69 full goal"]
  M --> E["#70 editor continuity"]
  M --> P["#71 PDF contracts c913846"]
  P --> A["#74 parser proof b29d142"]
  P --> F["#73 page-map foundation a90966d"]
  F --> V["#75 renderer proof + CI 882e9b1"]
  M --> S["#72 native source selection 4a3acde"]
  S --> C["#76 Search continuity + Vite shards b1fd52c"]
  R --> I["Local integration candidate"]
  E --> I
  A --> I
  V --> I
  C --> I
```

Local branch: `codex/frontier-workspace-integration`. Five no-fast-forward merge commits preserve
all original topic commits/parents: `0f581d6` (#69), `947d76f` (#70), `0f973ab` (#74), `cd56a20`
(#75), `b58525c` (#76). The inherited-source checkpoint before adding this guide is commit
`b58525c79502a0be5c263b795ddf539f30e37256`, tree `69affe05e0c9c32b8bde99b7f6430f529c94a0ba`. Later
guide/evidence commits do not replace the exact input identities above.

The reviewed follow-ups preserve the original heads as ancestors: local merge `89cc3cc` brings
PR76's explicit harness commit `7c886a9` and merge head `b1fd52c`; local merge `70e9779` brings
PR75's CI/orchestration head `882e9b1` through `fe42669`, preserving the original `f01b087`. The
updated inherited-source checkpoint before this guide revision is
`70e97797e98e99d0c6ed516097fa4790428829bb`, tree `2d2762df394cd25172c13cca690e0a83e897aaf2`. No
squash, rebase, force-push or default-branch merge occurs.

## Resolution and byte-identity review

No runtime, shared input-owner or fixture conflict required a resolution. Only two indexes differ
from inherited reviewed file bytes:

- `docs/decisions/README.md` retains all distinct ADR0068/0069/0070/0071 entries in numeric order.
- `docs/plans/README.md` retains the frontier plan, adds the distinct proposed PDF milestone, and
  keeps #69's current merged schema 23/#68 chronology. The duplicated incoming pre-merge schema
  15/unmerged chronology is superseded, not an additional active release status.

The shared `InputIntent.tsx` and `main.tsx` remain byte-identical between #70, #76 and this
candidate. They provide one application-lifetime input owner, not two trackers. Shared acceptance
fixtures and the original parser/renderer fixture capsules remain unchanged. Complete source-origin
and file SHA256 comparisons, merge-stage patches, input/tree records and resolution text are
retained in the owned ignored `.artifacts/frontier-integration/` directory.

Full diff whitespace checks report preserved upstream Bitstream/ReportLab notices: parser
`fixtures/DejaVu-Bitstream-Vera.txt:8`, `fixtures/ReportLab-BSD.txt:10,13,16`, and the corresponding
renderer `fixture-notices/` files. These original rights bytes are deliberately unchanged; the
narrow check excluding only those four notice paths must pass. No blanket whitespace exclusion or
formatting change to a frozen fixture is implied.

## Review lanes and scope

The UX lane composes conversation composer/note caret continuity with stable canonical-source
highlights, exact Search inspection, reading anchors and shared focus intent. Current authority
still conceals protected text immediately. Continuation requires fresh exact authorized reads;
denial, owner/navigation changes and stale replies cannot restore it. Native source Selection still
clears on authorization concealment. Native undo, cross-engine/device and assistive-technology
acceptance remain separate.

The PDF lane adds a closed page-map contract and pure validation/evidence functions, not migration,
intake routes, MIME acceptance, storage records, a production parser or an original-page reader.
Parser confinement and cross-origin renderer harnesses remain experiments excluded from product
assembly. Model adoption/configuration remains disabled; no provider or client-data proof is added.
The complete [PDF workflow](../plans/pdf-workflow.md) and
[ADR0070](../decisions/0070-pdf-workflow-contracts.md) retain their end-to-end gates.

## Observed combined verification

The exact tested source is commit `7479e41f699ff301a5721d5e57fd55c1ed77b1f0`, tree
`410a42281564b47dcb8efeccd91bf661488288b4`:

- `pnpm check` passed 680 tests: 354 server/contracts, 178 scripts, 120 web and 28 Python.
- `pnpm build` completed successfully.
- The complete declared browser matrix passed 647 cases across 22 fresh owned controllers: 433
  manual cases (built 175, Vite 102+73, forwarded 83), 170
  assessment/assistant/retrieval/conversation/note cases, and 44 candidate cases. All completed with
  exit 0, zero failures/skips/flakes and 22 distinct PostgreSQL cluster roots removed.
- Both reviewed UX lanes ran together in the built/Vite/forwarded application, including held
  authority checks, later focus choices, exact Unicode selection, logical reading anchors and
  title/body caret/direction/scroll continuity. This is Chromium/canonical-reader evidence, not
  other-engine, physical-device, assistive-technology, original-page selection or native undo
  acceptance.

Every stage verified the same clean head/tree and 116 file hashes. Before/after source manifests are
byte-identical, SHA256 `2709cf356d37b0fcb1c7f41e419653066bfcf8a0108f3d64713991e51071031d`. The
22-controller browser proof SHA256 is
`632267f2a75f24fb25fb0f3d5a97530aa52cc44a56728240705e66977012bbe0`. Owned evidence is frozen in
`.artifacts/frontier-integration/final-tested-7479e41/`; its 56-file checksum register SHA256 is
`88b49856c1b4b6a79aea9ca515582b9fc97d21df20a8404d35c17a02cab7e966`.

Root and independent actual-diff review accepted the inherited origins, two index resolutions,
shared input/fixture bytes and final-head guide. The earlier `9a0a7fa`/679-test result remains
historical evidence; it does not replace this final 680-test proof. This later documentation-only
status update preserves the tested runtime source; its eventual commit must differ from `7479e41`
only in this guide. Runtime checks are not repeated for a status-only update.

## Separate engine proofs and remaining gates

| Proof        | Exact topic head                           | Observed scope                                                                              |
| ------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Parser #74   | `b29d142594b5747ad42acc8c403d3c76ddee920e` | 14 current-head checks passed, including native/image/container candidate proof 41979549151 |
| Renderer #75 | `882e9b13e829d36d8e0e62a6cddd5af9aa6a0abf` | 12 current-head checks passed, including renderer-specific proof 41985545716                |
| UX #76       | `b1fd52cd2fb9b0293e7798e0d009dc84fc79e96b` | 12 current-head checks passed in Checks 41986101210 and Container 41986101185               |

These separately identified engine proofs use owned synthetic fixtures. Their earlier failures,
configuration identities, confinement/rights limitations and recorded scope remain attached to their
own receipts. The combined 680/647 proof does not run or adopt the experimental PDF engines, prove
general parser/render fidelity, or establish complete distribution compliance.

1. Root must review this final guide diff and receipt/source equivalence before authorizing private
   candidate push/draft publication. The candidate is still local and unpublished at this
   checkpoint.
2. The newly published combined head must complete its own remote checks, including
   persistence/HTTP, native recovery and container/Compose verification. Topic-head CI does not
   silently accept that later combined tree.
3. Product PDF intake/runtime adoption and the complete [PDF workflow](../plans/pdf-workflow.md)
   remain gated. Model adoption/configuration, real-provider/legal usefulness, independent firm
   operation, supported installation and broader Word/native-document acceptance remain separate.
4. Default-branch/PR merges and deployment require separate user authorization; root review alone
   does not grant it. The historical direct Compose 15 → 23 jump remains unsupported; this schema 23
   composition adds no upgrade path.

Broader source/PDF text-layer interaction, other engines, physical touch/AT and the complete
frontier product remain open.
