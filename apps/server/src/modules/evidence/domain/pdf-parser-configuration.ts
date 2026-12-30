import { historicalReader } from './pdf-reader-history.js';
import { EvidenceError, type Sha256 } from '../kernel.js';

export const PDF_PARSER_PROFILE_ID = 'pypdf-7.4.2-strict-plain-structure-v2';
export const PDF_PARSER_EXTRACTOR_ID = 'open-legal-workbench-pypdf-native-text';
export const PDF_PARSER_VERSION = '7.4.2';
export const PDF_REPRESENTATION_PROFILE = 'pdf-exact-page-text-lf-v1';
export const PDF_PARSER_WHEEL_SHA256 =
  '50c057d2928b337757944aff50d9da4f72666381f9f94f3684f490f1380bd3f7';
export const PDF_PARSER_READER_SHA256 =
  '5eeba7171284b86a805132d86ce7e6605670b86301830052c51ae9d1bdbdede2';
export const PDF_CONFIGURATION_MAX_BYTES = 2 * 1024 * 1024;
export const PDF_CONFIGURATION_MAX_FILES = 8192;

export const PDF_PARSER_POLICY = Object.freeze({
  strict: true,
  mode: 'plain',
  offsetUnit: 'utf8-byte',
  encrypted: 'refuse-before-verification',
  forms: 'refuse-known-acroform-xfa-widget',
  redactions: 'refuse-unapplied',
  javascript: 'refuse-known-actions',
  annotations: 'body-only-fixed-disclosures',
  inputBytes: 5242880,
  pageCount: 128,
  textBytes: 2097152,
  cpuSeconds: 3,
  addressSpaceBytes: 268435456,
  wallMs: 5000,
  openFiles: 32,
  stdoutBytes: 5242880,
  stderrBytes: 4096,
  coreBytes: 0,
  fileOutputBytes: 0,
} as const);
export type PdfRuntimeClosureRole =
  | 'python-executable'
  | 'python-stdlib'
  | 'native-library'
  | 'package'
  | 'worker'
  | 'bootstrap'
  | 'profile'
  | 'seccomp'
  | 'notice';
export interface PdfRuntimeClosureFile {
  readonly path: string;
  readonly role: PdfRuntimeClosureRole;
  readonly bytes: number;
  readonly sha256: string;
  readonly mode: 292 | 365;
}
export interface PdfParserConfigurationV1 {
  readonly schemaVersion: 1;
  readonly kind: 'pdf-parser-runtime-configuration';
  readonly profileId: Reader['profileId'];
  readonly extractorId: typeof PDF_PARSER_EXTRACTOR_ID;
  readonly extractorVersion: Reader['version'];
  readonly representationProfile: typeof PDF_REPRESENTATION_PROFILE;
  readonly platform: 'linux-x64';
  readonly python: Readonly<{
    implementation: 'cpython';
    version: string;
    abi: 'cpython-312-x86_64-linux-gnu' | 'cpython-313-x86_64-linux-gnu';
  }>;
  readonly isolationProfile: 'linux-bubblewrap-v1' | 'linux-container-bubblewrap-v1';
  readonly package: Readonly<{
    name: 'pypdf';
    version: Reader['version'];
    wheelSha256: Reader['wheelSha256'];
    readerSha256: Reader['readerSha256'];
  }>;
  readonly policy: typeof PDF_PARSER_POLICY;
  readonly closure: readonly Readonly<PdfRuntimeClosureFile>[];
}
export interface PdfParserConfigurationRecord {
  readonly configuration: Readonly<PdfParserConfigurationV1>;
  /** Exact immutable UTF-8 payload representation, without BOM or trailing newline. */
  readonly canonicalJson: string;
  readonly sha256: string;
}
export type PdfParserConfigurationErrorCode =
  | 'INVALID_PDF_CONFIGURATION'
  | 'PDF_CONFIGURATION_LIMIT_EXCEEDED'
  | 'PDF_CONFIGURATION_CLOSURE_MISMATCH'
  | 'PDF_CONFIGURATION_NONCANONICAL'
  | 'PDF_CONFIGURATION_HASH_MISMATCH';
