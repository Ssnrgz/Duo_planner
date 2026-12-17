import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/", "test-results/", "playwright-report/"] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2023, sourceType: "module" },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-implicit-coercion": "error",
      "no-var": "error",
      "prefer-const": "error",
      "object-shorthand": "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
      // XSS guard: user data must never reach the DOM as an HTML string.
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "Use textContent or the h() helper." },
        { property: "outerHTML", message: "Use textContent or the h() helper." },
        { property: "insertAdjacentHTML", message: "Use the h() helper." },
        { object: "document", property: "write", message: "Never." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.name='eval']", message: "eval is forbidden (CSP blocks it too)." },
        { selector: "NewExpression[callee.name='Function']", message: "new Function is forbidden." },
      ],
    },
  },
  { files: ["js/**/*.js"], languageOptions: { globals: globals.browser } },
  { files: ["sw.js"], languageOptions: { globals: globals.serviceworker } },
  { files: ["tests/**/*.js", "*.config.js", "scripts/**/*.js"], languageOptions: { globals: globals.node } },
  // Playwright specs run in Node but pass callbacks that execute in the page.
  { files: ["e2e/**/*.js"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
