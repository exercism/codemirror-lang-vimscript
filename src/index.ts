import { parser } from "./syntax.grammar";
import {
  LRLanguage,
  LanguageSupport,
  indentNodeProp,
  foldNodeProp,
  TreeIndentContext,
} from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { styleTags, tags as t } from "@lezer/highlight";
import { localCompletionSource, globalCompletion } from "./complete";

// A block's body is indented one unit. Its closing word, and the words that
// start a new part of it (`else`, `catch` and so on), line up with the opening
// word.
const blockPart = /^\s*(?:end\w*|en|el(?:s|se|sei|seif?)?|cat(?:c|ch)?|fina(?:l|ll|lly)?)\b/;

function blockIndent(cx: TreeIndentContext) {
  if (blockPart.test(cx.textAfter)) return cx.baseIndent;
  return cx.baseIndent + cx.unit;
}

// A block folds from the end of its first line to the start of its last line,
// so the closing word stays in view.
function foldBlock(node: SyntaxNode, state: EditorState) {
  const last = node.lastChild;
  if (!last || last.type.isError) return null;
  const from = state.doc.lineAt(node.from).to;
  const to = state.doc.lineAt(last.from).from - 1;
  return to > from ? { from, to } : null;
}

function foldInside(node: SyntaxNode) {
  const first = node.firstChild;
  const last = node.lastChild;
  return first && last && first.to < last.from ? { from: first.to, to: last.from } : null;
}

const blocks =
  "IfStatement ForStatement WhileStatement TryStatement FunctionDefinition DefDefinition ClassDefinition";

export const vimscriptLanguage = LRLanguage.define({
  name: "vimscript",
  parser: parser.configure({
    props: [
      styleTags({
        "let const var final unlet return call eval throw echo execute break continue":
          t.keyword,
        "if elseif else endif for in endfor while endwhile try catch finally endtry":
          t.controlKeyword,
        "function endfunction def enddef class endclass": t.definitionKeyword,
        "range abort dict closure": t.modifier,
        "is isnot": t.operatorKeyword,
        "CommandName CommandModifier": t.keyword,
        RawArgs: t.special(t.string),
        Comment: t.lineComment,
        String: t.string,
        Number: t.number,
        "VariableName Option EnvironmentVariable Register": t.variableName,
        VariableDefinition: t.definition(t.variableName),
        "FunctionName/Identifier": t.function(t.definition(t.variableName)),
        "CallExpression/VariableName": t.function(t.variableName),
        MethodName: t.function(t.propertyName),
        PropertyName: t.propertyName,
        "TypeName TypeDefinition": t.typeName,
        "ArithOp ConcatOp": t.arithmeticOperator,
        LogicOp: t.logicOperator,
        CompareOp: t.compareOperator,
        "AssignOp UpdateOp": t.definitionOperator,
        '"->" "=>"': t.punctuation,
        "( )": t.paren,
        "[ ]": t.squareBracket,
        "{ } #{": t.brace,
        ", ;": t.separator,
      }),
      indentNodeProp.add({
        [blocks]: blockIndent,
      }),
      foldNodeProp.add({
        [blocks]: foldBlock,
        "List Dictionary LiteralDictionary ArgList ParamList": foldInside,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: '"' },
    indentOnInput: /^\s*(?:end\w*|else|elseif|catch|finally)$/,
    closeBrackets: { brackets: ["(", "[", "{", "'"] },
  },
});

export function vimscript() {
  return new LanguageSupport(vimscriptLanguage, [
    vimscriptLanguage.data.of({ autocomplete: localCompletionSource }),
    vimscriptLanguage.data.of({ autocomplete: globalCompletion }),
  ]);
}

export { localCompletionSource, globalCompletion, snippets } from "./complete";
