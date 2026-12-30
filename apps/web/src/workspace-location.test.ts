import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allMattersLocation,
  assistantRunLocation,
  matterNoteLocation,
  matterLocation,
  myWorkLocation,
  readWorkspaceLocation,
  workspaceHref,
  taskLocation,
  tableLocation,
  libraryCriteriaLocation,
  libraryLocation,
  firmCriteriaLocation,
  firmLibraryLocation,
  retrievalLocation,
  retrievalPlanLocation,
  retrievalRunLocation,
  conversationLocation,
  conversationThreadLocation,
  conversationTurnLocation,
  conversationPlanLocation,
} from './workspace-location.ts';

const matter = '00000000-0000-4000-8000-000000000001';
const document = '00000000-0000-4000-8000-000000000002';
const review = '00000000-0000-4000-8000-000000000003';
const read = (path: string) => readWorkspaceLocation(new URL(path, 'https://legal.invalid'));
test('private conversation, exact turn and frozen context links round-trip separately from legacy questions', () => {
  for (const target of [
    conversationLocation(matter),
    conversationThreadLocation(matter, document),
    conversationTurnLocation(matter, document, review),
    conversationPlanLocation(matter, document, review),
  ])
    assert.deepEqual(read(workspaceHref(target)), target);
  assert.equal(
    workspaceHref(conversationTurnLocation(matter, document, review)),
    `/?matter=${matter}&view=assistant&mode=conversation&conversation=${document}&conversationTurn=${review}`,
  );
  assert.deepEqual(
    read(
      `/?matter=${matter}&view=assistant&mode=conversation&conversation=${document.toUpperCase()}`,
    ),
    conversationThreadLocation(matter, document),
  );
});
test('ambiguous or invalid conversation identities never select a different saved object', () => {
  for (const suffix of [
    `conversation=${document}&conversation=${review}`,
    `conversation=invalid`,
    `conversationTurn=${review}`,
    `conversation=${document}&conversationTurn=invalid`,
    `conversation=${document}&conversationPlan=invalid`,
    `conversation=${document}&conversationTurn=${review}&conversationTurn=${document}`,
    `conversation=${document}&conversationPlan=${review}&conversationPlan=${document}`,
    `conversation=${document}&conversationTurn=${review}&conversationPlan=${review}`,
    ...['run', 'note', 'retrievalRun', 'retrievalPlan'].map(
      (key) => `conversation=${document}&${key}=${review}`,
    ),
  ])
    assert.deepEqual(
      read(`/?matter=${matter}&view=assistant&mode=conversation&${suffix}`),
      conversationLocation(matter),
    );
  for (const suffix of [
    `conversation=${document}&run=${review}`,
    `mode=conversation&mode=conversation&conversation=${document}`,
    `mode=unknown&conversation=${document}`,
  ])
    assert.deepEqual(
      read(`/?matter=${matter}&view=assistant&${suffix}`),
      matterLocation(matter, 'assistant'),
    );
  assert.deepEqual(
    read(
      `/?matter=${matter}&view=assistant&mode=retrieval&retrievalRun=${review}&conversation=${document}`,
    ),
    retrievalLocation(matter),
  );
});
test('serialization refuses competing conversation, question, note and preview targets', () => {
  for (const incompatible of [
    { assistantRunId: review },
    { noteId: review },
    { retrievalRunId: review },
    { retrievalPlanId: review },
    { conversationTurnId: review, conversationPlanId: document },
    { conversationTurnId: 'invalid' },
  ])
    assert.equal(
      workspaceHref({ ...conversationThreadLocation(matter, document), ...incompatible }),
      workspaceHref(conversationLocation(matter)),
    );
  assert.equal(
    workspaceHref({ ...assistantRunLocation(matter, review), conversationId: document }),
    workspaceHref(matterLocation(matter, 'assistant')),
  );
});
test('firm criteria links preserve exact versions and reject ambiguous collection identities', () => {
  assert.deepEqual(read('/?view=library&scope=firm'), firmLibraryLocation);
  const exact = firmCriteriaLocation(document, 2);
  assert.equal(workspaceHref(exact), `/?view=library&scope=firm&item=${document}&version=2`);
  assert.deepEqual(read(workspaceHref(exact)), exact);
  for (const query of [
    `item=${document}`,
    `item=invalid&version=1`,
    `item=${document}&item=${review}&version=1`,
    `item=${document}&criteria=${review}&version=1`,
    ...['0', '31', '01', 'latest', '1&version=2'].map((v) => `item=${document}&version=${v}`),
  ])
    assert.deepEqual(read(`/?view=library&scope=firm&${query}`), firmLibraryLocation);
  assert.deepEqual(
    read(`/?view=library&item=${document}&criteria=${review}&version=1`),
    libraryLocation,
  );
  assert.deepEqual(
    read(`/?view=library&scope=firm&scope=firm&item=${document}&version=1`),
    libraryLocation,
  );
});
test('legacy matter URLs retain source and review meanings while root is the firm directory', () => {
  assert.deepEqual(read('/'), allMattersLocation);
  assert.deepEqual(read(`/?matter=${matter}`), matterLocation(matter, 'sources'));
  assert.deepEqual(read(`/?matter=${matter}&view=reviews`), matterLocation(matter, 'reviews'));
  assert.equal(workspaceHref(matterLocation(matter)), `/?matter=${matter}&view=overview`);
});