export class PdfParserConfigurationError extends Error {
  constructor(readonly code: PdfParserConfigurationErrorCode) {
    super(code);
    this.name = 'PdfParserConfigurationError';
  }
}

/** Exact pinned archive identities, including RECORD. */
export const PDF_PARSER_PACKAGE_FILES: typeof historicalReader.files = Object.freeze(
  [
    {
      path: 'package/pypdf-7.4.2.dist-info/METADATA',
      bytes: 7589,
      sha256: '0a3ff16bb542c83c4c2c7416ea36cfa4008dfddf4f1bd3b52f9abfb7f81014ce',
    },
    {
      path: 'package/pypdf-7.4.2.dist-info/RECORD',
      bytes: 5476,
      sha256: 'ccdba91be73c821b017988faf58a5b2dd4bf1ce8931de5de17418b7bdfe45668',
    },
    {
      path: 'package/pypdf-7.4.2.dist-info/WHEEL',
      bytes: 81,
      sha256: 'acb244f0e2cf0596f3eedab1b35c83fb003e0036b511ce4fb9853e63f3cd5832',
    },
    {
      path: 'package/pypdf-7.4.2.dist-info/licenses/LICENSE',
      bytes: 1605,
      sha256: 'a97ac230e5f33ef10a5367a850eb01f91f1a0b064e34742c7794d2294557f524',
    },
    {
      path: 'package/pypdf/__init__.py',
      bytes: 1494,
      sha256: 'd7786f1b3cb2e52e28b1085f0ea150fa7f029baad252b29af7415c790871f7df',
    },
    {
      path: 'package/pypdf/_cmap.py',
      bytes: 24171,
      sha256: 'ea4c43d7fe59082cf34c410a42b71e52dc454e211141d022a4f743005131a66c',
    },
    {
      path: 'package/pypdf/_codecs/__init__.py',
      bytes: 1532,
      sha256: '7436e82eeac5e26199f057a8b5b64876e045e906e720e5bd0b35ae7405b73cf9',
    },
    {
      path: 'package/pypdf/_codecs/_codecs.py',
      bytes: 10980,
      sha256: '5744ef86f7ef96e42cc02aa0582d508a8abf04aa020a367a60e12bf4a73bf95c',
    },
    {
      path: 'package/pypdf/_codecs/_predictors.py',
      bytes: 8142,
      sha256: '39932880113c9cb672a4f610a5d967d3b4115d6d5afe1220a8267b2535dc278f',
    },
    {
      path: 'package/pypdf/_codecs/adobe_glyphs.py',
      bytes: 577665,
      sha256: '69ac4e46ea50409ee46cb0c76e35a280b67aa60f06f7fe5ea832a2349c72923e',
    },
    {
      path: 'package/pypdf/_codecs/core_font_metrics.py',
      bytes: 114976,
      sha256: 'dbb26cac9a39511246215ed90ce09427259f066e8b0567aaeefdce5b3a05f21f',
    },
    {
      path: 'package/pypdf/_codecs/pdfdoc.py',
      bytes: 4269,
      sha256: 'c5f4af30562cbf1b9a490d14bbdbd90ca681d16bbce61d6e0a20758bdac07145',
    },
    {
      path: 'package/pypdf/_codecs/std.py',
      bytes: 2630,
      sha256: '0f240cb84a40184a52f6ecb58d67f87278fe92a4a13ce0228f9b08ed0d580fc1',
    },
    {
      path: 'package/pypdf/_codecs/symbol.py',
      bytes: 6668,
      sha256: 'a65c125f9a8d5a4cd750fa4104621dc2ff75238b305f7176566c50f507ef4272',
    },
    {
      path: 'package/pypdf/_codecs/zapfding.py',
      bytes: 6695,
      sha256: 'bb42160371dcf65235b4bdbeeadcddd2df733f281bc2ca103915484425b0c0ba',
    },
    {
      path: 'package/pypdf/_configuration.py',
      bytes: 12988,
      sha256: '671173c80bb86d6ac159e814c92a6db31659ffcc21d69268d43ef97d8974ae0e',
    },
    {
      path: 'package/pypdf/_crypt_providers/__init__.py',
      bytes: 2770,
      sha256: 'c5441b160310bca31a38e4f7454756ddb4bc7d94a147c3c13b3eab7ac7f05855',
    },
    {
      path: 'package/pypdf/_crypt_providers/_base.py',
      bytes: 1735,
      sha256: '34505711d85bae0f64d353d57cd37f93b94401897606481720e8b9a1f53ff91f',
    },
    {
      path: 'package/pypdf/_crypt_providers/_cryptography.py',
      bytes: 8588,
      sha256: '9fb89b255f30a9898235067a3b2823496b22bd283ca67dcd7b2cd36fa1cb7bd8',
    },
    {
      path: 'package/pypdf/_crypt_providers/_fallback.py',
      bytes: 3648,
      sha256: '8ea49f2cd05a99bbbaebe38e0ab5067c0632470af4f55caed3bcdb934a456230',
    },
    {
      path: 'package/pypdf/_crypt_providers/_pycryptodome.py',
      bytes: 4536,
      sha256: 'acfffab058d0f686dade05c01146851e6c6d23f427532f532660e79cb7d73297',
    },
    {
      path: 'package/pypdf/_doc_common.py',
      bytes: 71217,
      sha256: 'ae26d25a6730a951e9949eff8cf5bc4008b1dfb25d9c18397b0ce436c884d9a7',
    },
    {
      path: 'package/pypdf/_encryption.py',
      bytes: 60201,
      sha256: '8c0598a2f4443ab927b38d93fa29a0dd3ef7a02f9bc77af453f66eda81591b6c',
    },
    {
      path: 'package/pypdf/_page.py',
      bytes: 109732,
      sha256: 'fec00367a7f7616598172a238f9f3333d8c3e3c4229a5081a951e0db8fdcce16',
    },
    {
      path: 'package/pypdf/_page_labels.py',
      bytes: 25582,
      sha256: '0784e2c40c8ab8c98dcf19b0e0f8d6aa247f17cc9de4c753aeef79a5e8c4237e',
    },
    {
      path: 'package/pypdf/_protocols.py',
      bytes: 2317,
      sha256: '667fe51fd74906244560376e9fd8fd098338a80ed2c497deecf9435d23cc37b4',
    },
    {
      path: 'package/pypdf/_reader.py',
      bytes: 85583,
      sha256: '5eeba7171284b86a805132d86ce7e6605670b86301830052c51ae9d1bdbdede2',
    },
    {
      path: 'package/pypdf/_text_extraction/__init__.py',
      bytes: 13640,
      sha256: '02a9e92708e6175d9126e5270e7e31543fc80038b05152cdf42ea3fe62ed4318',
    },
    {
      path: 'package/pypdf/_text_extraction/_layout_mode/__init__.py',
      bytes: 348,
      sha256: '56adb80f37575f9af91995d319579011c9212ed332099acdf207db4a506efecc',
    },
    {
      path: 'package/pypdf/_text_extraction/_layout_mode/_fixed_width_page.py',
      bytes: 19899,
      sha256: '5106822028de74eafdbde2aa94146f72ec2bb831e81c0dcf70e1f364cfe5d5d7',
    },
    {
      path: 'package/pypdf/_text_extraction/_layout_mode/_text_state_manager.py',
      bytes: 9762,
      sha256: 'a3af5ea2069bd4f4dc422b960bfe9f7ef0ae277d4e1503f9d7545a569045f429',
    },
    {
      path: 'package/pypdf/_text_extraction/_layout_mode/_text_state_params.py',
      bytes: 6577,
      sha256: 'a0c26efbd27083cf3cadea7126d580430c3861dd29dd45a1886b332b990d9efb',
    },
    {
      path: 'package/pypdf/_text_extraction/_text_extractor.py',
      bytes: 22041,
      sha256: '5702ddadde6a1c80e31cf9241a8716827f3d2357c71c42854a5f5ef0016b0824',
    },
    {
      path: 'package/pypdf/_utils.py',
      bytes: 27654,
      sha256: '64c463193dbed5decbf6875f4c9cc39993b78a4c23dc91912547c5822f3dcba2',
    },
    {
      path: 'package/pypdf/_version.py',
      bytes: 22,
      sha256: 'b0cda72713261a28f94520718c8ea72bf10182b1fc512fbfa9b7ce0c5b2e7be0',
    },
    {
      path: 'package/pypdf/_writer.py',
      bytes: 159114,
      sha256: 'bcb384e0e6301a43c6692c12664802bd7de9c312a9c09b1486b9fb28f91adfdb',
    },
    {
      path: 'package/pypdf/actions/__init__.py',
      bytes: 391,
      sha256: 'd8bdd81ef60846bab097640490991e4b63bd6b521eb0356ed696e24854299518',
    },
    {
      path: 'package/pypdf/actions/_actions.py',
      bytes: 7702,
      sha256: '669a3c3f08082d586031c3bd26331bac6a0914e1beb884d8c8d7b7a8da35a67a',
    },
    {
      path: 'package/pypdf/annotations/__init__.py',
      bytes: 990,
      sha256: '7f693ffa3027dfd082076ecac50fdef771a29e7ce40076d49e749e1899758f21',
    },
    {
      path: 'package/pypdf/annotations/_base.py',
      bytes: 961,
      sha256: '608453cd3764aa3f035164939b2d1fae47d3af88e87b91d41b344e5287f8a08a',
    },
    {
      path: 'package/pypdf/annotations/_markup_annotations.py',
      bytes: 11729,
      sha256: '7f15b4ad3c71e05978ae6566417cd815fe62b8d1498d4719e137258602110c45',
    },
    {
      path: 'package/pypdf/annotations/_non_markup_annotations.py',
      bytes: 3654,
      sha256: '3c515ef1b6916d0be44272cc928e43cd3ed5c37307f6cd5abd8d241da66c9806',
    },
    {
      path: 'package/pypdf/constants.py',
      bytes: 24619,
      sha256: 'b82da514a3b07db9270f95b8f294d46177a6881bea1384daef0eb027813cafb9',
    },
    {
      path: 'package/pypdf/errors.py',
      bytes: 1947,
      sha256: '070d56f61c4eb03830ab053a628436974f89894c93aba979423542afe5b81850',
    },
    {
      path: 'package/pypdf/filters.py',
      bytes: 37377,
      sha256: '3b00570ad7475468c1dea7c5aca77435c0f1cb0452ea8773eb45c29d79fb3435',
    },
    {
      path: 'package/pypdf/generic/__init__.py',
      bytes: 3525,
      sha256: '3bbfbe5ca9a0e6fd1f3f7718960def531794e3c35ceec6b204cb03119eb546b5',
    },
    {
      path: 'package/pypdf/generic/_appearance_stream.py',
      bytes: 45663,
      sha256: '7e8f538bb157acff32ce71134aea94445741399673a442730ba123facfe1936e',
    },
    {
      path: 'package/pypdf/generic/_base.py',
      bytes: 32415,
      sha256: 'fcc75940984a01e1bc042df62f850b7e027bd3c70ebfbde80eed12abf850b067',
    },
    {
      path: 'package/pypdf/generic/_color.py',
      bytes: 3188,
      sha256: '680a53bc88f1611150be3755f76b6e1dc9fd58b3eb17df233e1bcc6727a557f2',
    },
    {
      path: 'package/pypdf/generic/_data_structures.py',
      bytes: 86656,
      sha256: '7aad141461c8c830ec82d56922a8103e3b5ecdd43a3354f5f73410ee312fe936',
    },
    {
      path: 'package/pypdf/generic/_files.py',
      bytes: 19929,
      sha256: '5de6a67b8e78d2e1e663cd063b61beda7a33501da35fa596c6cd7099245a18ec',
    },
    {
      path: 'package/pypdf/generic/_fit.py',
      bytes: 5490,
      sha256: '1bf721b67435d40fdc2b7187ee56eff7b7aa6da2d7d66a2b6c2ff1ebac17d7ae',
    },
    {
      path: 'package/pypdf/generic/_font.py',
      bytes: 51921,
      sha256: 'a09fa7c67a28bc75ec4ba81052a76c4777be2ae98fde60ff2fd17bff28054b40',
    },
    {
      path: 'package/pypdf/generic/_image_inline.py',
      bytes: 21608,
      sha256: '513b65fd094e97942791a01d75a297da87152b607962f2655ffd1bc7faa99f1b',
    },
    {
      path: 'package/pypdf/generic/_image_xobject.py',
      bytes: 40859,
      sha256: '658d47cd5542483a92302d6b05877b07102c1992789841912e3b49a04df6ce1b',
    },
    {
      path: 'package/pypdf/generic/_link.py',
      bytes: 7185,
      sha256: '9989b496b3fe7588a2c905c4b12a82df0c6702cdd9e5748f4181c38a87acd282',
    },
    {
      path: 'package/pypdf/generic/_outline.py',
      bytes: 796,
      sha256: '298a30b6ccb2ac056b4590b822d29e3c63132d0927274d239a1a626c39a7034f',
    },
    {
      path: 'package/pypdf/generic/_rectangle.py',
      bytes: 3956,
      sha256: '393006cf361f7cd918869193e3184edb15223c9c2cd306f05e609a51a1926824',
    },
    {
      path: 'package/pypdf/generic/_utils.py',
      bytes: 9883,
      sha256: '166d1435b681178427a9cfa72e778253c2f1a8762c4a983bdfdc7020a1d4a060',
    },
    {
      path: 'package/pypdf/generic/_viewerpref.py',
      bytes: 8372,
      sha256: 'e309f6f47af1e9613752faf586bdc661fd716efd505bdbea08b0dde0ae5b9e65',
    },
    {
      path: 'package/pypdf/pagerange.py',
      bytes: 8623,
      sha256: 'f2e5f3ca7b224a3032bca21b018a458b8ed8dfcf31e067061d22ef8d9562db62',
    },
    {
      path: 'package/pypdf/papersizes.py',
      bytes: 1413,
      sha256: 'e93cf9b1f34dff724e51aa58f3753e95a928867a57600d2148440d98e54b14bf',
    },
    {
      path: 'package/pypdf/py.typed',
      bytes: 0,
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    },
    {
      path: 'package/pypdf/types.py',
      bytes: 1699,
      sha256: 'eb283ad86ea4e5206e8ded325cd7e0eaf4f6951b997e68dd72e86a949f4185a1',
    },
    {
      path: 'package/pypdf/xmp.py',
      bytes: 33032,
      sha256: 'eb6bf0cab3a2b19fc4a7858658c2928a7decd3d39a7c366f349d8994df767ce4',
    },
  ].map((file) => Object.freeze(file)),
);

