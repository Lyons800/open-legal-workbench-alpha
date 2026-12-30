# ADR 0068: Same-owner conversation editor continuity

Date: 5 November 2026. Status: accepted for bounded implementation; exact-head verification
required. Builds on [0066](0066-matter-conversations.md) and
[0067](0067-conversation-answer-notes.md).

## Context

Current focus/pageshow/visibility revalidation immediately conceals the conversation and unmounts
its authoring surface. React retains question and note prose, and the workspace restores thread
scroll, but native input selections and textarea/form scroll belong to the discarded DOM nodes. A
remounted note also focuses its heading. Returning to an authorized draft should preserve the user's
editing position without exposing stale content or taking focus from another chosen action.

## Interaction contract

- Before concealment, capture the question, note-title and note-body fields' exact current value,
  UTF-16 selection start/end/direction and internal scroll, plus the note form's scroll position.
  Only an editor actually focused before concealment is eligible for focus restoration.
- Keep one transient in-memory snapshot scoped to the identity epoch, principal, matter,
  conversation and note draft's selected turn/result. No local storage, new persistence or API.
- Restore only after successful current authorization in the same context and only for a field whose
  exact value still matches. Do not clamp or retarget an old range to changed prose. Restore focus
  with preventScroll and then the saved field/form scroll; do not move the page or thread.
- A pointer, key or new focus choice while revalidation is pending cancels automatic focus return.
  Selection/scroll may still be restored without focusing. A remounted note must not focus its
  heading instead. Each draft owns its initial heading focus once; a later Activity effect reconnect
  after snapshot consumption is still not a new draft. Initial deliberate note creation keeps its
  existing heading-focus behavior.
- Repeated conceal/recheck events must not overwrite a pending snapshot with an empty surface.
  Denial, changed owner/thread/draft, discard, save and unmount clear the snapshot. Existing
  source-union authority, synchronous concealment, stale-response fencing and uncertain commands
  retain their meanings.
- Never rewrite the native value or normalize text. Selection APIs use UTF-16 code units, while
  evidence uses exact UTF-8 bytes. Combining sequences and ZWJ emoji retain their original text. Do
  not manipulate selection during an active IME composition or try to recreate its candidate
  session. No Enter shortcut or composition synthesis is added.

## Scope and alternatives

Use refs for transient DOM state and owned event handlers with cleanup. A root input-intent provider
retains only an event epoch and weak composition-element identities above Activity; it must observe
pointer/key/focus choices even while a held session response hides the entire work surface. Private
values and selections remain inside the conversation owner. Restoration also requires the newly
completed authorization generation, so an Activity layout reconnect cannot consume a snapshot while
an earlier layout effect has already started another check. Keep the native controls, existing
design system and strict CSP. No editor dependency, hosted service or schema migration. Keeping
stale private DOM mounted would change the established concealment boundary and is not part of this
slice. A custom editor/history engine would require a separate decision. Restoring caret/selection
does **not** preserve native undo history across remounts; this slice makes no such claim.
Cross-browser, physical mobile keyboard/selection, OS IME and screen-reader acceptance remain
independently required; synthetic composition events do not establish real IME behavior.

## Verification

Run isolated actual-backend built-CSP, Vite and forwarded browser regressions with retries disabled.
Use a held real authorization response to prove that fields disappear before restoration. Cover
collapsed and backward Unicode selections, internal textarea and note-form scroll, mid-string
replacement after refresh, repeated rechecks and no focus theft after an intervening action.
Exercise denial and principal changes, then fresh authorized entry to prove old drafts and ranges
cannot return. Retain existing stale-head, source inspection, exact retry and thread-scroll tests.
Inspect the actual TSX diff independently and run the repository checks before handoff.

## Primary evidence

Checked 5 November 2026:

- [HTML text-control selection](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#textFieldSelection):
  code-unit offsets, direction and native selection APIs.
- [React textarea guidance](https://react.dev/reference/react-dom/components/textarea#my-text-area-caret-jumps-to-the-beginning-on-every-keystroke):
  synchronous native value updates and remount-related caret loss.
- [Selection API](https://www.w3.org/TR/selection-api/): anchor/focus and direction are distinct.
- [Unicode text segmentation](https://www.unicode.org/reports/tr29/): graphemes are user-perceived
  text units, not interchangeable with UTF-16 offsets or evidence byte coordinates.
- [Input Events Level 2](https://www.w3.org/TR/input-events-2/): composition and history intentions;
  a working draft, not proof of consistent browser/IME implementation.
- [WAI keyboard guidance](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/): visible,
  predictable focus and the distinction between focus and selection.
