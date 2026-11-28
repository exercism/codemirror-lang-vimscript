import { ContextTracker, ExternalTokenizer, InputStream, Stack } from "@lezer/lr";
import {
  newline,
  continuation,
  Comment,
  doubleQuoted,
  memberDot,
  RawArgs,
  kw_let,
  kw_const,
  kw_var,
  kw_final,
  kw_unlet,
  kw_return,
  kw_call,
  kw_eval,
  kw_throw,
  kw_echo,
  kw_execute,
  kw_break,
  kw_continue,
  kw_if,
  kw_elseif,
  kw_else,
  kw_endif,
  kw_for,
  kw_in,
  kw_endfor,
  kw_while,
  kw_endwhile,
  kw_try,
  kw_catch,
  kw_finally,
  kw_endtry,
  kw_function,
  kw_endfunction,
  kw_def,
  kw_enddef,
  kw_class,
  kw_endclass,
  kw_range,
  kw_abort,
  kw_dict,
  kw_closure,
  kw_is,
  kw_isnot,
  kw_modifier,
  CommandName,
} from "./syntax.grammar.terms";

const enum Ch {
  EOF = -1,
  Tab = 9,
  Newline = 10,
  Return = 13,
  Space = 32,
  Bang = 33,
  Quote = 34,
  Hash = 35,
  Dollar = 36,
  Ampersand = 38,
  ParenR = 41,
  Plus = 43,
  Minus = 45,
  Dot = 46,
  Greater = 62,
  Question = 63,
  ParenL = 40,
  BracketL = 91,
  BracketR = 93,
  Backslash = 92,
  Underscore = 95,
  BraceL = 123,
  Bar = 124,
  BraceR = 125,
}

