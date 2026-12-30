import { createHash } from 'node:crypto';
import {
  PDF_HISTORICAL_READER,
  PDF_PARSER_PACKAGE_FILES,
  PDF_PARSER_POLICY,
  PDF_PARSER_PROFILE_ID,
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_VERSION,
  PDF_REPRESENTATION_PROFILE,
  PDF_PARSER_WHEEL_SHA256,
  PDF_PARSER_READER_SHA256,
  type PdfParserConfigurationV1,
  type PdfRuntimeClosureFile,
  type PdfRuntimeClosureRole,
} from '../modules/evidence/index.js';

/** Owned synthetic metadata only. This satisfies pure shape/component checks, not actual runtime,
 * package installation, interpreter execution, closure completeness or provenance acceptance. */
export function syntheticPdfParserConfiguration(
  reader: 'current' | 'historical' = 'current',
): PdfParserConfigurationV1 {
  const pin =
    reader === 'historical'
      ? PDF_HISTORICAL_READER
      : ({
          profileId: PDF_PARSER_PROFILE_ID,
          version: PDF_PARSER_VERSION,
          wheelSha256: PDF_PARSER_WHEEL_SHA256,
          readerSha256: PDF_PARSER_READER_SHA256,
          files: PDF_PARSER_PACKAGE_FILES,
          noticeBytes: 51607,
          noticeSha256: '6cfe96cafa607bb35f11c878586154f5172e3126a6795a24b2b6436acf75ba55',
        } as const);
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const file = (
    path: string,
    role: PdfRuntimeClosureRole,
    mode: 292 | 365 = 292,
  ): PdfRuntimeClosureFile => ({
    path,
    role,
    bytes: 1,
    sha256: hash('owned synthetic metadata: ' + path),
    mode,
  });
  const stdlib = [
    'encodings/__init__.py',
    'encodings/aliases.py',
    'encodings/utf_8.py',
    'io.py',
    'os.py',
    'hashlib.py',
    'json/__init__.py',
    'json/decoder.py',
    'json/encoder.py',
    'json/scanner.py',
    'importlib/__init__.py',
    'inspect.py',
    'pathlib/__init__.py',
  ];
  return {
    schemaVersion: 1,
    kind: 'pdf-parser-runtime-configuration',
    profileId: pin.profileId,
    extractorId: PDF_PARSER_EXTRACTOR_ID,
    extractorVersion: pin.version,
    representationProfile: PDF_REPRESENTATION_PROFILE,
    platform: 'linux-x64',
    python: { implementation: 'cpython', version: '3.13.5', abi: 'cpython-313-x86_64-linux-gnu' },
    isolationProfile: 'linux-bubblewrap-v1',
    package: {
      name: 'pypdf',
      version: pin.version,
      wheelSha256: pin.wheelSha256,
      readerSha256: pin.readerSha256,
    },
    policy: { ...PDF_PARSER_POLICY },
    closure: [
      file('python/bin/python3.13', 'python-executable', 365),
      ...stdlib.map((path) => file('python/stdlib/' + path, 'python-stdlib')),
      ...['libc.so.6', 'libm.so.6', 'libz.so.1', 'libexpat.so.1'].map((name) =>
        file('native/' + name, 'native-library'),
      ),
      file('native/ld-linux-x86-64.so.2', 'native-library', 365),
      ...pin.files.map((item): PdfRuntimeClosureFile => ({
        ...item,
        role: 'package',
        mode: 292,
      })),
      file('owned/extract_pdf.py', 'worker'),
      file('owned/bootstrap.py', 'bootstrap'),
      file('owned/profile.json', 'profile'),
      file('owned/seccomp.bpf', 'seccomp'),
      {
        path: 'notices/PYPDF_COMPLETE_EMBEDDED_NOTICES.txt',
        role: 'notice',
        bytes: pin.noticeBytes,
        sha256: pin.noticeSha256,
        mode: 292,
      },
    ],
  };
}
