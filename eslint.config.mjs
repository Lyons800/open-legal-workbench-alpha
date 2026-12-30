import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

const browserTestFiles = ['tests/browser/**/*.ts', 'playwright.config.ts'];
const typescriptFiles = ['apps/**/*.{ts,tsx}', 'packages/**/*.ts', ...browserTestFiles];

export default [
  {
    ignores: [
      '.artifacts/**',
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.venv/**',
      '**/__pycache__/**',
      '**/*.tsbuildinfo',
      '**/test-results/**',
      '**/playwright-report/**',
    ],
  },
  {
    ...js.configs.recommended,
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      globals: {
        console: 'readonly',
        process: 'readonly',
        URL: 'readonly',
        Buffer: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
      },
    },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
    },
  },
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: typescriptFiles,
  })),
  {
    files: typescriptFiles,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: true }],
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    files: browserTestFiles,
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.browser.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['**/*.{test,spec}.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          "ImportDeclaration[source.value='@open-legal-workbench/contracts'][importKind!='type']",
          "ExportNamedDeclaration[source.value='@open-legal-workbench/contracts'][exportKind!='type']",
          "ExportAllDeclaration[source.value='@open-legal-workbench/contracts'][exportKind!='type']",
          "ImportExpression[source.value='@open-legal-workbench/contracts']",
        ].map((selector) => ({
          selector,
          message:
            'Use contracts/browser for browser values and declaration-level import type/export type for root contracts. Inline-only type specifiers retain a runtime import under verbatimModuleSyntax and violate CSP.',
        })),
      ],
    },
  },
  {
    files: ['**/*.{test,spec}.ts'],
    rules: {
      // Test runners own the lifecycle of registered test promises.
      '@typescript-eslint/no-floating-promises': 'off',
    },
  },
  {
    files: [
      'packages/contracts/src/**/*.ts',
      'apps/server/src/modules/*/domain.ts',
      'apps/server/src/modules/*/assessment.ts',
      'apps/server/src/modules/*/kernel.ts',
      'apps/server/src/modules/*/policy*.ts',
      'apps/server/src/modules/*/domain/**/*.ts',
    ],
    ignores: ['**/*.{test,spec}.ts', '**/__tests__/**', '**/tests/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          globals: [
            'process',
            'Buffer',
            'global',
            'require',
            'module',
            '__dirname',
            '__filename',
            'setImmediate',
            'clearImmediate',
          ].map((name) => ({
            name,
            message: 'Production contracts and pure domain code must not depend on Node globals.',
          })),
          checkGlobalObject: true,
        },
      ],
    },
  },
  prettier,
];
