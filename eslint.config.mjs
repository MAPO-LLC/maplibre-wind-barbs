import js from "@eslint/js";
import globals from "globals";

export default [
    {
        languageOptions: {
            globals: globals.browser
        }
    },
    js.configs.recommended,
    {
        files: ["**/*.js"],
        rules: {
             "no-undef": "error"
        }
    }
];