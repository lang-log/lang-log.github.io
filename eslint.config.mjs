// ESLint settings (flat config) for the JavaScript in this repository; see
// .claude/rules/code-quality.md. Only the recommended rules, which find likely errors; layout is
// left to Prettier.
import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: ['_preview/'],
  },
  js.configs.recommended,
  {
    // Classic scripts loaded by the pages with <script src>, in the browser.
    files: ['dist/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...globals.browser },
    },
  },
  {
    // Checks run with Node.js by tools/build_site.sh.
    files: ['tools/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    // The MCP server, an ES module run by Cloudflare Workers (mcp/worker.mjs), and its tests,
    // run by Node.js.
    files: ['mcp/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.serviceworker, ...globals.node },
    },
  },
  {
    // ES modules run with Node.js: the build's markup (tools/components/*.mjs, also bundled
    // into the page server), its scripts and the page server's tests.
    files: ['*.mjs', 'tools/**/*.mjs', 'server/**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    // The page server, a Cloudflare Worker.
    files: ['server/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.serviceworker },
    },
  },
];