const currentReader = Object.freeze({
  profileId: PDF_PARSER_PROFILE_ID,
  version: PDF_PARSER_VERSION,
  wheelSha256: PDF_PARSER_WHEEL_SHA256,
  readerSha256: PDF_PARSER_READER_SHA256,
  noticeBytes: 51607,
  noticeSha256: '6cfe96cafa607bb35f11c878586154f5172e3126a6795a24b2b6436acf75ba55',
  files: PDF_PARSER_PACKAGE_FILES,
} as const);
type Reader = typeof currentReader | typeof historicalReader;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const typedArrayByteLengthDescriptor = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype) as object,
  'byteLength',
)!;
const nativeFiles = [
  'native/libc.so.6',
  'native/libm.so.6',
  'native/libz.so.1',
  'native/libexpat.so.1',
  'native/ld-linux-x86-64.so.2',
];
const stdlibFiles = [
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
];
const topKeys = [
  'schemaVersion',
  'kind',
  'profileId',
  'extractorId',
  'extractorVersion',
  'representationProfile',
  'platform',
  'python',
  'isolationProfile',
  'package',
  'policy',
  'closure',
];
const policyKeys = Object.keys(PDF_PARSER_POLICY);
function fail(code: PdfParserConfigurationErrorCode = 'INVALID_PDF_CONFIGURATION'): never {
  throw new PdfParserConfigurationError(code);
}
function record(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail();
  const ownKeys = Reflect.ownKeys(value);
  if (
    ownKeys.length !== keys.length ||
    ownKeys.some((key) => typeof key !== 'string' || !keys.includes(key))
  )
    fail();
  const snapshot: Record<string, unknown> = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) fail();
    snapshot[key] = descriptor.value as unknown;
  }
  return Object.freeze(snapshot);
}
function closureSnapshot(value: unknown): readonly unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) fail();
  const count: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) fail();
  if (count > PDF_CONFIGURATION_MAX_FILES) fail('PDF_CONFIGURATION_LIMIT_EXCEEDED');
  if (Reflect.ownKeys(value).length !== count + 1) fail();
  const snapshot: unknown[] = [];
  for (let index = 0; index < count; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) fail();
    snapshot.push(descriptor.value as unknown);
  }
  return Object.freeze(snapshot);
}
function hash(bytes: Uint8Array, sha256: Sha256): string {
  const digest = sha256(bytes);
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new EvidenceError('INVALID_HASH_ADAPTER');
  return digest;
}
function safePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 512 &&
    /^[A-Za-z0-9_./+-]+$/.test(value) &&
    value.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}
