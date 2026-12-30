import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonicalSha } from '../protocol.mjs';
import {
  CHECKS,
  createRecord,
  createSheet,
  makePacket,
  makePair,
  summarize,
  validatePacket,
  validateRecord,
  validateSheet,
} from './protocol.mjs';

const digest = (value) => canonicalSha(value);
export function fixture(
  bytes = Buffer.from('owned synthetic bytes'),
  features = ['plain'],
  storyParts = ['/word/document.xml'],
) {
  const pair = makePair({
    caseId: '01-plain-notice',
    fixtureId: '01-plain',
    features,
    storyParts,
    binding: {
      source: {
        originalVersionId: '11111111-1111-5111-8111-111111111111',
        originalSha256: digest('source'),
        originalByteLength: bytes.length,
      },
      profile: { engine: { sourceCommit: 'owned-test' }, configurationSha256: digest('profile') },
      requestSha256: digest('request'),
      operationSha256: digest('operation'),
      operationId: '22222222-2222-5222-8222-222222222222',
      proposalVersionId: '33333333-3333-5333-8333-333333333333',
    },
    finalSha256: digest('candidate'),
    finalByteLength: bytes.length,
    rawSha256: digest('raw'),
    receiptSha256: digest('receipt'),
    auditSha256: digest('audit'),
  });
  const packet = makePacket({
    corpusSha256: digest('corpus'),
    reportSha256: digest('report'),
    totalPrepared: 1,
    pairs: [pair],
  });
  const sheet = createSheet(packet, pair);
  sheet.reviewer = { name: 'Owned reviewer', role: 'Test reviewer' };
  sheet.observedAt = '2026-10-29T12:00:00Z';
  Object.assign(sheet.environment, {
    wordVersion: '16.test',
    wordBuild: 'owned-build',
    osVersion: 'owned-macOS',
    architecture: 'arm64',
    locale: 'en-IE',
    fontObservations: 'Owned test font check.',
  });
  sheet.checks = Object.fromEntries(CHECKS.map((check) => [check, 'pass']));
  sheet.reviewFilters = 'all-reviewers-and-comments';
  for (const [file, pageCount] of [
    ['original', 2],
    ['candidate', 3],
    ['roundtrip', 3],
  ]) {
    sheet.coverage[file] = {
      pageCount,
      reviewedPages: Array.from({ length: pageCount }, (_, index) => index + 1),
    };
    sheet.coverage.prompts[file] = { kind: 'none', details: '' };
  }
  for (const row of [...sheet.coverage.stories, ...sheet.coverage.features]) {
    row.status = 'pass';
    row.notes = 'Inspected completely in the recorded native environment.';
  }
  sheet.disposition = 'observed-no-issue';
  sheet.notes =
    'Every page and listed story and feature inspected, including intended edit reflow.';
  sheet.roundTripFile = 'working/roundtrip.docx';
  sheet.evidenceFiles = ['evidence/layout.png'];
  const audit = {
    schemaVersion: 1,
    status: 'audited',
    candidateSha256: pair.finalSha256,
    candidateByteLength: pair.finalByteLength,
    roundtripSha256: pair.finalSha256,
    roundtripByteLength: pair.finalByteLength,
    safePackageValid: true,
    partChanges: { added: [], removed: [], changed: [] },
    storyParts: pair.requiredStories,
    storyTextEqual: true,
    mainTextEqual: true,
    reviewInventoryEqual: true,
    binaryPartsEqual: true,
    relationshipChanges: [],
    requiredInventoriesEqual: true,
    wordAcceptance: false,
    openXmlSchemaValidated: false,
  };
  const evidence = [
    { file: sheet.evidenceFiles[0], sha256: digest('png'), byteLength: 100, type: 'png' },
  ];
  const recordArgs = {
    sheet,
    packet,
    evidence,
    roundtripAudit: audit,
    auditImplementationSha256: digest('implementation'),
    recordedAt: '2026-10-29T12:01:00Z',
  };
  return { pair, packet, sheet, audit, evidence, recordArgs };
}

