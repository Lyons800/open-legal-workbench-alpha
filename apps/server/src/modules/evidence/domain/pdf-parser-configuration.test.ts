import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  canonicalPdfParserConfiguration,
  parsePdfParserConfigurationBytes,
  PdfParserConfigurationError,
  EvidenceError,
  PDF_CONFIGURATION_MAX_BYTES,
  PDF_CONFIGURATION_MAX_FILES,
  PDF_PARSER_PACKAGE_FILES,
} from '../index.js';
import { syntheticPdfParserConfiguration } from '../../../test-support/pdf-parser-configuration.js';

const encode = (text: string) => new TextEncoder().encode(text);
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
function rejects(code?: string) {
  return (error: unknown) =>
    error instanceof PdfParserConfigurationError && (code === undefined || error.code === code);
}
function fixture() {
  return structuredClone(syntheticPdfParserConfiguration());
}
function parse(text: string) {
  const bytes = encode(text);
  return parsePdfParserConfigurationBytes(bytes, sha256(bytes), sha256);
}

test('canonical configuration has fixed ordered compact bytes and content-addressed identity', () => {
  const input = fixture();
  const record = canonicalPdfParserConfiguration(input, sha256);
  assert.equal(record.sha256, sha256(encode(record.canonicalJson)));
  assert.ok(
    record.canonicalJson.startsWith(
      '{"schemaVersion":1,"kind":"pdf-parser-runtime-configuration","profileId":',
    ),
  );
  assert.equal(record.canonicalJson.endsWith('\n'), false);
  assert.equal(record.canonicalJson.includes('owned synthetic metadata'), false);
  assert.equal(record.configuration.closure.filter((file) => file.role === 'package').length, 65);
  assert.deepEqual(parse(record.canonicalJson), record);
  assert.equal(record.sha256, 'cfe5c225eb1ec7935d19c85e34b12a37d83cd124068d4923fb979318c6617a79');
});

test('retired reader metadata replays with its original digest and rejects mixed closures', () => {
  const input = fixture();
  const old = syntheticPdfParserConfiguration('historical');
  const record = canonicalPdfParserConfiguration(old, sha256);
  assert.equal(record.sha256, 'c45249df04ab4b2ab9253eda9defe2e521ff7ce5ed11da26d1993fdee2ccfe64');
  assert.deepEqual(parse(record.canonicalJson), record);
  assert.throws(
    () => canonicalPdfParserConfiguration({ ...input, closure: old.closure }, sha256),
    rejects(),
  );
  assert.throws(
    () => canonicalPdfParserConfiguration({ ...old, package: input.package }, sha256),
    rejects(),
  );
});

test('property and closure input order do not change canonical bytes; callers are not mutated or retained', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const expected = canonicalPdfParserConfiguration(input, sha256);
  const reordered = Object.fromEntries(Object.entries(input).reverse());
  reordered.closure = [...input.closure].reverse();
  assert.equal(
    canonicalPdfParserConfiguration(reordered, sha256).canonicalJson,
    expected.canonicalJson,
  );
  assert.equal(JSON.stringify(input), before);
  const first = input.closure[0]!;
  Object.assign(first, { sha256: 'b'.repeat(64) });
  Object.assign(input.python, { version: '3.13.6' });
  assert.equal(expected.configuration.python.version, '3.13.5');
  assert.notEqual(
    expected.configuration.closure.find((file) => file.path === first.path)!.sha256,
    first.sha256,
  );
  assert.ok(Object.isFrozen(expected) && Object.isFrozen(expected.configuration));
  assert.ok(
    Object.isFrozen(expected.configuration.closure) &&
      Object.isFrozen(expected.configuration.closure[0]),
  );
  assert.ok(
    Object.isFrozen(expected.configuration.python) &&
      Object.isFrozen(expected.configuration.policy),
  );
});

