# Vim script language support for CodeMirror

![NPM Version](https://img.shields.io/npm/v/@exercism/codemirror-lang-vimscript)

This package gives the CodeMirror 6 editor a Lezer grammar for Vim script, with highlighting, indentation, folding and autocompletion.
It reads legacy Vim script and the common parts of Vim9 script.
Exercism uses it in the in-browser editor for the Vim script track.

⚠️ To ensure that the package can be integrated on the Exercism website, don't change the packages' versions:

```json
"@codemirror/language": "^6.10.1",
"@lezer/highlight": "^1.2.0",
"@lezer/lr": "^1.4.0"
```

## Install

- NPM: `npm install @exercism/codemirror-lang-vimscript`
- Yarn: `yarn add @exercism/codemirror-lang-vimscript`
- Bun: `bun add @exercism/codemirror-lang-vimscript`

## Usage

```js
import { EditorView, basicSetup } from "codemirror";
import { vimscript } from "@exercism/codemirror-lang-vimscript";

new EditorView({
  extensions: [basicSetup, vimscript()],
  parent: document.body,
});
```

## What it does

- It highlights commands, keywords, strings, numbers, comments, function definitions, calls, variables, dictionary members, Vim9 types and operators.
- It indents the body of `function`, `def`, `if`, `for`, `while`, `try` and `class` blocks, and lines up `else`, `catch` and the closing word with the line that opened the block. It folds those blocks, and lists, dictionaries and argument lists.
- Its autocompletion offers:
  - the Ex commands, and snippets for `function!`, `def`, `if`, `if`/`else`, `elseif`, `for`, a `for` over `items()`, `while`, `try`/`catch` and `let`, where a command can start.
  - the built-in functions, the `v:` variables, the scope prefixes (`g:`, `s:`, `l:`, `a:` and so on) and a lambda snippet inside expressions.
  - `abort`, `range`, `dict` and `closure` after a function header.
  - the names declared in the file that are in scope at the cursor. These are the file's functions, its `g:` and `s:` variables, the variables set at the top of the script, and inside a function its arguments (as `a:name`, or by name in a Vim9 `def`) and its locals. Lambda parameters are offered inside the lambda.
  - the dictionary keys used in the file after a `.`, as in `self.items`.

## How the grammar reads lines

The grammar reads Vim script line by line, so some of it can't be written as token rules. The external tokenizer in `src/tokens.ts` handles these parts:

- A line break ends a command. A line that starts with `\` carries on the line before it, and so does a Vim9 line that starts with `->`, `&&`, `||` or `..`. A line break inside an open bracket doesn't end the command either, which Vim9 script allows. A context tracker counts the open brackets.
- `"` starts a comment where a string can't go, as after `endif` or after a complete expression, and at the start of a line. Everywhere else it starts a string. A string that isn't closed on its line is read as a comment.
- `#` followed by a space starts a Vim9 comment.
- If a `.` comes straight after a name and a letter follows it, the grammar reads a dictionary member such as `self.items`. Any other `.` joins two strings.
- Command words such as `let`, `if` and `endfunction` are keywords only where a command can go. Elsewhere they stay names, so `function('Name')`, `range(5)` and `call(F, [])` read as calls. The tokenizer knows the short forms Vim accepts, such as `fu`, `endf` and `retu`.
- The tokenizer keeps the arguments of commands such as `normal`, `set` and `autocmd` as plain text.

## What it doesn't read yet

- Ranges in front of a command, such as `:1,$d` or `%s/a/b/g`.
- Heredocs (`let x =<< END`).
- Curly-brace names such as `foo{n}bar`, and `<SID>` in front of a name.
- Vim9 block lambdas (`(x) => {`), `enum`, `interface`, and `public` or `static` class members.

## Prerequisites

- [Bun](https://bun.sh/)

## Setup

Run `bun install` to install all dependencies.

## Developing

To help with development, run `bun run dev`.
This starts a [Vite](https://vite.dev/) dev server (usually at http://localhost:5173/) that renders `index.html` with some sample Vim script.

The grammar is in `src/syntax.grammar`, the external tokenizer is in `src/tokens.ts`, and the completion is in `src/complete.ts`.

`src/builtins.ts` lists Vim's built-in functions, Ex commands and `v:` variables. `scripts/builtins.mjs` writes it from the help files of a Vim install, for example `node scripts/builtins.mjs /opt/homebrew/share/vim/vim92/doc`.

## Building

Run `bun run prepare` to build the package into `dist`.
`bun install` also runs this script.

## Testing

Run `bun run test`. It builds the package and then runs the tests in `test/`. The tests read the built package, because the grammar's external tokenizer can't be loaded when the grammar is built from source inside a test.

- `test/cases/*.txt` hold the grammar tests, in [Lezer's test format](https://lezer.codemirror.net/docs/guide/#running-the-grammar).
- `test/completion.test.ts` checks what the completion offers at a given position.
- `test/editor.test.ts` checks highlighting, indentation and folding.

## Resources

- [CodeMirror](https://codemirror.net/docs/)
- [Lezer](https://lezer.codemirror.net/docs/guide/)

## Publishing

To publish a new version, set `version` in `package.json` and commit it.
Then push a git tag named `v` followed by that version, such as `v1.0.1` for version 1.0.1.
The publish workflow builds and tests the package, then publishes it to npm.