test('native Word templates start pending and cannot inherit normalized-text or other-platform acceptance', () => {
  const { packet, pair } = fixture();
  const sheet = createSheet(packet, pair);
  assert.equal(sheet.disposition, 'not-run');
  assert.ok(Object.values(sheet.checks).every((value) => value === 'not-run'));
  assert.equal(sheet.reviewFilters, 'not-run');
  assert.deepEqual(sheet.coverage.original, { pageCount: 0, reviewedPages: [] });
  assert.deepEqual(sheet.coverage.stories, [
    { part: '/word/document.xml', status: 'not-run', notes: '' },
  ]);
  assert.equal(sheet.coverage.fieldUpdateCopy, 'not-applicable');
  assert.throws(() => validateSheet(sheet, packet));
  const result = summarize(packet, []);
  assert.equal(result.nativeObservationStatus, 'incomplete');
  assert.equal(result.platforms.macos.cases[0].status, 'not-run');
  assert.equal(result.platforms.windows.status, 'not-run');
  assert.equal(result.platforms.web.status, 'not-run');
  assert.equal(result.artifactApproved, false);
  assert.throws(() => makePacket({ ...packet, platform: 'web' }));
});

test('positive coverage requires every page, actual story and feature, prompts, filters and substantive notes', () => {
  const { packet, sheet } = fixture(
    undefined,
    ['plain', 'tables'],
    ['/word/document.xml', '/word/header1.xml'],
  );
  assert.doesNotThrow(() => validateSheet(sheet, packet));
  assert.notEqual(sheet.coverage.original.pageCount, sheet.coverage.candidate.pageCount);
  for (const [label, change] of [
    [
      'uninspected page',
      (value) => {
        value.coverage.candidate.reviewedPages = [1, 3];
      },
    ],
    [
      'uninspected original',
      (value) => {
        value.coverage.original = { pageCount: 0, reviewedPages: [] };
      },
    ],
    [
      'uninspected roundtrip',
      (value) => {
        value.coverage.roundtrip.reviewedPages = [];
      },
    ],
    [
      'uninspected story',
      (value) => {
        value.coverage.stories[1] = { part: '/word/header1.xml', status: 'not-run', notes: '' };
      },
    ],
    [
      'uninspected feature',
      (value) => {
        value.coverage.features[1] = { feature: 'tables', status: 'not-run', notes: '' };
      },
    ],
    [
      'repair prompt',
      (value) => {
        value.coverage.prompts.candidate = { kind: 'repair', details: 'Word offered repair.' };
      },
    ],
    [
      'unknown prompt',
      (value) => {
        value.coverage.prompts.roundtrip = { kind: 'other', details: 'Unexplained dialog.' };
      },
    ],
    [
      'unrecorded prompts',
      (value) => {
        value.coverage.prompts.original = { kind: 'not-run', details: '' };
      },
    ],
    [
      'limited review filters',
      (value) => {
        value.reviewFilters = 'limited';
      },
    ],
    [
      'unrecorded review filters',
      (value) => {
        value.reviewFilters = 'not-run';
      },
    ],
    [
      'blank overall notes',
      (value) => {
        value.notes = ' ';
      },
    ],
  ]) {
    const changed = globalThis.structuredClone(sheet);
    change(changed);
    assert.throws(() => validateSheet(changed, packet), undefined, label);
    changed.disposition = 'needs-attention';
    changed.notes = 'Incomplete observation retained for follow-up: ' + label;
    assert.doesNotThrow(() => validateSheet(changed, packet), label);
  }
  const banner = globalThis.structuredClone(sheet);
  banner.coverage.prompts.original = {
    kind: 'provenance-policy',
    details: 'Provenance banner observed; normal local opening and save remained available.',
  };
  assert.doesNotThrow(() => validateSheet(banner, packet));
});

