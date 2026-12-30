/** Test-only original fixture runtime. Never imported by a shipped command or service. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import {
  createSourceFile,
  isCallExpression,
  isExportDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isImportDeclaration,
  isStringLiteral,
  isTypeAliasDeclaration,
  isVariableStatement,
  type Node,
  ModuleKind,
  ScriptTarget,
  SyntaxKind,
  transpileModule,
} from 'typescript';
import { projectRoot, sha256 } from './release-recovery.js';

const execute = promisify(execFile);
const fixturePath = 'apps/server/src/infrastructure/postgres/release-recovery.integration.test.ts';
const hashes = {
  14: 'edb4714b11308d409680b5392e907daaeb8b1908',
  15: '6b9b4d78416e4b48b0e38be8a2d3d2360d4b6437',
  16: '147abe28b328460f18d6143c8f03bd98cbdcd8f6',
  17: 'c05e0a6b76c1ad70a9781641e60961b26ec718c2',
  18: '318f2b8d4e1efc2c9183505c085ec6b1feb7942c',
  19: 'eedc9bc909ad6b153871a1e05710a1097ebf43e5',
  20: '4439f26e15a4a3d835ae330d0c8489d132d0e964',
  21: 'cc1894ab6cac21705265661a4200ed8819091ae4',
  22: '5b2abf71beda6c45a2312001ca83cd874ad4065e',
  23: 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f',
  24: '88fc41c65252be0115edf61d4fb6790c650d0603',
} as const;

/** Only named fixture declarations are selected: historical test registration never executes. */
export function deriveHistoricalFixture(name: string, source: string): string {
  const ast = createSourceFile(name, source, ScriptTarget.Latest, true);
  if (name === fixturePath) {
    const functions = ast.statements.filter(
      (statement) =>
        isFunctionDeclaration(statement) &&
        ['fixture', 'verifyFixture'].includes(statement.name?.text ?? ''),
    );
    assert.deepEqual(
      functions
        .map((statement) => (isFunctionDeclaration(statement) ? statement.name?.text : undefined))
        .sort(),
      ['fixture', 'verifyFixture'],
    );
    const constants = ast.statements.filter(
      (statement) =>
        isVariableStatement(statement) &&
        statement.declarationList.declarations.every(
          (declaration) =>
            isIdentifier(declaration.name) &&
            ['operator', 'issuer'].includes(declaration.name.text) &&
            declaration.initializer &&
            isStringLiteral(declaration.initializer),
        ),
    );
    assert.equal(constants.length, 2);
    assert.deepEqual(
      constants
        .flatMap((statement) =>
          isVariableStatement(statement)
            ? statement.declarationList.declarations.map((declaration) =>
                declaration.name.getText(ast),
              )
            : [],
        )
        .sort(),
      ['issuer', 'operator'],
    );
    const selected = ast.statements.filter(
      (statement) =>
        isImportDeclaration(statement) ||
        functions.includes(statement) ||
        constants.includes(statement) ||
        (isTypeAliasDeclaration(statement) && statement.name.text === 'Fixture'),
    );
    return (
      selected.map((statement) => statement.getFullText(ast)).join('\n') +
      '\nexport { fixture, verifyFixture };\n'
    );
  }
  if (name === 'apps/server/src/test-support/release-recovery.ts') {
    const selected = ast.statements.filter(
      (statement) =>
        (isImportDeclaration(statement) &&
          isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text === 'node:crypto') ||
        (isVariableStatement(statement) &&
          statement.declarationList.declarations.length === 1 &&
          statement.declarationList.declarations[0]!.name.getText(ast) === 'sha256'),
    );
    assert.equal(selected.length, 2);
    return selected.map((statement) => statement.getFullText(ast)).join('\n');
  }
  return source;
}

// Only development tooling and script entries changed in this reviewed lock refresh.
// Verify the historical files against their original manifest AND pin the current
// environment independently. Recheck the runtime graph before changing any digest.
const recoveryTooling: Readonly<Record<string, string>> = {
  'package.json': '3ee3a2f3484c27502f4ccbf02173e45d81be71636bc99d72100e5793ce241bca',
  'pnpm-lock.yaml': 'a576fdb7fd20d3771466d7ad727c90b59ac344ece490d6f1c5a46d7fcb524b63',
  'pnpm-workspace.yaml': 'b563949394977b40806b08beb7f747d84c592d82d46e8fe10ce03399f59eb1be',
};

