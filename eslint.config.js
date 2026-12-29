import ts from "typescript-eslint";
import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
export default [
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      "output/**",
      ".wrangler/**",
      "test-results/**",
    ],
  },
  { files: ["**/*.{ts,tsx}"], ...js.configs.recommended },
  ...ts.configs.recommended,
  {
    files: ["ambitious/parse.js"],
    rules: {
      // Parser alternatives short-circuit once a phrase matches.
      "@typescript-eslint/no-unused-expressions": [
        "error",
        { allowShortCircuit: true },
      ],
    },
  },
  {
    files: ["src/**/*.tsx"],
    plugins: { "react-hooks": hooks },
    rules: { "react-hooks/rules-of-hooks": "error" },
  },
];