function closureFile(value: unknown, files: Reader['files']): Readonly<PdfRuntimeClosureFile> {
  const file = record(value, ['path', 'role', 'bytes', 'sha256', 'mode']);
  if (
    !safePath(file.path) ||
    !Number.isSafeInteger(file.bytes) ||
    (file.bytes as number) < 0 ||
    (file.bytes as number) > 64 * 1024 * 1024 ||
    typeof file.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(file.sha256) ||
    (file.mode !== 292 && file.mode !== 365)
  )
    fail();
  const path = file.path;
  let role: PdfRuntimeClosureRole;
  if (path === 'python/bin/python3.12' || path === 'python/bin/python3.13')
    role = 'python-executable';
  else if (path.startsWith('python/stdlib/')) {
    const relative = path.slice('python/stdlib/'.length);
    const root = relative.split('/')[0]!;
    if (
      [
        'pip',
        'setuptools',
        'cryptography',
        'Crypto',
        'PIL',
        'fontTools',
        'arabic_reshaper',
        'bidi',
        'brotli',
        'site-packages',
        'dist-packages',
      ].includes(root) ||
      /(?:^|\/)(?:site-packages|dist-packages)(?:\/|$)/.test(relative)
    )
      fail('PDF_CONFIGURATION_CLOSURE_MISMATCH');
    role = 'python-stdlib';
  } else if (nativeFiles.includes(path)) role = 'native-library';
  else if (files.some((item) => item.path === path)) role = 'package';
  else if (path === 'owned/extract_pdf.py') role = 'worker';
  else if (path === 'owned/bootstrap.py' || path === 'owned/bootstrap') role = 'bootstrap';
  else if (path === 'owned/profile.json') role = 'profile';
  else if (path === 'owned/seccomp.bpf') role = 'seccomp';
  else if (path.startsWith('notices/')) role = 'notice';
  else return fail('PDF_CONFIGURATION_CLOSURE_MISMATCH');
  const mode =
    role === 'python-executable' ||
    path === 'owned/bootstrap' ||
    path === 'native/ld-linux-x86-64.so.2'
      ? 365
      : 292;
  const pinnedEmptyMember =
    role === 'package' &&
    files.some((item) => item.path === path && item.bytes === 0 && item.sha256 === file.sha256);
  if (
    file.role !== role ||
    file.mode !== mode ||
    (file.bytes === 0 && role !== 'python-stdlib' && !pinnedEmptyMember)
  )
    fail('PDF_CONFIGURATION_CLOSURE_MISMATCH');
  return Object.freeze({ path, role, bytes: file.bytes as number, sha256: file.sha256, mode });
}
function requiredClosure(
  closure: readonly Readonly<PdfRuntimeClosureFile>[],
  python: string,
  reader: Reader,
  isolation: PdfParserConfigurationV1['isolationProfile'],
): void {
  const paths = new Map(closure.map((file) => [file.path, file]));
  if (paths.size !== closure.length) fail('PDF_CONFIGURATION_CLOSURE_MISMATCH');
  if (closure.reduce((sum, file) => sum + file.bytes, 0) > 512 * 1024 * 1024)
    fail('PDF_CONFIGURATION_LIMIT_EXCEEDED');
  const expectedPython = 'python/bin/python' + python;
  const expectedBootstrap =
    isolation === 'linux-bubblewrap-v1' ? 'owned/bootstrap.py' : 'owned/bootstrap';
  if (
    closure.filter((file) => file.role === 'python-executable').length !== 1 ||
    !paths.has(expectedPython) ||
    closure.filter((file) => file.role === 'bootstrap').length !== 1 ||
    !paths.has(expectedBootstrap)
  )
    fail('PDF_CONFIGURATION_CLOSURE_MISMATCH');
  const required = [
    'owned/extract_pdf.py',
    expectedBootstrap,
    'owned/profile.json',
    'owned/seccomp.bpf',
    ...nativeFiles,
    ...stdlibFiles.map((path) => 'python/stdlib/' + path),
    'python/stdlib/' + (python === '3.12' ? 'pathlib.py' : 'pathlib/__init__.py'),
    'notices/PYPDF_COMPLETE_EMBEDDED_NOTICES.txt',
  ];
  if (required.some((path) => !paths.has(path))) fail('PDF_CONFIGURATION_CLOSURE_MISMATCH');
  for (const expected of reader.files) {
    const actual = paths.get(expected.path);
    if (!actual || actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256)
      fail('PDF_CONFIGURATION_CLOSURE_MISMATCH');
  }
  const notice = paths.get('notices/PYPDF_COMPLETE_EMBEDDED_NOTICES.txt')!;
  if (notice.bytes !== reader.noticeBytes || notice.sha256 !== reader.noticeSha256)
    fail('PDF_CONFIGURATION_CLOSURE_MISMATCH');
}

