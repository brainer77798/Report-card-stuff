import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    // Node CommonJS helper scripts (not TypeScript): they use require() and print progress.
    files: ['scripts/**/*.js'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'no-console': 'off',
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'node_modules/**',
    'playwright-report/**',
    'test-results/**',
    'src/types/database.generated.ts',
    'coverage/**',
    '.venv/**',
    // Git worktrees made by the desktop app: each has its own copy of the project and node_modules.
    '.claude/**',
    // Legacy vanilla JS app, email-verification CLI, old edge functions and their tests (not part of the Next.js app).
    'js/**',
    'verify/**',
    'supabase/functions/**',
    'fake-supabase.js',
    'server.js',
    'test_*.js',
  ]),
]);
