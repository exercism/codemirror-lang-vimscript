import {
  Completion,
  CompletionContext,
  CompletionSource,
  snippetCompletion as snip,
} from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { Text } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { builtinFunctions, exCommands, vimVariables } from "./builtins";
import { onlyAtCursor } from "./typed-word";

/// Snippets for the common blocks, offered where a command can start.
export const snippets: readonly Completion[] = [
  snip("function! ${Name}(${}) abort\n\t${}\nendfunction", {
    label: "function",
    detail: "definition",
    type: "keyword",
  }),
  snip("def ${Name}(${}): ${void}\n\t${}\nenddef", {
    label: "def",
    detail: "Vim9 definition",
    type: "keyword",
  }),
  snip("if ${condition}\n\t${}\nendif", { label: "if", detail: "block", type: "keyword" }),
  snip("if ${condition}\n\t${}\nelse\n\t${}\nendif", {
    label: "if",
    detail: "/ else block",
    type: "keyword",
  }),
  snip("elseif ${condition}\n\t${}", { label: "elseif", detail: "branch", type: "keyword" }),
  snip("for ${item} in ${list}\n\t${}\nendfor", { label: "for", detail: "loop", type: "keyword" }),
  snip("for [${key}, ${value}] in items(${dict})\n\t${}\nendfor", {
    label: "for",
    detail: "/ items loop",
    type: "keyword",
  }),
  snip("while ${condition}\n\t${}\nendwhile", { label: "while", detail: "loop", type: "keyword" }),
  snip("try\n\t${}\ncatch ${/pattern/}\n\t${}\nendtry", {
    label: "try",
    detail: "/ catch block",
    type: "keyword",
  }),
  snip("let ${name} = ${value}", { label: "let", detail: "assignment", type: "keyword" }),
];

/// A snippet for a lambda, offered inside expressions.
const expressionSnippets: readonly Completion[] = [
  snip("{${args} -> ${expression}}", { label: "lambda", detail: "{args -> expr}", type: "keyword" }),
];

const commandOptions: readonly Completion[] = exCommands.map((label) => ({
  label,
  type: "keyword",
}));

const functionOptions: readonly Completion[] = builtinFunctions.map(([label, detail]) => ({
  label,
  detail,
  type: "function",
}));

const scopePrefixes: readonly Completion[] = [
  ["g:", "global variable"],
  ["s:", "script-local variable"],
  ["l:", "function-local variable"],
  ["a:", "function argument"],
  ["v:", "Vim variable"],
  ["b:", "buffer-local variable"],
  ["w:", "window-local variable"],
  ["t:", "tab-local variable"],
].map(([label, detail]) => ({ label, detail, type: "namespace", boost: -1 }));

const expressionWords: readonly Completion[] = [
  ...["is", "isnot"].map((label) => ({ label, type: "keyword" })),
  ...["true", "false", "null"].map((label) => ({ label, type: "constant", detail: "Vim9" })),
  ...vimVariables.map((label) => ({ label, type: "variable" })),
];

const attributeWords: readonly Completion[] = ["abort", "range", "dict", "closure"].map(
  (label) => ({ label, type: "keyword" }),
);

const dontComplete = new Set([
  "String",
  "Comment",
  "RawArgs",
  "VariableDefinition",
  "TypeDefinition",
  "FunctionName",
]);