test('each owned/runtime/stdlib/native/bootstrap/profile/filter byte identity participates', () => {
  const input = fixture();
  const original = canonicalPdfParserConfiguration(input, sha256);
  for (const role of [
    'python-executable',
    'python-stdlib',
    'native-library',
    'worker',
    'bootstrap',
    'profile',
    'seccomp',
  ]) {
    const changed = fixture();
    Object.assign(
      changed.closure.find((file) => file.role === role)!,
      { sha256: 'b'.repeat(64) },
    );
    const record = canonicalPdfParserConfiguration(changed, sha256);
    assert.notEqual(record.sha256, original.sha256, role);
  }
  const changed = fixture();
  Object.assign(changed.python, { version: '3.13.6' });
  assert.notEqual(canonicalPdfParserConfiguration(changed, sha256).sha256, original.sha256);
});

test('every pinned wheel member, embedded notice and required runtime component is accounted for', () => {
  const input = fixture();
  for (const file of input.closure) {
    const changed = {
      ...fixture(),
      closure: input.closure.filter((other) => other.path !== file.path),
    };
    assert.throws(
      () => canonicalPdfParserConfiguration(changed, sha256),
      rejects('PDF_CONFIGURATION_CLOSURE_MISMATCH'),
      file.path,
    );
  }
  for (const pinned of PDF_PARSER_PACKAGE_FILES) {
    const changed = fixture();
    Object.assign(
      changed.closure.find((file) => file.path === pinned.path)!,
      { sha256: 'b'.repeat(64) },
    );
    assert.throws(
      () => canonicalPdfParserConfiguration(changed, sha256),
      rejects('PDF_CONFIGURATION_CLOSURE_MISMATCH'),
    );
  }
  const notice = fixture();
  Object.assign(
    notice.closure.find((file) => file.role === 'notice')!,
    { bytes: 47654 },
  );
  assert.throws(() => canonicalPdfParserConfiguration(notice, sha256), rejects());
});

test('duplicates, unsafe or unknown paths, role spoofing, writable modes and ambient packages refuse', () => {
  const input = fixture();
  for (const file of [
    { ...input.closure[0]!, path: '../outside' },
    { ...input.closure[0]!, path: '/private/path' },
    { ...input.closure[0]!, path: 'python/stdlib/site-packages/extra.py', role: 'python-stdlib' },
    { ...input.closure[0]!, path: 'python/stdlib/Crypto/__init__.py', role: 'python-stdlib' },
    { ...input.closure[0]!, path: 'owned/extra.py', role: 'worker' },
    { ...input.closure[0]!, role: 'worker' },
    { ...input.closure[0]!, mode: 420 },
  ])
    assert.throws(
      () =>
        canonicalPdfParserConfiguration({ ...input, closure: [...input.closure, file] }, sha256),
      rejects(),
    );
  assert.throws(
    () =>
      canonicalPdfParserConfiguration(
        { ...input, closure: [...input.closure, input.closure[0]!] },
        sha256,
      ),
    rejects(),
  );
});

test('unsupported profile, package, policy, Python ABI and unknown fields refuse without source values', () => {
  const input = fixture();
  for (const changed of [
    { ...input, profileId: 'unsupported-private-value' },
    { ...input, createdAt: '2026-01-01' },
    { ...input, python: { ...input.python, version: '3.11.9' } },
    { ...input, python: { ...input.python, abi: 'cpython-312-x86_64-linux-gnu' } },
    { ...input, package: { ...input.package, version: '6.21.3' } },
    { ...input, policy: { ...input.policy, inputBytes: 5242881 } },
    { ...input, policy: { ...input.policy, status: 'private-value' } },
  ])
    assert.throws(
      () => canonicalPdfParserConfiguration(changed, sha256),
      (error: unknown) => rejects()(error) && !String(error).includes('private-value'),
    );
});

test('native/container configurations bind their distinct exact bootstrap and runtime identity', () => {
  const input = fixture();
  const native = canonicalPdfParserConfiguration(input, sha256);
  assert.throws(
    () =>
      canonicalPdfParserConfiguration(
        { ...input, isolationProfile: 'linux-container-bubblewrap-v1' },
        sha256,
      ),
    rejects(),
  );
  const container = {
    ...input,
    isolationProfile: 'linux-container-bubblewrap-v1',
    closure: input.closure.map((file) =>
      file.path === 'owned/bootstrap.py' ? { ...file, path: 'owned/bootstrap', mode: 365 } : file,
    ),
  };
  const record = canonicalPdfParserConfiguration(container, sha256);
  assert.notEqual(record.sha256, native.sha256);
});

