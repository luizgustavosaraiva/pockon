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
      // What an effect answers is its clean-up: `() => element.scrollIntoView()` hands React a promise to call.
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name=/^use(Layout|Insertion)?Effect$/] > ArrowFunctionExpression[expression=true]:not([body.type='ArrowFunctionExpression'])",
          message: "Put the effect's body in braces: what it returns is called by React as its clean-up.",
        },
      ],
    },
  },
];