function isLetter(ch: number) {
  return (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch == Ch.Underscore;
}

function isWordChar(ch: number) {
  return isLetter(ch) || (ch >= 48 && ch <= 57) || ch == Ch.Hash;
}

function isBlank(ch: number) {
  return ch == Ch.Space || ch == Ch.Tab;
}

function isLineEnd(ch: number) {
  return ch == Ch.Newline || ch == Ch.Return || ch == Ch.EOF;
}

// True if only spaces and tabs come between the start of the line and the
// current position.
function atLineStart(input: InputStream) {
  for (let i = -1; ; i--) {
    const ch = input.peek(i);
    if (ch == Ch.Newline || ch == Ch.EOF) return true;
    if (!isBlank(ch)) return false;
  }
}

function skipBlanks(input: InputStream, offset: number) {
  while (isBlank(input.peek(offset))) offset++;
  return offset;
}

function lineEnd(input: InputStream, offset: number) {
  while (!isLineEnd(input.peek(offset))) offset++;
  return offset;
}

// The offset just past the line break at `offset`.
function pastBreak(input: InputStream, offset: number) {
  if (input.peek(offset) == Ch.Return) offset++;
  if (input.peek(offset) == Ch.Newline) offset++;
  return offset;
}

// If the line at `offset` carries on the line before it, this returns the
// offset where the carried-on text starts. Otherwise it returns -1.
//
// A line carries on with a leading `\`, and in Vim9 script with a leading
// `->`, `&&`, `||` or `..`. A comment line written as `"\ text` can sit
// between continued lines.
function continuedLine(input: InputStream, offset: number): number {
  for (;;) {
    const start = skipBlanks(input, offset);
    const ch = input.peek(start);
    const next = input.peek(start + 1);
    if (ch == Ch.Backslash) return start + 1;
    if (ch == Ch.Quote && next == Ch.Backslash && isBlank(input.peek(start + 2))) {
      const end = lineEnd(input, start);
      if (input.peek(end) == Ch.EOF) return -1;
      offset = pastBreak(input, end);
      continue;
    }
    if (
      (ch == Ch.Minus && next == Ch.Greater) ||
      (ch == Ch.Ampersand && next == Ch.Ampersand) ||
      (ch == Ch.Bar && next == Ch.Bar) ||
      (ch == Ch.Dot && next == Ch.Dot)
    )
      return start;
    return -1;
  }
}

function readComment(input: InputStream) {
  while (!isLineEnd(input.next)) input.advance();
  input.acceptToken(Comment);
}

// Reads a double-quoted string, where `\` escapes the next character. A string
// that isn't closed on its line is read as a comment instead, since that's
// what an old-style trailing comment looks like.
function readDoubleQuoted(input: InputStream, start: number) {
  for (let i = start + 1; ; i++) {
    const ch = input.peek(i);
    if (isLineEnd(ch)) break;
    if (ch == Ch.Backslash) {
      if (isLineEnd(input.peek(i + 1))) break;
      i++;
    } else if (ch == Ch.Quote) {
      input.acceptToken(doubleQuoted, i + 1);
      return;
    }
  }
  readComment(input);
}

// Counts the brackets open at each point. A line break inside a bracket
// doesn't end the command, as Vim9 script allows.
export const bracketDepth = new ContextTracker<number>({
  start: 0,
  shift(depth, term, _stack, input) {
    if (term == RawArgs) return depth;
    const ch = input.next;
    if (ch == Ch.ParenL || ch == Ch.BracketL || ch == Ch.BraceL) return depth + 1;
    if (ch == Ch.Hash && input.peek(1) == Ch.BraceL) return depth + 1;
    if (ch == Ch.ParenR || ch == Ch.BracketR || ch == Ch.BraceR) return Math.max(0, depth - 1);
    return depth;
  },
  hash: (depth) => depth,
});

export const lineTokens = new ExternalTokenizer(
  (input: InputStream, stack: Stack) => {
    const ch = input.next;

    if (ch == Ch.Newline || ch == Ch.Return) {
      const after = pastBreak(input, 0);
      const carried = continuedLine(input, after);
      if (carried >= 0) input.acceptToken(continuation, carried);
      else if (stack.context > 0) input.acceptToken(continuation, after);
      else input.acceptToken(newline, after);
      return;
    }

    if (
      stack.canShift(RawArgs) &&
      !isBlank(ch) &&
      !isLineEnd(ch) &&
      ch != Ch.Bar &&
      !(ch == Ch.Bang && isLetter(input.peek(-1)))
    ) {
      input.acceptToken(RawArgs, lineEnd(input, 0));
      return;
    }

    if (ch == Ch.Quote) {
      const comment =
        !stack.canShift(doubleQuoted) || (atLineStart(input) && stack.canShift(newline));
      if (comment) readComment(input);
      else readDoubleQuoted(input, 0);
      return;
    }

    if (ch == Ch.Dollar && input.peek(1) == Ch.Quote && stack.canShift(doubleQuoted)) {
      readDoubleQuoted(input, 1);
      return;
    }

    if (ch == Ch.Hash) {
      const before = input.peek(-1);
      if (input.peek(1) != Ch.BraceL && (isBlank(before) || isLineEnd(before))) readComment(input);
      return;
    }

    if (ch == Ch.Dot) {
      const before = input.peek(-1);
      if (
        isLetter(input.peek(1)) &&
        (isWordChar(before) || before == Ch.ParenR || before == Ch.BracketR || before == Ch.BraceR) &&
        stack.canShift(memberDot)
      )
        input.acceptToken(memberDot, 1);
    }
  },
  { contextual: true },
);

// Each command word, with the shortest abbreviation Vim accepts for it.
const commandWords: [string, number, number][] = [
  ["let", 3, kw_let],
  ["const", 4, kw_const],
  ["var", 3, kw_var],
  ["final", 5, kw_final],
  ["unlet", 3, kw_unlet],
  ["return", 4, kw_return],
  ["call", 3, kw_call],
  ["eval", 2, kw_eval],
  ["throw", 2, kw_throw],
  ["echo", 2, kw_echo],
  ["echon", 5, kw_echo],
  ["echomsg", 5, kw_echo],
  ["echoerr", 5, kw_echo],
  ["echowindow", 5, kw_echo],
  ["echoconsole", 7, kw_echo],
  ["execute", 3, kw_execute],
  ["break", 4, kw_break],
  ["continue", 3, kw_continue],
  ["if", 2, kw_if],
  ["elseif", 5, kw_elseif],
  ["else", 2, kw_else],
  ["endif", 2, kw_endif],
  ["for", 3, kw_for],
  ["in", 2, kw_in],
  ["endfor", 5, kw_endfor],
  ["while", 2, kw_while],
  ["endwhile", 4, kw_endwhile],
  ["try", 3, kw_try],
  ["catch", 3, kw_catch],
  ["finally", 4, kw_finally],
  ["endtry", 4, kw_endtry],
  ["function", 2, kw_function],
  ["endfunction", 4, kw_endfunction],
  ["def", 3, kw_def],
  ["enddef", 6, kw_enddef],
  ["class", 5, kw_class],
  ["endclass", 8, kw_endclass],
  ["range", 5, kw_range],
  ["abort", 5, kw_abort],
  ["dict", 4, kw_dict],
  ["closure", 7, kw_closure],
  ["is", 2, kw_is],
  ["is#", 3, kw_is],
  ["isnot", 5, kw_isnot],
  ["isnot#", 6, kw_isnot],
];

const keywordMap: Map<string, number> = new Map();
for (const [word, min, term] of commandWords)
  for (let len = min; len <= word.length; len++) {
    const short = word.slice(0, len);
    if (!keywordMap.has(short)) keywordMap.set(short, term);
  }

// Ex commands whose arguments the grammar keeps as plain text. Commands that
// share a name with a built-in function, such as `sort` and `map`, are left
// out so that a Vim9 statement such as `sort(items)` still reads as a call.
export const rawCommands = [
  "normal", "set", "setlocal", "setglobal", "scriptencoding", "scriptversion",
  "syntax", "highlight", "autocmd", "augroup", "command", "filetype", "source",
  "runtime", "packadd", "redraw", "sleep", "lockvar",
  "unlockvar", "vim9script", "defcompile", "finish", "echohl", "delfunction",
  "nnoremap", "vnoremap", "inoremap", "xnoremap", "onoremap", "cnoremap",
  "tnoremap", "noremap", "nmap", "vmap", "imap", "xmap", "omap", "cmap", "tmap",
  "unmap", "nunmap", "vunmap", "iunmap", "abbreviate", "iabbrev", "cabbrev",
  "colorscheme", "compiler", "doautocmd", "startinsert", "stopinsert", "wincmd",
  "language", "messages", "redir", "wincmd", "edit", "write", "quit", "wq",
  "buffer", "bdelete", "tabnew", "vsplit", "cd", "lcd", "retab", "undo",
  "nohlsearch", "debug", "breakadd", "profile", "import", "export",
];

// Words that go in front of another command and change how it runs, as in
// `silent! call Setup()`.
export const commandModifiers = [
  "silent", "unsilent", "keepjumps", "keeppatterns", "keepalt", "keepmarks",
  "noautocmd", "verbose", "sandbox", "lockmarks", "noswapfile", "vertical",
  "aboveleft", "belowright", "botright", "topleft", "tab", "legacy", "vim9cmd",
];

for (const word of rawCommands) keywordMap.set(word, CommandName);
keywordMap.set("hi", CommandName);
keywordMap.set("au", CommandName);
keywordMap.set("aug", CommandName);
keywordMap.set("com", CommandName);
keywordMap.set("norm", CommandName);
for (const word of commandModifiers) keywordMap.set(word, kw_modifier);
keywordMap.set("sil", kw_modifier);
keywordMap.set("se", CommandName);
keywordMap.set("setl", CommandName);
keywordMap.set("syn", CommandName);

// Command words are keywords only where the parser can take one. Elsewhere
// they stay names, so `range(5)` and `call(F, [])` read as calls.
export function keywords(value: string, stack: Stack) {
  const term = keywordMap.get(value);
  return term != null && stack.canShift(term) ? term : -1;
}
