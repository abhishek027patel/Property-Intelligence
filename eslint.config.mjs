// ESLint for every TypeScript/JavaScript workspace (run from the root: pnpm lint).
// Rules are the recommended sets plus the project's own: no `any`, accessibility (jsx-a11y), React hooks, Next.js.
import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "reference/**", // original exports, read-only
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/out/**",
      "**/next-env.d.ts",
      "backend/microservices/*/target/**",
      "backend/microservices/gateway/**",
      "mobile/*/android/**",
      "mobile/*/ios/**",
      "mobile/*/.expo/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      eqeqeq: ["error", "smart"],
    },
  },
  {
    files: ["frontend/**/*.{ts,tsx,js,jsx,mjs}", "packages/design-3d/src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks, "jsx-a11y": jsxA11y, "@next/next": nextPlugin },
    languageOptions: { globals: { ...globals.browser } },
    settings: { next: { rootDir: ["frontend/figma/", "frontend/v0/", "frontend/workforce/", "frontend/partners/", "frontend/studio/"] } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      // Scrollable regions (wide comparison tables) must be focusable so keyboard users can scroll them.
      "jsx-a11y/no-noninteractive-tabindex": ["error", { roles: ["tabpanel", "region"], tags: [] }],
    },
  },
  {
    // Mobile apps (React Native): React hooks rules. Accessibility is set per component (accessibilityRole/Label).
    files: ["mobile/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    // Browser checks: code inside page.evaluate runs in the page, with browser globals and axe-core.
    files: ["e2e/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser, axe: "readonly" } },
  },
  {
    // k6 load test scripts: k6's own runtime globals.
    files: ["load/**/*.js"],
    languageOptions: { sourceType: "module", globals: { __ENV: "readonly", __VU: "readonly", __ITER: "readonly" } },
  },
);
