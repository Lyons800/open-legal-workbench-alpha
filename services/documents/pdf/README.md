# Separate PDF runtime boundary

This directory owns the fixed PDF-only parser worker and profile. It does not extend the legacy
text/DOCX parser protocol, admit PDF uploads, activate a worker, register a migration, or change a
release default.

The explicit offline assembler accepts only the pinned pypdf 7.4.2 wheel. It copies its complete
package/RECORD and embedded notices, the matching CPython 3.12/3.13 executable and standard-library
leaves, the five declared native libraries, and owned worker/bootstrap/profile/filter bytes. Each
file's logical path, role, size, SHA-256 and immutable assembly mode belongs to the canonical
configuration record. Different closures produce different configuration IDs.

Only the current profile may load a reader, stage a new job or publish an extraction. Schema 27
retains the exact 6.21.4 metadata and package inventory so existing maps can still be verified.
Stored text and offsets are immutable. Drain existing native jobs before changing runtimes because
pending jobs are bound to their original configuration.

The 7.4.2 plain reader omits a final line feed on the owned nonempty page examples. The 28 archived
inputs are unchanged. The two text limit fixtures now yield 2 MiB minus one byte and exactly 2 MiB.
Both proof paths also test a one-byte-over control. The synthetic expectations in
`acceptance-golden.json` do not establish confinement. Require fresh Linux results from the parser
adoption and product runtime workflows before shipping a reader.

The stdlib copy policy excludes top-level sitecustomize/usercustomize source and cache files before
reading them, including external distro hooks. A contained file alias is flattened only after its
target is proved inside the matching stdlib. Directory symlinks, other escapes and special files
refuse assembly. Every **pycache** directory and every .pyc/.pyo leaf is omitted at every depth
before reading. Python therefore compiles declared source rather than consuming incidental host
bytecode. The two exact top-level config-3.12-x86_64-linux-gnu and config-3.13-x86_64-linux-gnu
build-config trees are also omitted before traversal or reads. Their extension-build metadata and
external libpython link are outside this runtime closure; sysconfig and _sysconfigdata runtime
modules remain included. An otherwise contained alias into any omitted build-config subtree refuses
before reading its target. Other external aliases still refuse. The exact omission/alias policy is
bound by a new version in the owned profile bytes, so the resulting configuration ID changes.
Historical stored configuration records remain valid records of their original closure; they are not
reinterpreted as this runtime.

The [CPython sysconfig documentation](https://docs.python.org/3.12/library/sysconfig.html)
identifies the Makefile and pyconfig.h as interpreter/extension-build inputs. This classification
does not establish runtime equivalence: revised native and container closures must pass their own
actual factory, constructor, resource and original-view acceptance before readiness.

The parent verifies complete tree membership, modes, hashes and trusted owned inputs at load and
before each invocation. Package and stdlib mounts are closed read-only owned subtrees;
executable/native/bootstrap/filter/profile/config and notice leaves are explicit mounts. The child
verifies the declared mounted closure, Python version/ABI, package reader source, module origins,
optional-module absence and OS limits before extracting. There is no unconfined fallback.

The parent process and operator-owned assembly filesystem are trusted. Checking and then mounting
paths assumes they cannot be replaced by an attacker between those operations. Read-only file modes
alone do not provide that guarantee. This boundary makes no stronger host-compromise or
distribution-rights claim.

Asset verification returns an asset-identity capability. The separate inspectPdfRuntimeCapability
operation additionally extracts exactly the existing owned plain fixture and verifies its original,
canonical text and raw page identities. A successful startup probe establishes that fixed path only;
it does not establish general PDF fidelity or product workflow acceptance.

self-test.json preserves the original plain.pdf bytes from the frozen owned fixture archive, without
regeneration. Its embedded font/generator notices are copied verbatim under notices/. Those bytes
and provenance are independent of client documents. The Apache, ReportLab and DejaVu/Bitstream
notices retain their original formatting.

Known encrypted documents, AcroForm/XFA/widgets, unapplied redactions and known JavaScript actions
are refused by the strict native-text profile. Permitted annotation appearances and links carry
fixed body-only disclosures. Password, forms, OCR, annotation editing and original-page inspection
remain separate workflow requirements.