const word = /(?:[gslabwtv]:)?[\w#]*$/;
const wordFor = /^(?:[gslabwtv]:)?[\w#]*$/;

// The text before the word on its line, joined to the lines it carries on
// from, so `\` continuation lines count as one command.
function lineBefore(context: CompletionContext, from: number) {
  const doc = context.state.doc;
  let line = doc.lineAt(from);
  let text = doc.sliceString(line.from, from);
  while (/^\s*\\/.test(text) && line.number > 1) {
    line = doc.line(line.number - 1);
    text = line.text + " " + text.replace(/^\s*\\/, "");
  }
  return text;
}

function atCommandStart(before: string) {
  return /(?:^|\|)\s*:*\s*(?:(?:sil(?:ent)?|keepjumps|noautocmd|verbose|vim9cmd|legacy)!?\s+)*$/.test(
    before,
  );
}

function inFunctionHeader(before: string) {
  return /^\s*:?\s*(?:fu\w*|def)!?\s+\S+\s*\(.*\)\s*(?:\w+\s+)*$/.test(before);
}

function inSkippedNode(context: CompletionContext) {
  const inner = syntaxTree(context.state).resolveInner(context.pos, -1);
  for (let node: SyntaxNode | null = inner; node; node = node.parent)
    if (dontComplete.has(node.name)) return true;
  return false;
}

function isVim9(doc: Text) {
  return /^\s*vim9s/.test(doc.sliceString(0, Math.min(doc.length, 200)));
}

/// Offers Ex commands and snippets where a command can start, and built-in
/// functions, `v:` variables and scope prefixes inside expressions.
export const globalCompletion: CompletionSource = (context) => {
  if (inSkippedNode(context)) return null;
  const match = context.matchBefore(word);
  if (!match || (match.from == match.to && !context.explicit)) return null;
  const before = lineBefore(context, match.from);
  if (/[\w)\]}]\.$/.test(before)) return null;
  let options: readonly Completion[];
  if (atCommandStart(before)) options = [...snippets, ...commandOptions];
  else if (inFunctionHeader(before)) options = attributeWords;
  else options = [...functionOptions, ...expressionWords, ...expressionSnippets, ...scopePrefixes];
  return { from: match.from, options, validFor: wordFor };
};

interface FunctionScope {
  from: number;
  to: number;
  names: Completion[];
}

interface FileNames {
  everywhere: Completion[];
  topLevel: Completion[];
  functions: FunctionScope[];
  properties: Completion[];
}

// The names in a file are worked out once per tree.
const cache = new WeakMap<Tree, FileNames>();

const functionNodes = new Set(["FunctionDefinition", "DefDefinition"]);
const bindingNodes = new Set(["LetStatement", "Declaration", "ForStatement"]);

function add(list: Completion[], seen: Set<string>, label: string, type: string) {
  if (!seen.has(label)) {
    seen.add(label);
    list.push({ label, type });
  }
}

// The variables bound by a `let`, a declaration or a `for` loop.
function boundNames(node: SyntaxNode, doc: Text): string[] {
  const target = node.getChild("VariableDefinition") ?? node.getChild("ListPattern");
  if (!target) return [];
  const defs = target.name == "VariableDefinition" ? [target] : target.getChildren("VariableDefinition");
  return defs.map((def) => doc.sliceString(def.from, def.to));
}

function hasAttribute(node: SyntaxNode, doc: Text, name: string) {
  return node.getChildren("FunctionAttribute").some((a) => doc.sliceString(a.from, a.to) == name);
}

// The arguments and locals of one function. A legacy function reads its
// arguments as `a:name`, and a Vim9 `def` reads them by their bare names.
function gatherFunction(node: SyntaxNode, doc: Text, vim9: boolean): Completion[] {
  const names: Completion[] = [];
  const seen = new Set<string>();
  const legacy = node.name == "FunctionDefinition" && !vim9;
  const params = node.getChild("ParamList");
  if (params) {
    for (const param of params.getChildren("Parameter")) {
      const def = param.getChild("VariableDefinition");
      if (def) add(names, seen, (legacy ? "a:" : "") + doc.sliceString(def.from, def.to), "variable");
    }
    const spread = params.getChild("Spread");
    if (spread) {
      const def = spread.getChild("VariableDefinition");
      if (def) add(names, seen, doc.sliceString(def.from, def.to), "variable");
      if (legacy) {
        add(names, seen, "a:0", "variable");
        add(names, seen, "a:000", "variable");
      }
    }
  }
  if (legacy && hasAttribute(node, doc, "dict")) add(names, seen, "self", "variable");
  if (legacy && hasAttribute(node, doc, "range")) {
    add(names, seen, "a:firstline", "variable");
    add(names, seen, "a:lastline", "variable");
  }
  // Names with a `g:` or `s:` prefix belong to the whole file, so they are
  // gathered there instead.
  node.cursor().iterate((n) => {
    if (n.from == node.from && n.name == node.name) return;
    if (functionNodes.has(n.name)) return false;
    if (!bindingNodes.has(n.name)) return;
    for (const name of boundNames(n.node, doc)) {
      if (/^[gsbwtv]:/.test(name)) continue;
      const bare = name.startsWith("l:") ? name.slice(2) : name;
      add(names, seen, bare, "variable");
      if (legacy) add(names, seen, "l:" + bare, "variable");
    }
  });
  return names;
}

