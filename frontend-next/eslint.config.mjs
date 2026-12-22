import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';
import eslintConfigPrettier from 'eslint-config-prettier';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname
});

const eslintConfig = [
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'out/**',
      'next-env.d.ts',
      'playwright-report/**',
      'test-results/**'
    ]
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'react/no-danger': 'error',
      '@next/next/no-img-element': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_'
        }
      ],
      'no-restricted-properties': [
        'error',
        {
          property: 'innerHTML',
          message: 'XSS policy: do not use innerHTML; render declaratively in React JSX.'
        },
        {
          property: 'outerHTML',
          message: 'XSS policy: do not use outerHTML; render declaratively in React JSX.'
        }
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
          message: 'XSS policy: do not use insertAdjacentHTML; render declaratively in React JSX.'
        }
      ]
    }
  },
  eslintConfigPrettier
];

export default eslintConfig;
