// These tests put the cursor at the `‸` in each snippet of code and ask every
// completion source the language provides what it would offer there.

import { expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { CompletionContext } from "@codemirror/autocomplete";
import type { CompletionResult, CompletionSource } from "@codemirror/autocomplete";
import { vimscript } from "../dist/index.js";

async function labelsAt(code: string, explicit = false) {
  const pos = code.indexOf("‸");
  const doc = code.slice(0, pos) + code.slice(pos + 1);
  // A new state parses for a short time and then stops, which on a busy machine
  // leaves the tree unfinished. This finishes the parse, and the empty
  // transaction hands the finished tree to the state.
  const created = EditorState.create({ doc, extensions: [vimscript()] });
  ensureSyntaxTree(created, doc.length, 5000);
  const state = created.update({}).state;
  const context = new CompletionContext(state, pos, explicit);
  const sources = state.languageDataAt<CompletionSource>("autocomplete", pos);
  const labels: string[] = [];
  for (const source of sources) {
    const result = (await source(context)) as CompletionResult | null;
    if (result) for (const option of result.options) labels.push(option.label);
  }
  return labels;
}

async function offers(code: string, ...names: string[]) {
  const labels = await labelsAt(code);
  for (const name of names) expect(labels).toContain(name);
}

async function withholds(code: string, ...names: string[]) {
  const labels = await labelsAt(code);
  for (const name of names) expect(labels).not.toContain(name);
}

test("Ex commands and snippets are offered where a command starts", async () => {
  await offers("le‸", "let");
  await offers("fu‸", "function");
  await offers("if x\n  ret‸\nendif", "return");
  await offers("if x | ret‸", "return");
  await offers("silent! ca‸", "call");
  await offers("nor‸", "normal");
  await withholds("le‸", "len");
});

test("built-in functions, v: variables and scope prefixes are offered in expressions", async () => {
  await offers("let x = le‸", "len");
  await offers("call fil‸", "filter");
  await offers("let x = v:‸", "v:true", "v:null", "v:val");
  await offers("let x = s‸", "s:", "g:");
  await offers("let x = xs->ma‸", "map");
  await withholds("let x = le‸", "let");
});

test("function attributes are offered after a function header", async () => {
  await offers("function! F() ab‸", "abort");
  await offers("function! F(x) abort ra‸", "range");
});

test("functions defined in the file are offered everywhere", async () => {
  await offers("function! s:Helper()\nendfunction\n\nfunction! Main()\n  call s:H‸\nendfunction", "s:Helper");
  await offers("call Ma‸\n\nfunction! Main()\nendfunction", "Main");
  await offers("vim9script\ndef Double(x: number): number\n  return x * 2\nenddef\nvar y = Dou‸", "Double");
});

test("a legacy function's arguments are offered as a:name inside it only", async () => {
  const code = "function! Area(width, height) abort\n  return a:w‸\nendfunction";
  await offers(code, "a:width", "a:height");
  await withholds(code, "width");
  await withholds("function! Area(width) abort\nendfunction\nlet x = a:w‸", "a:width");
  await offers("function! F(...) abort\n  return a:‸\nendfunction", "a:0", "a:000");
});

test("a Vim9 def's arguments are offered by name", async () => {
  await offers("vim9script\ndef Area(width: number): number\n  return wi‸\nenddef", "width");
});

test("variables set with let are offered in their scope", async () => {
  const inside = "function! F() abort\n  let total = 0\n  let l:count = 1\n  return to‸\nendfunction";
  await offers(inside, "total", "count", "l:count");
  await withholds("function! F() abort\n  let total = 0\nendfunction\nlet x = to‸", "total");
  await offers("let s:cache = {}\nfunction! F() abort\n  return s:c‸\nendfunction", "s:cache");
  await offers("let limit = 3\nlet x = li‸", "limit");
  await offers("let limit = 3\nfunction! F() abort\n  return g:li‸\nendfunction", "g:limit");
  await offers("function! F() abort\n  for [k, v] in items(d)\n    echo ‸\n  endfor\nendfunction".replace("‸", "k‸"), "k");
});

test("lambda parameters are offered inside the lambda only", async () => {
  await offers("let F = {item, index -> it‸}", "item", "index");
  await withholds("let F = {item -> item}\nlet x = it‸", "item");
  await offers("vim9script\nvar F = (item) => it‸", "item");
});

test("dictionary keys used in the file are offered after a dot", async () => {
  const code = "let s:d = {'name': 1, 'age': 2}\nlet x = s:d.‸";
  await offers(code, "name", "age");
  await withholds(code, "len", "let");
  await offers("let self.items = []\nlet x = self.it‸", "items");
});

test("nothing is offered inside strings and comments", async () => {
  await withholds("let limit = 1\nlet x = 'li‸'", "limit", "len");
  await withholds("let limit = 1\n\" li‸", "limit", "let");
  await withholds("let limit = 1\nlet x = \"li‸\"", "limit", "len");
  await withholds("normal! li‸", "limit", "len", "let");
});