function gatherFile(tree: Tree, doc: Text): FileNames {
  const cached = cache.get(tree);
  if (cached) return cached;
  const everywhere: Completion[] = [];
  const topLevel: Completion[] = [];
  const functions: FunctionScope[] = [];
  const properties: Completion[] = [];
  const seenEverywhere = new Set<string>();
  const seenTop = new Set<string>();
  const seenProperty = new Set<string>();
  const vim9 = isVim9(doc);
  const text = (n: SyntaxNode) => doc.sliceString(n.from, n.to);

  tree.iterate({
    enter: (ref) => {
      const node = ref.node;
      if (functionNodes.has(ref.name)) {
        const name = node.getChild("FunctionName");
        if (name && !name.getChild("PropertyName")) add(everywhere, seenEverywhere, text(name), "function");
        functions.push({ from: node.from, to: node.to, names: gatherFunction(node, doc, vim9) });
      } else if (bindingNodes.has(ref.name)) {
        let inFunction = false;
        for (let p = node.parent; p; p = p.parent) if (functionNodes.has(p.name)) inFunction = true;
        for (const name of boundNames(node, doc)) {
          if (/^[gs]:/.test(name)) add(everywhere, seenEverywhere, name, "variable");
          else if (!inFunction) add(topLevel, seenTop, name, "variable");
        }
      } else if (ref.name == "ClassDefinition") {
        const name = node.getChild("TypeDefinition");
        if (name) add(everywhere, seenEverywhere, text(name), "class");
      } else if (ref.name == "PropertyName") {
        add(properties, seenProperty, text(node), "property");
      } else if (ref.name == "DictionaryEntry") {
        const key = node.firstChild;
        if (key && key.name == "String") {
          const inner = text(key).slice(1, -1);
          if (/^[A-Za-z_]\w*$/.test(inner)) add(properties, seenProperty, inner, "property");
        }
      }
    },
  });

  for (const scope of functions) {
    const seen = new Set(scope.names.map((c) => c.label));
    // A Vim9 function reads the script's variables by name. In a legacy
    // function, a variable set at the top of the script without a prefix is
    // a global, and needs `g:` to be read.
    for (const c of topLevel) add(scope.names, seen, (vim9 ? "" : "g:") + c.label, "variable");
  }
  const result = { everywhere, topLevel, functions, properties };
  cache.set(tree, result);
  return result;
}

// The parameters of each lambda around `pos`.
function lambdaParams(tree: Tree, pos: number, doc: Text): Completion[] {
  const names: Completion[] = [];
  for (let node: SyntaxNode | null = tree.resolveInner(pos, -1); node; node = node.parent) {
    let defs: SyntaxNode[] = [];
    if (node.name == "Lambda") defs = node.getChildren("VariableDefinition");
    else if (node.name == "ArrowFunction") {
      const params = node.getChild("ParamList");
      if (params)
        for (const param of params.getChildren("Parameter")) {
          const def = param.getChild("VariableDefinition");
          if (def) defs.push(def);
        }
    }
    for (const def of defs) names.push({ label: doc.sliceString(def.from, def.to), type: "variable" });
  }
  return names;
}

/// Offers the names declared in the file that are in scope at the cursor:
/// functions, variables set with `let`, function arguments as `a:name`, and
/// lambda parameters. After a `.` it offers the dictionary keys used in the
/// file.
export const localCompletionSource: CompletionSource = (context) => {
  if (inSkippedNode(context)) return null;
  const doc = context.state.doc;
  const tree = syntaxTree(context.state);
  const names = gatherFile(tree, doc);

  const member = context.matchBefore(/[\w)\]}]\.\w*$/);
  if (member) {
    const from = member.from + member.text.indexOf(".") + 1;
    const options = names.properties.filter((o) => !onlyAtCursor(context, o.label));
    return { from, options, validFor: /^\w*$/ };
  }

  const match = context.matchBefore(word);
  if (!match || (match.from == match.to && !context.explicit)) return null;
  const pos = context.pos;
  // Functions don't nest, so the scope is the function the cursor is in.
  const scope = names.functions.find((f) => f.from < pos && pos <= f.to);
  const options = [...names.everywhere, ...lambdaParams(tree, pos, doc)];
  options.push(...(scope ? scope.names : names.topLevel));
  return { from: match.from, options, validFor: wordFor };
};