/** Pure metadata consistency. The runtime adapter must also prove exact actual asset membership,
 * every file byte/mode and complete captured stdlib/native closure; this function reads no files. */
export function canonicalPdfParserConfiguration(
  value: unknown,
  sha256: Sha256,
): PdfParserConfigurationRecord {
  const input = record(value, topKeys);
  const reader = input.profileId === historicalReader.profileId ? historicalReader : currentReader;
  if (
    input.schemaVersion !== 1 ||
    input.kind !== 'pdf-parser-runtime-configuration' ||
    input.profileId !== reader.profileId ||
    input.extractorId !== PDF_PARSER_EXTRACTOR_ID ||
    input.extractorVersion !== reader.version ||
    input.representationProfile !== PDF_REPRESENTATION_PROFILE ||
    input.platform !== 'linux-x64' ||
    !['linux-bubblewrap-v1', 'linux-container-bubblewrap-v1'].includes(
      input.isolationProfile as string,
    )
  )
    fail();
  const python = record(input.python, ['implementation', 'version', 'abi']);
  const minor =
    typeof python.version === 'string'
      ? /^(3\.(?:12|13))\.(?:0|[1-9][0-9]{0,2})$/.exec(python.version)?.[1]
      : undefined;
  if (
    python.implementation !== 'cpython' ||
    !minor ||
    python.abi !== 'cpython-' + minor.replace('.', '') + '-x86_64-linux-gnu'
  )
    fail();
  const packageValue = record(input.package, ['name', 'version', 'wheelSha256', 'readerSha256']);
  if (
    packageValue.name !== 'pypdf' ||
    packageValue.version !== reader.version ||
    packageValue.wheelSha256 !== reader.wheelSha256 ||
    packageValue.readerSha256 !== reader.readerSha256
  )
    fail();
  const policy = record(input.policy, policyKeys);
  if (
    policyKeys.some(
      (key) => policy[key] !== PDF_PARSER_POLICY[key as keyof typeof PDF_PARSER_POLICY],
    )
  )
    fail();
  const closure = closureSnapshot(input.closure)
    .map((file) => closureFile(file, reader.files))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const isolationProfile = input.isolationProfile as PdfParserConfigurationV1['isolationProfile'];
  requiredClosure(closure, minor, reader, isolationProfile);
  const configuration: Readonly<PdfParserConfigurationV1> = Object.freeze({
    schemaVersion: 1,
    kind: 'pdf-parser-runtime-configuration',
    profileId: reader.profileId,
    extractorId: PDF_PARSER_EXTRACTOR_ID,
    extractorVersion: reader.version,
    representationProfile: PDF_REPRESENTATION_PROFILE,
    platform: 'linux-x64',
    python: Object.freeze({
      implementation: 'cpython',
      version: python.version as string,
      abi: python.abi as PdfParserConfigurationV1['python']['abi'],
    }),
    isolationProfile,
    package: Object.freeze({
      name: 'pypdf',
      version: reader.version,
      wheelSha256: reader.wheelSha256,
      readerSha256: reader.readerSha256,
    }),
    policy: PDF_PARSER_POLICY,
    closure: Object.freeze(closure),
  });
  const canonicalJson = JSON.stringify(configuration);
  const bytes = encoder.encode(canonicalJson);
  if (bytes.length > PDF_CONFIGURATION_MAX_BYTES) fail('PDF_CONFIGURATION_LIMIT_EXCEEDED');
  return Object.freeze({ configuration, canonicalJson, sha256: hash(bytes, sha256) });
}

