# Saved literal-candidate preservation proof

Excluded offline experiment. No product engine dependency, Apply, artifact persistence or export.
Read [ADR 0033](../../../docs/decisions/0033-saved-literal-candidate-proof.md) for the accepted
boundary. The existing published-runtime no-go and modified-source live mapping evidence remain
unchanged.

After the explicit [pinned build](../live-session-proof/README-build-notes.md), run:

```sh
pnpm document:saved-proof
pnpm document:saved-proof -- --record
```

The runner verifies all compiled payloads before import and regenerates the four owned controls
against their retained hashes. It runs the independent Python and actual compiled-engine tests, four
complete-package save-only cases, four literal replacements (including the second repeated body
paragraph and table cell), then cross-run literal punctuation, deletion and supplementary Unicode
cases. Evidence offsets are UTF-8 bytes; the engine receives verified UTF-16 offsets. Headers are
never edited by this profile, but the repeated header must survive main-story edits.

The raw engine changes declaration encoding labels from `UTF-8` to `utf-8`. The strict validator
continues to refuse that metadata change. `declaration.py` is an explicit, narrowly checked
candidate-byte transform, not a validator waiver: restore only the five original label bytes in an
otherwise identical, parser-verified declaration. Retain raw/final hashes and exact changed-part
receipts. All unrelated raw candidate changes remain and must pass the independent final checker.

`validation.py` compares every package part. Its literal profile independently constructs the
expected paragraph from original leaves and first-matched-run formatting, requiring exact run/leaf
topology and attributes. It conservatively refuses semantically valid edits that split runs or
synthesize whitespace attributes. Text-only engine assertions and the declaration adapter cannot
certify preservation.

The unchanged V1 result is **blocked: 8/11 exact-attribute cases pass**. All four no-op saves, three
plain literal targets and the supplementary-scalar replacement pass. Formatted numeric replacement,
cross-run replacement and deletion remain failed V1 positive cases. Their sole unexpected target
attribute is `xml:space="preserve"` on the touched bold leaf; no run split or formatting loss is
observed.

The separately versioned **V2 profile passes 11/11**: four whole-package no-ops and seven literal
edits. It constructs an exact expected tree with `xml:space="preserve"` required on precisely
touched leaves. Every other attribute, untouched leaf, formatting property and topology remains
exact. Affected original leaves with default or unpreserved edge whitespace refuse rather than
change ambiguous semantics. Missing expected attributes and additions on untouched leaves are
adversarial rejection cases. CI asserts both the unchanged V1 no-go and V2's full denominator before
writing a passed report. This is a bounded offline candidate proof, not product editing capability.

`project.py` independently resolves each final package under a fresh deterministic **offline**
identity; the engine opens a new session and cross-checks every supported exact path/text/hash.
Original identities stay bound to original bytes. Session handles are never retained. These helpers
consume independently verified synthetic controls; they are not an untrusted-upload API.

Generated originals, raw/final DOCX, full requests, new projections and reports live under ignored
`.artifacts/docx-saved-candidate-proof/`. CI retains only that owned synthetic proof bundle for
seven days. The small result snapshot is opt-in with `--record`; it is build-specific evidence, not
cross-machine reproducibility. All surrounding proof code is original Apache-2.0; the unchanged
compiled engine retains its separate MIT notice and pending distribution audit.

No tracked revision receipts, Word Windows/Mac/web acceptance, browser integration, legal-quality
acceptance, durable candidate commit, production parser isolation or general editor adoption is
established by this proof. Render results are supplementary and do not replace those gates.