test('coverage cannot omit or retarget bound stories/features or invent duplicate and out-of-range pages', () => {
  const { packet, sheet } = fixture();
  for (const change of [
    (value) => {
      value.coverage.stories = [];
    },
    (value) => {
      value.coverage.stories[0].part = '/word/header1.xml';
    },
    (value) => {
      value.coverage.features = [];
    },
    (value) => {
      value.coverage.features[0].feature = 'fields';
    },
    (value) => {
      value.coverage.original.reviewedPages = [1, 1];
    },
    (value) => {
      value.coverage.original.reviewedPages = [0, 1];
    },
    (value) => {
      value.coverage.original.reviewedPages = [1, 3];
    },
    (value) => {
      value.coverage.original.pageCount = 1.5;
    },
    (value) => {
      value.coverage.original.pageCount = 10_001;
    },
    (value) => {
      value.coverage.stories[0].notes = '';
    },
    (value) => {
      value.coverage.prompts.candidate = { kind: 'provenance-policy', details: '' };
    },
    (value) => {
      value.coverage.fieldUpdateCopy = 'performed';
    },
  ]) {
    const changed = globalThis.structuredClone(sheet);
    changed.disposition = 'needs-attention';
    change(changed);
    assert.throws(() => validateSheet(changed, packet));
  }
});

test('required stories are a bound, safe, unique ordered inventory of actual Word parts', () => {
  for (const stories of [
    [],
    ['/word/header1.xml'],
    ['/word/document.xml', '/word/document.xml'],
    ['/word/header1.xml', '/word/document.xml'],
    ['/word/../document.xml', '/word/document.xml'],
    ['/word/document.xml', '/word/header1.xml?query'],
    ['/other/document.xml', '/word/document.xml'],
  ])
    assert.throws(() => fixture(undefined, ['plain'], stories));
  const { packet } = fixture();
  const changed = globalThis.structuredClone(packet);
  changed.pairs[0].requiredStories.push('/word/header1.xml');
  assert.throws(() => validatePacket(changed));
});

test('field and combined features remain attention-only until a separate field-update-copy protocol exists', () => {
  for (const feature of ['fields', 'complex-fields', 'combined']) {
    const { packet, sheet, pair, recordArgs } = fixture(undefined, ['plain', feature]);
    assert.equal(createSheet(packet, pair).coverage.fieldUpdateCopy, 'not-run');
    assert.throws(() => validateSheet(sheet, packet));
    sheet.coverage.fieldUpdateCopy = 'not-applicable';
    assert.throws(() => validateSheet(sheet, packet));
    sheet.disposition = 'needs-attention';
    sheet.coverage.fieldUpdateCopy = 'not-run';
    sheet.notes = 'Separate field update copy and coverage are not implemented.';
    assert.doesNotThrow(() => validateSheet(sheet, packet));
    assert.equal(
      summarize(packet, [createRecord(recordArgs)]).nativeObservationStatus,
      'incomplete',
    );
  }
});

test('exact pair/version/platform bindings reject altered packets, unknown fields and stale observation sheets', () => {
  const { packet, sheet } = fixture();
  assert.doesNotThrow(() => validateSheet(sheet, packet));
  for (const change of [
    (value) => {
      value.platform = 'windows';
    },
    (value) => {
      value.pairSha256 = digest('other-version');
    },
    (value) => {
      value.packetSha256 = digest('other-packet');
    },
    (value) => {
      value.approved = true;
    },
    (value) => {
      value.observedAt = '2026-02-30T12:00:00Z';
    },
    (value) => {
      value.reviewer.name = '\ud800';
    },
    (value) => {
      value.roundTripFile = 'working/../../candidate.docx';
    },
    (value) => {
      value.evidenceFiles = ['cases/source.docx'];
    },
  ]) {
    const changed = globalThis.structuredClone(sheet);
    change(changed);
    assert.throws(() => validateSheet(changed, packet));
  }
  const changed = globalThis.structuredClone(packet);
  changed.pairs[0].proposalVersionId = '44444444-4444-5444-8444-444444444444';
  assert.throws(() => validatePacket(changed));
});