export function parsePdfParserConfigurationBytes(
  bytes: Uint8Array,
  expectedSha256: string,
  sha256: Sha256,
): PdfParserConfigurationRecord {
  if (!(bytes instanceof Uint8Array)) fail();
  let byteLength: unknown;
  try {
    byteLength = typedArrayByteLengthDescriptor.get!.call(bytes);
  } catch {
    return fail();
  }
  if (typeof byteLength !== 'number') return fail();
  if (byteLength > PDF_CONFIGURATION_MAX_BYTES) fail('PDF_CONFIGURATION_LIMIT_EXCEEDED');
  // Bound intrinsic view bytes before allocation; ignore caller byteLength/buffer/iterator properties.
  const snapshot = new Uint8Array(bytes);
  if (!/^[a-f0-9]{64}$/.test(expectedSha256) || hash(snapshot, sha256) !== expectedSha256)
    fail('PDF_CONFIGURATION_HASH_MISMATCH');
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(snapshot));
  } catch {
    return fail();
  }
  const record = canonicalPdfParserConfiguration(value, sha256);
  const canonicalBytes = encoder.encode(record.canonicalJson);
  if (
    canonicalBytes.length !== snapshot.length ||
    canonicalBytes.some((byte, index) => byte !== snapshot[index])
  )
    fail('PDF_CONFIGURATION_NONCANONICAL');
  return record;
}
