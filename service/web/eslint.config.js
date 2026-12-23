// Only React's own rules (https://react.dev/reference/eslint-plugin-react-hooks): types are the compiler's work. Babel
// reads the TypeScript because typescript-eslint does not support TypeScript 7 yet.
import parser from "@babel/eslint-parser";
import hooks from "eslint-plugin-react-hooks";

export default [
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": hooks },
    languageOptions: {
      parser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: { babelrc: false, configFile: false, parserOpts: { plugins: ["typescript", "jsx"] } },
      },
    },
    rules: {
      ...hooks.configs.recommended.rules,
      // Advice on extra renders, not defects: shown, to be worked off a little at a time, as React's guide says.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
    },
  },
];