test('byte reader refuses noncanonical spellings, unknown fields, wrong hashes and invalid UTF8', () => {
  const record = canonicalPdfParserConfiguration(fixture(), sha256);
  for (const text of [
    record.canonicalJson + '\n',
    ' ' + record.canonicalJson,
    '\ufeff' + record.canonicalJson,
    JSON.stringify(JSON.parse(record.canonicalJson), null, 2),
    JSON.stringify(
      Object.fromEntries(Object.entries(JSON.parse(record.canonicalJson) as object).reverse()),
    ),
    record.canonicalJson.replace('"schemaVersion":1', '"schemaVersion":1,"schemaVersion":1'),
  ])
    assert.throws(() => parse(text), rejects());
  const bytes = encode(record.canonicalJson);
  assert.throws(
    () => parsePdfParserConfigurationBytes(bytes, 'b'.repeat(64), sha256),
    rejects('PDF_CONFIGURATION_HASH_MISMATCH'),
  );
  const bad = new Uint8Array([0xff]);
  assert.throws(() => parsePdfParserConfigurationBytes(bad, sha256(bad), sha256), rejects());
  assert.throws(
    () => canonicalPdfParserConfiguration(fixture(), () => 'invalid'),
    (error: unknown) => error instanceof EvidenceError && error.code === 'INVALID_HASH_ADAPTER',
  );
});

test('configuration body, file count, declared byte sizes and aggregate closure have explicit limits', () => {
  assert.throws(
    () =>
      parsePdfParserConfigurationBytes(
        new Uint8Array(PDF_CONFIGURATION_MAX_BYTES + 1),
        '0'.repeat(64),
        sha256,
      ),
    rejects('PDF_CONFIGURATION_LIMIT_EXCEEDED'),
  );
  const input = fixture();
  assert.throws(
    () =>
      canonicalPdfParserConfiguration(
        {
          ...input,
          closure: Array.from({ length: PDF_CONFIGURATION_MAX_FILES + 1 }, () => input.closure[0]),
        },
        sha256,
      ),
    rejects('PDF_CONFIGURATION_LIMIT_EXCEEDED'),
  );
  for (const bytes of [-1, NaN, Infinity, 64 * 1024 * 1024 + 1]) {
    const changed = fixture();
    Object.assign(changed.closure[0]!, { bytes });
    assert.throws(() => canonicalPdfParserConfiguration(changed, sha256), rejects());
  }
});

test('declared aggregate runtime bytes cannot exceed the closed configuration bound', () => {
  const input = fixture();
  const extra = Array.from({ length: 9 }, (_, index) => ({
    path: 'python/stdlib/owned_aggregate_' + index + '.py',
    role: 'python-stdlib',
    bytes: 64 * 1024 * 1024,
    sha256: 'b'.repeat(64),
    mode: 292,
  }));
  assert.throws(
    () =>
      canonicalPdfParserConfiguration({ ...input, closure: [...input.closure, ...extra] }, sha256),
    rejects('PDF_CONFIGURATION_LIMIT_EXCEEDED'),
  );
});

test('the exact audited empty package marker is accepted while empty executable and policy components refuse', () => {
  const input = fixture();
  const marker = input.closure.find((file) => file.path === 'package/pypdf/py.typed');
  assert.ok(marker);
  assert.equal(marker.bytes, 0);
  assert.equal(marker.sha256, sha256(new Uint8Array()));
  assert.doesNotThrow(() => canonicalPdfParserConfiguration(input, sha256));
  const changedMarker = fixture();
  Object.assign(
    changedMarker.closure.find((file) => file.path === marker.path)!,
    { sha256: 'b'.repeat(64) },
  );
  assert.throws(
    () => canonicalPdfParserConfiguration(changedMarker, sha256),
    rejects('PDF_CONFIGURATION_CLOSURE_MISMATCH'),
  );
  for (const role of [
    'python-executable',
    'native-library',
    'worker',
    'bootstrap',
    'profile',
    'seccomp',
    'notice',
  ]) {
    const changed = fixture();
    Object.assign(
      changed.closure.find((file) => file.role === role)!,
      { bytes: 0, sha256: sha256(new Uint8Array()) },
    );
    assert.throws(
      () => canonicalPdfParserConfiguration(changed, sha256),
      rejects('PDF_CONFIGURATION_CLOSURE_MISMATCH'),
      role,
    );
  }
  const changedSource = fixture();
  Object.assign(
    changedSource.closure.find((file) => file.path === 'package/pypdf/_reader.py')!,
    { bytes: 0, sha256: sha256(new Uint8Array()) },
  );
  assert.throws(
    () => canonicalPdfParserConfiguration(changedSource, sha256),
    rejects('PDF_CONFIGURATION_CLOSURE_MISMATCH'),
  );
});

