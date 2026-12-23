import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import local from './eslint/local-plugin.mjs';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/.expo/**',
      '**/coverage/**',
      '.data/**',
      'design/**',
      'docs/**',
      '**/src/generated/**',
      '**/next-env.d.ts',
      '**/expo-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        // Nest resolves constructor dependencies from emitted metadata, which needs value imports.
        { disallowTypeAnnotations: false, fixStyle: 'inline-type-imports' },
      ],
    },
  },
  {
    files: ['apps/api/**/*.ts'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { local },
    rules: { 'local/no-color-literal': 'error' },
    ignores: ['packages/shared/src/tokens/**', '**/*.{test,spec}.{ts,tsx}', '**/test/**'],
  },
  {
    files: ['apps/{web,mobile}/**/*.tsx'],
    ignores: ['**/*.{test,spec}.tsx', '**/test/**'],
    plugins: { local },
    rules: { 'local/no-raw-jsx-text': 'error' },
  },
  {
    files: ['apps/{web,mobile}/**/*.{ts,tsx}'],
    ignores: ['**/*.{test,spec}.{ts,tsx}', '**/test/**'],
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    files: ['apps/mobile/**/*.{ts,tsx}'],
    ignores: ['**/test/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@kp/config/web-prices', '**/config/web-prices*'],
              message: 'Web prices must not reach the app: the stores forbid it.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/src/**/*.{ts,tsx}', 'apps/{web,mobile}/app/**/*.{ts,tsx}'],
    rules: { 'no-console': 'error' },
  },
  {
    files: ['**/*.{js,cjs}'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  prettier,
);
