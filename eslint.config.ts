import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

// The three parts know only what they may know: core no Electron, the pages neither Electron nor Node.
const without = (files: string[], patterns: string[], message: string) => ({
  files,
  rules: { 'no-restricted-imports': ['error', { patterns: [{ group: patterns, message }] }] as ['error', object] },
});

export default defineConfig(
  { ignores: ['node_modules', 'out', 'dist'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { project: ['./tsconfig.json', './ui/tsconfig.json'] } },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // node:test's describe and it return promises that the runner itself awaits.
      '@typescript-eslint/no-floating-promises': ['error', { allowForKnownSafeCalls: [{ from: 'package', name: ['it', 'describe', 'test'], package: 'node:test' }] }],
    },
  },
  without(['core/**'], ['electron', '../app/*', '../ui/*'], 'core/ knows no Electron and no pages.'),
  without(['ui/**'], ['electron', 'node:*', '../app/*'], 'The pages know only the bridge.'),
  { files: ['ui/**'], rules: { 'no-restricted-properties': ['error', ...['innerHTML', 'outerHTML', 'insertAdjacentHTML'].map((property) => ({ property, message: 'Text from aibus is written by others: use textContent.' }))] } },
);