test('Library links pin an exact criteria version independently of matter navigation', () => {
  assert.deepEqual(read('/?view=library'), libraryLocation);
  const exact = libraryCriteriaLocation(document, 2);
  assert.equal(workspaceHref(exact), `/?view=library&criteria=${document}&version=2`);
  assert.deepEqual(read(workspaceHref(exact)), exact);
  assert.deepEqual(read(`/?matter=${matter}&view=library&criteria=${document}&version=2`), exact);
  for (const query of [
    `criteria=${document}`,
    `version=2`,
    `criteria=invalid&version=1`,
    `criteria=${document}&criteria=${review}&version=2`,
    ...['0', '31', '01', '2.0', '-1', 'latest', '1&version=2'].map(
      (value) => `criteria=${document}&version=${value}`,
    ),
  ])
    assert.deepEqual(read(`/?view=library&${query}`), libraryLocation);
  assert.equal(
    read(`/?matter=${matter}&view=reviews&criteria=${document}&version=2`).libraryCriteriaId,
    undefined,
  );
});
test('My work and exact matter tasks are addressable without changing old resource URLs', () => {
  assert.deepEqual(read('/?view=my-work'), myWorkLocation);
  assert.equal(workspaceHref(myWorkLocation), '/?view=my-work');
  assert.deepEqual(read(`/?matter=${matter}&view=tasks`), matterLocation(matter, 'tasks'));
  assert.deepEqual(read(workspaceHref(taskLocation(matter, review))), taskLocation(matter, review));
  assert.equal(
    workspaceHref(taskLocation(matter, review)),
    `/?matter=${matter}&view=tasks&task=${review}`,
  );
  assert.equal(read(`/?matter=${matter}&view=reviews&task=${review}`).taskId, null);
  assert.equal(read(`/?matter=${matter}&view=tasks&review=${review}`).reviewId, null);
  assert.equal(read(`/?matter=${matter}&view=tasks&task=${review}&task=${document}`).taskId, null);
  assert.equal(read(`/?view=my-work&task=${review}`).taskId, null);
});
test('exact source and review targets round-trip in their own matter working surface', () => {
  for (const target of [
    { ...matterLocation(matter, 'sources'), documentId: document },
    { ...matterLocation(matter, 'reviews'), reviewId: review },
  ])
    assert.deepEqual(read(workspaceHref(target)), target);
  assert.equal(
    workspaceHref({ ...matterLocation(matter, 'sources'), documentId: document }),
    `/?matter=${matter}&view=sources&document=${document}`,
  );
  assert.equal(
    read(`/?matter=${matter}&view=overview&document=${document}&review=${review}`).documentId,
    null,
  );
  assert.equal(read(`/?matter=${matter}&view=sources&review=${review}`).reviewId, null);
});
test('ambiguous or malformed URL identities cannot choose an unintended resource', () => {
  assert.equal(read(`/?matter=${matter}&matter=${review}`).matterId, null);
  assert.equal(read('/?matter=not-an-identity&view=reviews').matterId, null);
  assert.equal(read(`/?matter=${matter}&document=${document}&document=${review}`).documentId, null);
  assert.equal(
    read(`/?matter=${matter.toUpperCase()}&document=${document.toUpperCase()}`).documentId,
    document,
  );
  assert.equal(
    workspaceHref({ ...matterLocation(matter), matterId: null, documentId: document }),
    '/',
  );
});

test('review tables have exact links and ambiguous case/table identities select neither', () => {
  assert.deepEqual(
    read(workspaceHref(tableLocation(matter, document))),
    tableLocation(matter, document),
  );
  assert.equal(
    workspaceHref(tableLocation(matter, document)),
    `/?matter=${matter}&view=reviews&table=${document}`,
  );
  const ambiguous = read(`/?matter=${matter}&view=reviews&review=${review}&table=${document}`);
  assert.equal(ambiguous.reviewId, null);
  assert.equal(ambiguous.tableId, null);
  assert.equal(
    read(`/?matter=${matter}&view=reviews&table=${document}&table=${review}`).tableId,
    null,
  );
  assert.equal(read(`/?matter=${matter}&view=tasks&table=${document}`).tableId, null);
});

