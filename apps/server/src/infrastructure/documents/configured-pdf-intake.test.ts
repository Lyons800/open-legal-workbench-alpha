import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfiguredPdfIntake } from './configured-pdf-intake.js';

test('PDF intake configuration is opt-in and malformed configuration fails closed', async () => {
  const absent = await readConfiguredPdfIntake({});
  assert.equal(absent.intake, null);
  assert.deepEqual(absent.capability(), { available: false, reason: 'runtime-unconfigured' });
  const incomplete = await readConfiguredPdfIntake({ LEGAL_PDF_RUNTIME_DIRECTORY: 'relative' });
  assert.equal(incomplete.intake, null);
  assert.equal(incomplete.capability().available, false);
});
