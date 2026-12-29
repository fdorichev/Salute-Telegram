export default [
  {
    files: ["src/**/*.js", "app.js", "build.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { window: "readonly", document: "readonly", console: "readonly", navigator: "readonly", performance: "readonly", setTimeout: "readonly", clearTimeout: "readonly", requestAnimationFrame: "readonly", cancelAnimationFrame: "readonly", Math: "readonly", JSON: "readonly" }
    },
    plugins: {},
    rules: {
      "no-unused-vars": "warn",
      "no-console": "off",
      "strict": ["error", "never"],
      "no-var": "error",
      "prefer-const": "error",
      "no-undef": "error"
    }
  }
];