test('assistant links isolate exact requests and notes and reject ambiguous identities', () => {
  for (const target of [assistantRunLocation(matter, review), matterNoteLocation(matter, document)])
    assert.deepEqual(read(workspaceHref(target)), target);
  assert.deepEqual(read(`/?matter=${matter}&view=assistant`), matterLocation(matter, 'assistant'));
  for (const query of [
    `run=${review}&note=${document}`,
    `run=${review}&run=${document}`,
    `note=${document}&note=${review}`,
    'run=latest',
    'note=invalid',
  ])
    assert.deepEqual(
      read(`/?matter=${matter}&view=assistant&${query}`),
      matterLocation(matter, 'assistant'),
    );
  assert.equal(read(`/?matter=${matter}&view=reviews&run=${review}`).assistantRunId, undefined);
  assert.equal(read(`/?matter=${matter}&view=sources&note=${document}`).noteId, undefined);
  assert.equal(
    read(`/?matter=${matter}&view=assistant&view=reviews&run=${review}`).assistantRunId,
    undefined,
  );
  assert.equal(
    workspaceHref(matterNoteLocation(matter, document)),
    `/?matter=${matter}&view=assistant&note=${document}`,
  );
});

test('retrieval preview and request links preserve an explicit distinct Assistant identity', () => {
  for (const location of [
    retrievalLocation(matter),
    retrievalPlanLocation(matter, document),
    retrievalRunLocation(matter, review),
  ]) {
    assert.deepEqual(read(workspaceHref(location)), location);
  }
  assert.equal(
    workspaceHref(retrievalPlanLocation(matter, document)),
    `/?matter=${matter}&view=assistant&mode=retrieval&retrievalPlan=${document}`,
  );
  assert.equal(
    workspaceHref(retrievalRunLocation(matter, review)),
    `/?matter=${matter}&view=assistant&mode=retrieval&retrievalRun=${review}`,
  );
  assert.equal(
    read(`/?matter=${matter}&view=assistant&mode=retrieval&retrievalRun=${review.toUpperCase()}`)
      .retrievalRunId,
    review,
  );
  assert.equal(
    read(`/?matter=${matter}&view=assistant&mode=retrieval&retrievalPlan=${document.toUpperCase()}`)
      .retrievalPlanId,
    document,
  );
});
test('retrieval and manual resources cannot be selected by ambiguous or cross-mode URLs', () => {
  for (const suffix of [
    `retrievalRun=${review}&retrievalPlan=${document}`,
    `retrievalRun=${review}&retrievalRun=${document}`,
    `retrievalPlan=${document}&retrievalPlan=${review}`,
    `retrievalRun=${review}&run=${document}`,
    `retrievalPlan=${review}&note=${document}`,
    'retrievalRun=latest',
    'retrievalPlan=invalid',
  ])
    assert.deepEqual(
      read(`/?matter=${matter}&view=assistant&mode=retrieval&${suffix}`),
      retrievalLocation(matter),
    );
  for (const suffix of [
    `retrievalRun=${review}`,
    `retrievalPlan=${document}`,
    `run=${review}&retrievalPlan=${document}`,
    `note=${document}&retrievalRun=${review}`,
    `mode=retrieval&mode=retrieval&retrievalRun=${review}`,
    `mode=unsupported&run=${review}`,
  ])
    assert.deepEqual(
      read(`/?matter=${matter}&view=assistant&${suffix}`),
      matterLocation(matter, 'assistant'),
    );
  const other = read(`/?matter=${matter}&view=sources&mode=retrieval&retrievalRun=${review}`);
  assert.equal(other.assistantMode, undefined);
  assert.equal(other.retrievalRunId, undefined);
  assert.equal(
    workspaceHref({ ...retrievalRunLocation(matter, review), retrievalPlanId: document }),
    workspaceHref(retrievalLocation(matter)),
  );
  assert.equal(
    workspaceHref({ ...retrievalRunLocation(matter, review), assistantRunId: document }),
    workspaceHref(retrievalLocation(matter)),
  );
  assert.equal(
    workspaceHref({ ...assistantRunLocation(matter, review), retrievalPlanId: document }),
    workspaceHref(matterLocation(matter, 'assistant')),
  );
});