for (const kind of ['map override', 'iterator override', 'index accessor'] as const) {
  test('configuration refuses closure ' + kind + ' before executing caller code', () => {
    const input = fixture();
    const original = canonicalPdfParserConfiguration(fixture(), sha256);
    const first = input.closure[0]!;
    let calls = 0;
    if (kind === 'map override') {
      Object.defineProperty(input.closure, 'map', {
        value() {
          calls++;
          Object.assign(input.python, { version: '3.13.6' });
          return [...original.configuration.closure];
        },
      });
    } else if (kind === 'iterator override') {
      Object.defineProperty(input.closure, Symbol.iterator, {
        value: function* () {
          calls++;
          yield first;
        },
      });
    } else {
      Object.defineProperty(input.closure, '0', {
        get() {
          calls++;
          Object.assign(input.python, { version: '3.13.6' });
          return first;
        },
      });
    }
    let rejected = false;
    try {
      canonicalPdfParserConfiguration(input, sha256);
    } catch (error) {
      assert.equal(error instanceof PdfParserConfigurationError, true);
      rejected = true;
    }
    assert.equal(calls, 0, 'must not execute closure callbacks/accessors');
    assert.equal(rejected, true);
    assert.equal(input.python.version, '3.13.5');
  });
}

for (const kind of ['Uint8Array', 'Buffer', 'offset-view'] as const) {
  test('configuration byte parser ignores own byteLength on ' + kind, () => {
    const expected = canonicalPdfParserConfiguration(fixture(), sha256);
    const payload = encode(expected.canonicalJson);
    const backing = new Uint8Array(kind === 'offset-view' ? 6 * 1024 * 1024 : payload.length);
    const bytes =
      kind === 'Buffer'
        ? Buffer.from(payload)
        : kind === 'offset-view'
          ? new Uint8Array(backing.buffer, 17, payload.length)
          : backing;
    bytes.set(payload);
    let calls = 0;
    Object.defineProperty(bytes, 'byteLength', {
      get() {
        calls++;
        return PDF_CONFIGURATION_MAX_BYTES + 1;
      },
    });
    let actual: ReturnType<typeof parsePdfParserConfigurationBytes> | undefined;
    try {
      actual = parsePdfParserConfigurationBytes(bytes, expected.sha256, sha256);
    } catch {
      /* Assert intrinsic ownership and exact canonical identity below. */
    }
    assert.equal(calls, 0);
    assert.deepEqual(actual, expected);
  });
}

test('configuration byte parser refuses oversized actual view before caller byteLength/copy', () => {
  const bytes = new Uint8Array(PDF_CONFIGURATION_MAX_BYTES + 1).fill(0x20);
  const expected = sha256(new Uint8Array(bytes));
  let calls = 0;
  Object.defineProperty(bytes, 'byteLength', {
    get() {
      calls++;
      return 1;
    },
  });
  let code: string | undefined;
  try {
    parsePdfParserConfigurationBytes(bytes, expected, sha256);
  } catch (error) {
    assert.equal(error instanceof PdfParserConfigurationError, true);
    if (error instanceof PdfParserConfigurationError) code = error.code;
  }
  assert.equal(calls, 0);
  assert.equal(code, 'PDF_CONFIGURATION_LIMIT_EXCEEDED');
});
