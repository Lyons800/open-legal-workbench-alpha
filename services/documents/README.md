# Bounded document text extraction

This owned, standard-library Python adapter extracts **text/plain** and **DOCX** into versioned
plain text. It is not Docling, a browser editor, OCR, a Word renderer or a fidelity guarantee. The
supported runtime is Linux with `/usr/bin/python3` (Python 3.11 or newer). No third-party Python
dependencies, model weights, provider credentials or external services are required.

The Node adapter starts Python with isolated mode, bytecode writing disabled, a fixed working
directory and an allowlisted environment. Original bytes travel over stdin. Success returns only
`normalizedText`, warning codes, `extractorId` and `extractorVersion`; failures expose safe codes
rather than document content or tracebacks.

## Limits and supported behavior

- Originals: 8 MiB; normalized UTF-8 text: 2 MiB; parent wall time: 5 seconds.
- Linux child limits: 3 CPU seconds, 256 MiB address space, zero core-dump and file-size limits.
- DOCX: at most 256 ZIP entries, 16 MiB declared uncompressed bytes, compression ratio at most 100,
  and 4 MiB per XML part. XML depth is limited to 128 and nodes to 100,000 per part.
- Reject encrypted entries, duplicate/case-colliding names, unsafe paths, special archive entries,
  unsupported compression, macros, DTDs/entities and malformed/non-UTF-8 XML. No archive files are
  extracted and no external relationships are fetched.
- Plain text uses strict UTF-8 and rejects binary C0 controls except tabs and line breaks. CRLF/CR
  become LF. Unicode composition and U+FEFF content are preserved.
- DOCX uses paragraph breaks, tabs and explicit line breaks. Tables become tab-separated cells and
  newline-separated rows; this loses layout. Insertions/move-to text are included and
  deletions/move-from text omitted. Detected review/layout features generate explicit warnings.
- Comments, headers, footers, footnotes, endnotes, numbering and image rendering are not supported.
  Fields use stored display text rather than recalculation. Alternate content uses its fallback
  only. No page coordinates or layout metadata are inferred.

The subprocess and resource limits bound ordinary parser behavior. They **do not** supply an OS
filesystem or network security sandbox against a compromised interpreter/native library. A
production deployment needs the separate container/user/network restrictions required by the threat
model.

## Verify

`inspect_binding.py` is a separate read-only protocol for proposal target inspection. It reproduces
the unchanged extraction, associates byte intervals with actual paragraph traversal, and
fingerprints only the narrow `stdlib-main-single-run-v1` target profile. It does not search for the
first matching quotation or mutate the package. Its Node owner caps output and waits for process
close on failure. It shares these parser safety checks and resource limits, not an OS isolation
claim. See [ADR 0037](../../docs/decisions/0037-proposal-docx-target-inspection.md) for exact scope
and authority.

```sh
python3 -m unittest discover -s services/documents -p 'test_*.py'
pnpm build
node --test apps/server/dist/infrastructure/documents/*.test.js
```

Fixtures are generated from owned synthetic XML/text at test time. Original files and normalized
text must be hashed and stored by the application as distinct immutable versions; this adapter does
not assign matter IDs, authorize access or persist evidence.

The implementation follows the Python documentation on
[XML security](https://docs.python.org/3/library/xml.html#xml-security),
[ZIP archives](https://docs.python.org/3/library/zipfile.html) and
[resource limits](https://docs.python.org/3/library/resource.html).