/** Exact historical own sources/assets, privately transpiled against locked unchanged dependencies.
 * The manifest is a closed static import graph, not a fallback to today's repositories. */
export async function baselineFixtureRuntime(
  privateDirectory: string,
  schema: 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24,
) {
  const manifest = JSON.parse(
    await readFile(
      join(projectRoot, `scripts/self-host-recovery-schema${schema}-baseline.json`),
      'utf8',
    ),
  ) as {
    commit: string;
    schema: number;
    fixtureRuntimeFiles: Record<string, string>;
    fixtureAssets: Record<string, string>;
    fixtureBareImports: string[];
    fixtureContractFiles?: Record<string, string>;
    fixtureDependencyPins?: Record<string, string>;
  };
  assert.equal(manifest.commit, hashes[schema]);
  assert.equal(manifest.schema, schema);
  assert.equal(
    Object.keys(manifest.fixtureRuntimeFiles).length,
    schema === 14
      ? 74
      : schema === 15
        ? 80
        : schema === 16
          ? 82
          : schema === 17
            ? 85
            : schema === 18
              ? 92
              : schema === 19
                ? 96
                : schema === 20
                  ? 98
                  : schema === 21
                    ? 103
                    : schema === 22
                      ? 111
                      : schema === 23
                        ? 115
                        : 120,
  );
  assert.equal(
    Object.keys(manifest.fixtureAssets).length,
    schema === 24 ? 6 : schema === 23 ? 5 : 4,
  );
  const root = join(privateDirectory, `schema${schema}-complete-fixture-runtime`);
  await mkdir(root, { mode: 0o700 });
  await writeFile(join(root, 'package.json'), '{"type":"module"}\n', { mode: 0o600 });
  if (schema === 24) await materializeSchema24Contracts(root, manifest);
  else if (schema === 23) await materializeSchema23Contracts(root, manifest);
  else await symlink(join(projectRoot, 'node_modules'), join(root, 'node_modules'), 'dir');
  const bareImports = new Set<string>();
  const referenced = new Set([
    fixturePath,
    'apps/server/src/test-support/governed-library-recovery.ts',
  ]);
  if (schema >= 15) {
    referenced.add('apps/server/src/infrastructure/postgres/table-assistance-repository.ts');
    referenced.add('apps/server/src/infrastructure/models/table-assistance.ts');
  }
  if (schema >= 17) referenced.add('apps/server/src/test-support/table-assistance-batch.ts');
  if (schema >= 18) {
    referenced.add('apps/server/src/infrastructure/postgres/matter-assistant-repository.ts');
    referenced.add('apps/server/src/infrastructure/models/matter-assistant.ts');
  }
  if (schema >= 19)
    referenced.add('apps/server/src/infrastructure/postgres/source-search-repository.ts');
  if (schema >= 20) referenced.add('apps/server/src/infrastructure/postgres/matter-notes.ts');
  if (schema >= 21) {
    referenced.add('apps/server/src/infrastructure/postgres/matter-retrieval-repository.ts');
    referenced.add('apps/server/src/application/matter-retrieval.ts');
  }
  if (schema >= 22) {
    referenced.add('apps/server/src/infrastructure/postgres/matter-conversation-repository.ts');
    referenced.add('apps/server/src/application/matter-conversations.ts');
    referenced.add('apps/server/src/test-support/matter-conversation-recovery.ts');
  }
  if (schema === 23) {
    referenced.add('apps/server/src/infrastructure/postgres/matter-conversation-notes.ts');
    referenced.add('apps/server/src/application/matter-conversation-notes.ts');
    referenced.add('apps/server/src/test-support/matter-conversation-note-recovery.ts');
  }
  if (schema === 24) {
    referenced.add('apps/server/src/infrastructure/postgres/matter-conversation-notes.ts');
    referenced.add('apps/server/src/application/matter-conversation-notes.ts');
    referenced.add('apps/server/src/test-support/matter-conversation-note-recovery.ts');
    referenced.add('apps/server/src/infrastructure/postgres/pdf-page-evidence-repository.ts');
    referenced.add('apps/server/src/test-support/pdf-page-evidence-recovery.ts');
    referenced.add('apps/server/src/test-support/pdf-parser-configuration.ts');
  }
  let totalBytes = 0;
  for (const [name, digest] of Object.entries(manifest.fixtureRuntimeFiles)) {
    assert.match(name, /^apps\/server\/src\/[a-z][a-z./-]*\.ts$/);
    assert.ok(!name.includes('..'));
    assert.match(digest, /^[a-f0-9]{64}$/);
    const historical = await execute('git', ['show', `${manifest.commit}:${name}`], {
      cwd: projectRoot,
      maxBuffer: 256 * 1024,
      timeout: 10_000,
    });
    const source: string = historical.stdout;
    totalBytes += Buffer.byteLength(source);
    assert.ok(totalBytes < 2 * 1024 * 1024);
    assert.equal(sha256(source), digest, 'Pinned original fixture source differs');
    const compiled = transpileModule(deriveHistoricalFixture(name, source), {
      compilerOptions: { target: ScriptTarget.ES2024, module: ModuleKind.ESNext },
      reportDiagnostics: true,
    });
    assert.equal(compiled.diagnostics?.length ?? 0, 0);
    const ast = createSourceFile(name, compiled.outputText, ScriptTarget.Latest, true);
    const inspect = (node: Node): void => {
      assert.ok(
        !(isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword),
        'No computed historical imports',
      );
      node.forEachChild(inspect);
    };
    ast.forEachChild(inspect);
    for (const statement of ast.statements) {
      if (
        !(isImportDeclaration(statement) || isExportDeclaration(statement)) ||
        !statement.moduleSpecifier
      )
        continue;
      assert.ok(isStringLiteral(statement.moduleSpecifier));
      const specifier = statement.moduleSpecifier.text;
      if (specifier.startsWith('.')) {
        const dependency = posix.normalize(
          posix.join(posix.dirname(name), specifier.replace(/\.js$/, '.ts')),
        );
        assert.ok(
          Object.hasOwn(manifest.fixtureRuntimeFiles, dependency),
          'Historical dependency outside pinned closure',
        );
        referenced.add(dependency);
      } else {
        assert.ok(
          manifest.fixtureBareImports.includes(specifier),
          'Unexpected historical bare import',
        );
        bareImports.add(specifier);
      }
    }
    const destination = join(root, name.replace('/src/', '/dist/').replace(/\.ts$/, '.js'));
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await writeFile(destination, compiled.outputText, { mode: 0o600 });
  }
  assert.deepEqual([...referenced].sort(), Object.keys(manifest.fixtureRuntimeFiles).sort());
  assert.deepEqual([...bareImports].sort(), manifest.fixtureBareImports);
  for (const [name, digest] of Object.entries(manifest.fixtureAssets)) {
    assert.ok(
      [
        'experiments/document-engines/fixtures/01-plain.docx',
        'services/documents/extract.py',
        'services/documents/inspect_binding.py',
        'services/documents/isolated_bootstrap.py',
      ].includes(name) ||
        (schema === 23 && name === 'scripts/self-host-matter-conversation-notes.mjs') ||
        (schema === 24 &&
          [
            'scripts/self-host-matter-conversation-notes.mjs',
            'scripts/self-host-pdf-page-evidence.mjs',
          ].includes(name)),
    );
    const historicalAsset: { stdout: Buffer; stderr: Buffer } = await execute(
      'git',
      ['show', `${manifest.commit}:${name}`],
      {
        cwd: projectRoot,
        maxBuffer: 512 * 1024,
        timeout: 10_000,
        encoding: 'buffer',
      },
    );
    assert.equal(sha256(historicalAsset.stdout), digest);
    const destination = join(root, name);
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await writeFile(destination, historicalAsset.stdout, { mode: 0o600 });
  }
  const load = (name: string) =>
    import(pathToFileURL(join(root, name)).href) as Promise<Record<string, unknown>>;
  return {
    directory: root,
    fixtures: await load(fixturePath.replace('/src/', '/dist/').replace(/\.ts$/, '.js')),
    library: await load('apps/server/dist/test-support/governed-library-recovery.js'),
  };
}

