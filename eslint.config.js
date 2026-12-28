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
    files: ["src/**/*.tsx"],
    plugins: { "react-hooks": hooks },
    rules: { "react-hooks/rules-of-hooks": "error" },
  },
];
