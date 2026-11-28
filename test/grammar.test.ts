// The grammar has an external tokenizer, so these tests read the parser from
// the built package in dist/. Run `bun run test`, which builds it first.

import { fileTests } from "@lezer/generator/dist/test";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { describe, test } from "bun:test";
import { vimscriptLanguage } from "../dist/index.js";

const caseDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "cases");
const parser = vimscriptLanguage.parser;

for (const file of fs.readdirSync(caseDir)) {
  if (!/\.txt$/.test(file)) continue;

  const name = /^[^\.]*/.exec(file)![0];
  describe(name, () => {
    const contents = fs.readFileSync(path.join(caseDir, file), "utf8");
    for (const { name, run } of fileTests(contents, file)) test(name, () => run(parser));
  });
}
