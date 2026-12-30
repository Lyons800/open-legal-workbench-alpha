# Canonical source selection: owned native behavior, 5 November 2026

## Question and production identity

Can a person select canonical extracted source text, release the pointer, then Copy or extend that
same selection after the evidence inspector opens? Existing tests construct a DOM Range directly and
verify the quote; they do not answer this native-browser question.

The characterization worktree starts at merged main `c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f`.
Production source was unchanged for every baseline and alternative control observation. Original
source SHA-256:

| File                        | SHA-256                                                            |
| --------------------------- | ------------------------------------------------------------------ |
| `apps/web/src/App.tsx`      | `d02b18df830b39b5f9fe10b2dd2d5c3e6d291a09d53e048ee966edd831f56557` |
| `apps/web/src/selection.ts` | `702b61d5b52fa988acf7a420a57864882c8e366e2d4c65cbedd08dc5507e7955` |

`App.tsx` capture handler sets the selected passage, then its source children change from a plain
text node to prefix/`mark`/suffix (baseline lines1551–1566,1703–1712,1843–1861). `selection.ts`
already converts the exact browser UTF-16 positions into UTF-8 passage offsets and rejects
mismatching text (lines56–73). The observed defect is the later display mutation.

The fixture is original synthetic text authored for this repository, including composed é,
decomposed e+combining acute, and a skin-tone/ZWJ emoji sequence. No client data, provider, private
preview or external clipboard is involved. The fresh headless browser context owns its clipboard.
Fixture bytes: 99; SHA-256 `146c4cd69190766a06f53df499ea36fd1c0bb3696c35725b39c14c80e8b58aab`.

## Measurements

Trusted Playwright mouse/keyboard inputs create selections. DOM Range is used only to find rendered
caret coordinates and observe logical positions, never to install a user selection. Real drag
positions are checked before the triggering release, so gesture setup failure cannot masquerade as
an application regression.

| Case                                    | Before release                                | After application highlight                                      |
| --------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------- |
| Forward native drag                     | Quote exact; anchor37,focus60; reader focused | Empty collapsed range0→0; reader still focused                   |
| Backward native drag                    | Quote exact; anchor60,focus37; reader focused | Empty collapsed range0→0; reader still focused                   |
| Copy after either                       | Clipboard seeded to owned sentinel            | Sentinel unchanged                                               |
| Shift+click extension after collapse    | Native focus already lost                     | Wrong origin range, then collapses again                         |
| Shift release while a real drag is held | Exact native range37→60                       | Same collapse0→0 before pointer release                          |
| Handler-free control                    | Same native selection                         | Preserved; Copy exact; Shift+Arrow extends37→61                  |
| Stable-text custom highlight control    | Same original text node and range             | Preserved forward/backward; exact Copy and Shift+Arrow extension |

The current native primary alternative was exercised with same-origin external test CSS under
unchanged CSP. Each named control is synthetic DOM appended only inside the isolated test browser;
production transport and source were not modified. Registry ranges are explicitly deleted after the
probe. The first backward probe attempted a new drag inside the prior live selection and hit native
text drag-and-drop behavior; the final probe first clicks outside the prior range, using real input.
Only the final calibrated comparison is counted.

Baseline command after locked install and build:

```sh
pnpm typecheck:browser
PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm test:browser:manual -- --grep='native source selection|optional evidence inspector'
```

Result: 12 tests, 6 passed / 6 expected failed across built/Vite/forwarded. This is an intentional
red proof against actual c63 product source. The earlier exploratory Shift+End keyboard-creation
test failed its setup assertion and is excluded from these regression counts.

Alternative comparison:

```sh
PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm test:browser:manual -- --grep='custom highlight comparison'
```

Result: 3 passed / 0 failed across the same surfaces. Ignored synthetic evidence:
`.artifacts/source-selection-characterization/baseline-all-surfaces.log`,
`custom-highlight-comparison-all.log`, and per-surface JSON/PNG files named
`mouse-forward`,`mouse-backward`,`drag-keyup`,`handler-free-control`,
`custom-highlight-forward`,`custom-highlight-backward`. JSON records commit, production hashes,
fixture provenance, logical positions and clipboard observations. Logs and diagnostics stay out of
Git. Build succeeded before the baseline; no production model was called.

## Platform evidence and tradeoff

The [W3C CSS Highlight draft](https://www.w3.org/TR/css-highlight-api-1/) specifies range-based
painting without changing the source DOM. It provides generic highlight semantics and recommends
exposure through platform accessibility APIs; this is not proof of actual assistive-technology
behavior. The
[MDN capability overview](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API)
labels the API available across current browsers since June 2025 while warning about older versions.
The [Highlight interface](https://developer.mozilla.org/en-US/docs/Web/API/Highlight) documents
range ownership and the generic type. Feature detection plus a forced-unsupported browser test is
needed; no user-agent sniffing or required hosted service follows.

The [Selection API draft](https://www.w3.org/TR/selection-api/) distinguishes anchor, focus,
direction and a document's native selection. Saving a sorted source span alone does not preserve a
backward selection. The [DOM standard](https://dom.spec.whatwg.org/#concept-node-remove) explains
live range adjustment during node removal; the runtime observation is consistent with that
mechanism, rather than evidence that extraction bytes changed.

[Chrome accessibility help](https://support.google.com/accessibility/answer/10129654?hl=en) treats
caret browsing as an explicit browser setting. This investigation establishes native keyboard
extension from an existing mouse range, not pure keyboard creation on ordinary noneditable text. The
exact quotation form remains a meaningful keyboard alternative.

Prefer stable text on capable browsers. Keep the existing visible inspector quotation and an
explicitly tested `mark` fallback; do not equate either visual marking mechanism with proven
screenreader acceptance. Registry cleanup and exact-range scroll/jump behavior are first-class
acceptance cases. [ADR0069](../decisions/0069-native-source-selection-continuity.md) defines the
bounded implementation contract. Mobile handles, real OS caret browsing, assistive technology and
original/PDF text layers remain unmeasured.

## Implementation investigation boundaries

The native implementation keeps the original Text node and native Range object on capture; the owned
primary-path regression inspects both identities and observes zero Selection replay calls. The
explicit fallback inspects actual mark text and verifies native copy/extension, rather than silently
removing marking.

Early expanded tests exposed a real additional browser lifecycle issue: Activity retained the
document Selection while hiding the source DOM, even though the new registry entry was cleared. The
owner cleanup must therefore remove each intersecting native Range, including a user range with one
endpoint outside the source. Another editor's unrelated selection must remain intact. An independent
review also caught a mobile Evidence tab state suppressing paint after resizing to desktop; actual
media visibility, not the retained tab state alone, owns cleanup/registration. These are
initial-topic implementation findings, distinct from original c63 red proof.

The vertical range adapter is limited to this wrapped canonical source reader. Long saved evidence
uses its exact passage bounds; search navigation uses the server's actual search-passage bounds,
which can exceed the viewport. Its visible intersection is measured against the existing mark path,
not advertised as a general geometry or exact matching-term scroll engine.

All current automated observations are Chromium, including the three application surfaces. Feature
detection forced absent within Chromium verifies the fallback branch only; it is not evidence of
actual old-browser, Firefox, Safari or WebKit acceptance. Physical touch handles and
assistive-technology behavior remain unmeasured.
