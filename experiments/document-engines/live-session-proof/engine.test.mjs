import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareControls } from './controls.mjs';
import { loadBuiltEngine } from './runtime.mjs';
import { exerciseRepeatedTarget, inspectLiveBindings } from './proof.mjs';

const controls = prepareControls();
const { engine } = await loadBuiltEngine();
for (const control of controls) {
  test(`compiled WASM maps exact source paths without changing ${control.fixture.id}`, () => {
    const result = inspectLiveBindings(engine, control);
    assert.equal(
      result.resolvedBindings,
      control.projection.anchors.length - (control.fixture.id === '43-repeated-stories' ? 1 : 0),
    );
  });
}
for (const control of controls.slice(0, 2)) {
  test(`compiled WASM changes only the structurally bound second target in ${control.fixture.id}`, () => {
    assert.equal(exerciseRepeatedTarget(engine, control).secondTargetOnlyChanged, true);
  });
}
test('compiled wrapper rejects invalid versions and an unprepared or disposed session', () => {
  const session = engine.openDocxSession(controls[0].bytes, { captureInitialProjection: false });
  assert.throws(() => session.getStructuralParagraphs(0), /structural_index_not_ready/);
  session.project();
  assert.ok(session.getStructuralParagraphs(0).paragraphs.length > 0);
  for (const version of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => session.getStructuralParagraphs(version), RangeError);
  }
  session.close();
  assert.throws(() => session.getStructuralParagraphs(0));
});