/** Only schema23 receives its original contracts, not today's package alias. Historical14–22 stay fixed. */
async function materializeSchema23Contracts(
  root: string,
  manifest: {
    readonly commit: string;
    readonly fixtureContractFiles?: Record<string, string>;
    readonly fixtureDependencyPins?: Record<string, string>;
  },
): Promise<void> {
  assert.equal(manifest.commit, hashes[23]);
  assert.ok(manifest.fixtureContractFiles);
  assert.ok(manifest.fixtureDependencyPins);
  assert.equal(Object.keys(manifest.fixtureContractFiles).length, 30);
  assert.deepEqual(Object.keys(manifest.fixtureDependencyPins).sort(), [
    '.node-version',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
  ]);
  for (const [name, digest] of Object.entries(manifest.fixtureDependencyPins)) {
    const original: { stdout: string; stderr: string } = await execute(
      'git',
      ['show', manifest.commit + ':' + name],
      {
        cwd: projectRoot,
        maxBuffer: 2 * 1024 * 1024,
        timeout: 10_000,
      },
    );
    assert.equal(sha256(original.stdout), digest);
    assert.equal(
      sha256(await readFile(join(projectRoot, name))),
      recoveryTooling[name] ?? digest,
      'Original23 locked thirdparty dependencies/toolchain differ',
    );
  }
  const contractFiles = manifest.fixtureContractFiles;
  for (const [name, digest] of Object.entries(contractFiles)) {
    assert.match(name, /^packages\/contracts\/(?:package\.json|src\/[a-z-]+\.ts)$/u);
    const original: { stdout: string; stderr: string } = await execute(
      'git',
      ['show', manifest.commit + ':' + name],
      {
        cwd: projectRoot,
        maxBuffer: 256 * 1024,
        timeout: 10_000,
      },
    );
    assert.equal(sha256(original.stdout), digest);
    const destination = join(root, name.replace('/src/', '/dist/').replace(/\.ts$/u, '.js'));
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    if (name.endsWith('.json')) {
      await writeFile(destination, original.stdout, { mode: 0o600 });
      continue;
    }
    const compiled = transpileModule(original.stdout, {
      compilerOptions: { target: ScriptTarget.ES2024, module: ModuleKind.ESNext },
      reportDiagnostics: true,
    });
    assert.equal(compiled.diagnostics?.length ?? 0, 0);
    const ast = createSourceFile(name, compiled.outputText, ScriptTarget.Latest, true);
    const inspect = (node: Node): void => {
      assert.ok(!(isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword));
      node.forEachChild(inspect);
    };
    ast.forEachChild(inspect);
    for (const statement of ast.statements) {
      if (
        !(isImportDeclaration(statement) || isExportDeclaration(statement)) ||
        !statement.moduleSpecifier
      )
        continue;
      assert.ok(isStringLiteral(statement.moduleSpecifier));
      const specifier = statement.moduleSpecifier.text;
      if (specifier.startsWith('.')) {
        const dependency = posix.normalize(
          posix.join(posix.dirname(name), specifier.replace(/\.js$/u, '.ts')),
        );
        assert.ok(
          Object.hasOwn(contractFiles, dependency),
          'Original23 contract dependency outside snapshot',
        );
      } else {
        assert.ok(
          ['@sinclair/typebox', 'ajv', 'ajv-formats'].some(
            (dependency) => specifier === dependency || specifier.startsWith(dependency + '/'),
          ),
          'Unexpected historical contracts dependency',
        );
      }
    }
    await writeFile(destination, compiled.outputText, { mode: 0o600 });
  }
  const packageRoot = join(root, 'packages/contracts');
  const declaration = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')) as {
    name: string;
    dependencies: Record<string, string>;
  };
  assert.equal(declaration.name, '@open-legal-workbench/contracts');
  assert.deepEqual(declaration.dependencies, {
    '@sinclair/typebox': '0.34.52',
    ajv: '8.20.0',
    'ajv-formats': '3.0.1',
  });
  await mkdir(join(packageRoot, 'node_modules'), { recursive: true, mode: 0o700 });
  for (const [name, version] of Object.entries(declaration.dependencies)) {
    const dependency = await realpath(join(projectRoot, 'packages/contracts/node_modules', name));
    const installed = JSON.parse(await readFile(join(dependency, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
    };
    assert.equal(installed.name, name);
    assert.equal(installed.version, version);
    const link = join(packageRoot, 'node_modules', name);
    await mkdir(dirname(link), { recursive: true, mode: 0o700 });
    await symlink(dependency, link, 'dir');
  }
  await mkdir(join(root, 'node_modules/@open-legal-workbench'), { recursive: true, mode: 0o700 });
  await symlink(packageRoot, join(root, 'node_modules/@open-legal-workbench/contracts'), 'dir');
}

/** Schema24 separately freezes the verified storage owner and original contracts; older branches remain unchanged. */
async function materializeSchema24Contracts(
  root: string,
  manifest: {
    readonly commit: string;
    readonly fixtureContractFiles?: Record<string, string>;
    readonly fixtureDependencyPins?: Record<string, string>;
  },
): Promise<void> {
  assert.equal(manifest.commit, hashes[24]);
  assert.ok(manifest.fixtureContractFiles);
  assert.ok(manifest.fixtureDependencyPins);
  assert.equal(Object.keys(manifest.fixtureContractFiles).length, 31);
  assert.deepEqual(Object.keys(manifest.fixtureDependencyPins).sort(), [
    '.node-version',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
  ]);
  for (const [name, digest] of Object.entries(manifest.fixtureDependencyPins)) {
    const original: { stdout: string; stderr: string } = await execute(
      'git',
      ['show', manifest.commit + ':' + name],
      {
        cwd: projectRoot,
        maxBuffer: 2 * 1024 * 1024,
        timeout: 10_000,
      },
    );
    assert.equal(sha256(original.stdout), digest);
    assert.equal(
      sha256(await readFile(join(projectRoot, name))),
      recoveryTooling[name] ?? digest,
      'Original24 locked thirdparty dependencies/toolchain differ',
    );
  }
  const contractFiles = manifest.fixtureContractFiles;
  for (const [name, digest] of Object.entries(contractFiles)) {
    assert.match(name, /^packages\/contracts\/(?:package\.json|src\/[a-z-]+\.ts)$/u);
    const original: { stdout: string; stderr: string } = await execute(
      'git',
      ['show', manifest.commit + ':' + name],
      {
        cwd: projectRoot,
        maxBuffer: 256 * 1024,
        timeout: 10_000,
      },
    );
    assert.equal(sha256(original.stdout), digest);
    const destination = join(root, name.replace('/src/', '/dist/').replace(/\.ts$/u, '.js'));
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    if (name.endsWith('.json')) {
      await writeFile(destination, original.stdout, { mode: 0o600 });
      continue;
    }
    const compiled = transpileModule(original.stdout, {
      compilerOptions: { target: ScriptTarget.ES2024, module: ModuleKind.ESNext },
      reportDiagnostics: true,
    });
    assert.equal(compiled.diagnostics?.length ?? 0, 0);
    const ast = createSourceFile(name, compiled.outputText, ScriptTarget.Latest, true);
    const inspect = (node: Node): void => {
      assert.ok(!(isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword));
      node.forEachChild(inspect);
    };
    ast.forEachChild(inspect);
    for (const statement of ast.statements) {
      if (
        !(isImportDeclaration(statement) || isExportDeclaration(statement)) ||
        !statement.moduleSpecifier
      )
        continue;
      assert.ok(isStringLiteral(statement.moduleSpecifier));
      const specifier = statement.moduleSpecifier.text;
      if (specifier.startsWith('.')) {
        const dependency = posix.normalize(
          posix.join(posix.dirname(name), specifier.replace(/\.js$/u, '.ts')),
        );
        assert.ok(
          Object.hasOwn(contractFiles, dependency),
          'Original24 contract dependency outside snapshot',
        );
      } else {
        assert.ok(
          ['@sinclair/typebox', 'ajv', 'ajv-formats'].some(
            (dependency) => specifier === dependency || specifier.startsWith(dependency + '/'),
          ),
          'Unexpected historical contracts dependency',
        );
      }
    }
    await writeFile(destination, compiled.outputText, { mode: 0o600 });
  }
  const packageRoot = join(root, 'packages/contracts');
  const declaration = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')) as {
    name: string;
    dependencies: Record<string, string>;
  };
  assert.equal(declaration.name, '@open-legal-workbench/contracts');
  assert.deepEqual(declaration.dependencies, {
    '@sinclair/typebox': '0.34.52',
    ajv: '8.20.0',
    'ajv-formats': '3.0.1',
  });
  await mkdir(join(packageRoot, 'node_modules'), { recursive: true, mode: 0o700 });
  for (const [name, version] of Object.entries(declaration.dependencies)) {
    const dependency = await realpath(join(projectRoot, 'packages/contracts/node_modules', name));
    const installed = JSON.parse(await readFile(join(dependency, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
    };
    assert.equal(installed.name, name);
    assert.equal(installed.version, version);
    const link = join(packageRoot, 'node_modules', name);
    await mkdir(dirname(link), { recursive: true, mode: 0o700 });
    await symlink(dependency, link, 'dir');
  }
  await mkdir(join(root, 'node_modules/@open-legal-workbench'), { recursive: true, mode: 0o700 });
  await symlink(packageRoot, join(root, 'node_modules/@open-legal-workbench/contracts'), 'dir');
}
