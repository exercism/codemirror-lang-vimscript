// The grammar tests check the tree. These check what the tree is for: that the
// highlighter tags the right nodes, that new lines are indented inside blocks,
// and that blocks fold.

import { expect, test } from "bun:test";
import { highlightTree, tagHighlighter, tags as t } from "@lezer/highlight";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, foldable, getIndentation } from "@codemirror/language";
import { vimscript, vimscriptLanguage } from "../dist/index.js";

const probe = tagHighlighter([
  { tag: t.definitionKeyword, class: "definition" },
  { tag: t.controlKeyword, class: "control" },
  { tag: t.keyword, class: "keyword" },
  { tag: t.modifier, class: "modifier" },
  { tag: t.number, class: "number" },
  { tag: t.string, class: "string" },
  { tag: t.lineComment, class: "comment" },
  { tag: t.function(t.definition(t.variableName)), class: "defFunction" },
  { tag: t.definition(t.variableName), class: "defVariable" },
  { tag: t.function(t.variableName), class: "call" },
  { tag: t.variableName, class: "variable" },
  { tag: t.propertyName, class: "property" },
  { tag: t.compareOperator, class: "compare" },
  { tag: t.operator, class: "operator" },
]);

function classes(code: string) {
  const tree = vimscriptLanguage.parser.parse(code);
  const found: { [text: string]: string } = {};
  highlightTree(tree, probe, (from, to, cls) => {
    found[code.slice(from, to)] = cls;
  });
  return found;
}

function stateOf(doc: string) {
  const created = EditorState.create({ doc, extensions: [vimscript()] });
  ensureSyntaxTree(created, doc.length, 5000);
  return created.update({}).state;
}

test("the highlighter tags each kind of token", () => {
  const code = [
    '" note',
    "function! Count(items) abort",
    "  let total = len(a:items) + 1",
    "  if a:items ==# 2",
    "    return self.size . 'x'",
    "  endif",
    "endfunction",
  ].join("\n");
  const found = classes(code);
  expect(found['" note']).toBe("comment");
  expect(found["function"]).toBe("definition");
  expect(found["Count"]).toBe("defFunction");
  expect(found["abort"]).toBe("modifier");
  expect(found["let"]).toBe("keyword");
  expect(found["total"]).toBe("defVariable");
  expect(found["len"]).toBe("call");
  expect(found["a:items"]).toBe("variable");
  expect(found["1"]).toBe("number");
  expect(found["if"]).toBe("control");
  expect(found["==#"]).toBe("compare");
  expect(found["size"]).toBe("property");
  expect(found["'x'"]).toBe("string");
  expect(found["endfunction"]).toBe("definition");
});

test("a new line inside a block is indented, and its closing word is not", () => {
  const doc = "function! F()\n  if x\n\n  endif\nendfunction";
  const state = stateOf(doc);
  const blank = doc.indexOf("\n\n") + 1;
  expect(getIndentation(state, blank)).toBe(4);
  expect(getIndentation(state, doc.indexOf("  endif") + 2)).toBe(2);
  expect(getIndentation(state, doc.indexOf("endfunction"))).toBe(0);
});

test("else lines up with its if", () => {
  const doc = "if x\n  let y = 1\nelse\nendif";
  const state = stateOf(doc);
  expect(getIndentation(state, doc.indexOf("else"))).toBe(0);
});

test("blocks fold down to their closing line", () => {
  const doc = "function! F()\n  let x = 1\n  return x\nendfunction";
  const state = stateOf(doc);
  const line = state.doc.line(1);
  expect(foldable(state, line.from, line.to)).toEqual({ from: line.to, to: doc.indexOf("\nendfunction") });
});
