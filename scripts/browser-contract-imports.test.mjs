import assert from 'node:assert/strict';
import test from 'node:test';
import { ESLint } from 'eslint';
import ts from 'typescript';

test('browser contract boundary rejects emitted compiler imports, including inline-only type syntax', async () => {
  const eslint = new ESLint();
  const filename = { filePath: 'apps/web/src/FidelityReviewForm.tsx' };
  const inline =
    "import { type DocumentDetail } from '@open-legal-workbench/contracts';\nexport type Probe = DocumentDetail;\n";
  const emitted = ts.transpileModule(inline, {
    compilerOptions: { module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
  }).outputText;
  assert.match(emitted, /import\s*\{\s*\}\s*from\s*['"]@open-legal-workbench\/contracts['"]/u);
  for (const source of [
    "import { FIDELITY_DIMENSIONS } from '@open-legal-workbench/contracts';\nexport const probe = FIDELITY_DIMENSIONS;\n",
    inline,
    "export { type DocumentDetail } from '@open-legal-workbench/contracts';\n",
    "export * from '@open-legal-workbench/contracts';\n",
    "export const probe = import('@open-legal-workbench/contracts');\n",
  ]) {
    const result = await eslint.lintText(source, filename);
    assert.ok(
      result.some((file) =>
        file.messages.some((message) => message.ruleId === 'no-restricted-syntax'),
      ),
    );
  }
  for (const source of [
    "import type { DocumentDetail } from '@open-legal-workbench/contracts';\nexport type Probe = DocumentDetail;\n",
    "export type { DocumentDetail } from '@open-legal-workbench/contracts';\n",
    "import { FIDELITY_DIMENSIONS } from '@open-legal-workbench/contracts/browser';\nexport const probe = FIDELITY_DIMENSIONS;\n",
  ]) {
    const result = await eslint.lintText(source, filename);
    assert.equal(
      result.reduce((count, file) => count + file.errorCount, 0),
      0,
    );
  }
});