test('positive human observations require every native check, evidence and an independently audited distinct round-trip copy', () => {
  const { packet, sheet, recordArgs } = fixture();
  for (const change of [
    (value) => {
      value.checks.normalOpen = 'needs-attention';
    },
    (value) => {
      value.checks.otherStories = 'not-run';
    },
    (value) => {
      value.evidenceFiles = [];
    },
    (value) => {
      value.roundTripFile = null;
    },
    (value) => {
      value.environment.fieldPolicy = 'updated-separate-copy';
    },
  ]) {
    const changed = globalThis.structuredClone(sheet);
    change(changed);
    assert.throws(() => validateSheet(changed, packet));
  }
  const result = createRecord(recordArgs);
  validateRecord(result, packet);
  assert.equal(result.wordExecutionVerified, false);
  assert.equal(result.identityVerified, false);
  assert.equal(result.artifactApproved, false);
  assert.equal(summarize(packet, [result]).nativeObservationStatus, 'human-observations-complete');
  const altered = globalThis.structuredClone(recordArgs);
  altered.roundtripAudit.candidateSha256 = digest('different-bytes');
  assert.throws(() => createRecord(altered));
  const retargetedStories = globalThis.structuredClone(recordArgs);
  retargetedStories.roundtripAudit.storyParts = ['/word/document.xml', '/word/header1.xml'];
  assert.throws(() => createRecord(retargetedStories));
});

test('unchanged text does not waive Word style, numbering, protection or namespace differences', () => {
  const { recordArgs } = fixture();
  for (const part of [
    'word/styles.xml',
    'word/numbering.xml',
    'word/settings.xml',
    'word/document.xml',
  ]) {
    const changed = globalThis.structuredClone(recordArgs);
    changed.roundtripAudit.partChanges.changed = [
      {
        part,
        kind: 'canonical-xml',
        candidateSha256: digest('before'),
        roundtripSha256: digest('after'),
      },
    ];
    assert.equal(changed.roundtripAudit.requiredInventoriesEqual, true);
    assert.throws(() => createRecord(changed));
    changed.sheet.disposition = 'needs-attention';
    changed.sheet.notes = 'The independent audit found unexplained XML differences.';
    assert.equal(createRecord(changed).sheet.disposition, 'needs-attention');
  }
  const changed = globalThis.structuredClone(recordArgs);
  changed.roundtripAudit.requiredInventoriesEqual = false;
  assert.throws(() => createRecord(changed));
});

test('append-only attention cannot be erased by a later positive and subset packets cannot imply corpus acceptance', () => {
  const { recordArgs, packet } = fixture();
  const positive = createRecord(recordArgs);
  const attentionArgs = globalThis.structuredClone(recordArgs);
  attentionArgs.sheet.observationId = '44444444-4444-5444-8444-444444444444';
  attentionArgs.sheet.disposition = 'needs-attention';
  attentionArgs.sheet.notes = 'A repair prompt requires follow-up.';
  attentionArgs.sheet.checks.normalOpen = 'needs-attention';
  const attention = createRecord(attentionArgs);
  const result = summarize(packet, [attention, positive]);
  assert.equal(result.nativeObservationStatus, 'incomplete');
  assert.equal(result.platforms.macos.cases[0].status, 'needs-attention');
  assert.throws(() => summarize(packet, [positive, positive]));
  const subset = makePacket({ ...packet, totalPrepared: 2, corpusCaseCount: 3 });
  assert.equal(summarize(subset, []).nativeObservationStatus, 'incomplete');
  assert.equal(summarize(subset, []).corpusCaseCount, 3);
  assert.equal(summarize(subset, []).broaderDocxAcceptance, 'blocked');
  const changed = globalThis.structuredClone(positive);
  changed.artifactApproved = true;
  assert.throws(() => validateRecord(changed, packet));
});
