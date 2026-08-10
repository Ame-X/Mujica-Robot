import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

async function markdownFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && !entry.isSymbolicLink()) files.push(...await markdownFiles(path));
    else if (entry.isFile() && entry.name.endsWith(".md")) files.push(path);
  }
  return files;
}

async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function localTargets(markdown: string): string[] {
  const targets: string[] = [];
  const inline = /!?\[[^\]]*\]\(([^)]+)\)/g;
  const reference = /^\s*\[[^\]]+\]:\s+(\S+)/gm;
  for (const match of markdown.matchAll(inline)) targets.push(match[1]!.trim());
  for (const match of markdown.matchAll(reference)) targets.push(match[1]!.trim());
  return targets.filter((target) => {
    const normalized = target.replace(/^<|>$/g, "");
    return !normalized.startsWith("#")
      && !/^(?:https?:|mailto:|data:|javascript:)/i.test(normalized);
  });
}

function targetPath(source: string, rawTarget: string): string {
  let target = rawTarget.replace(/^<|>$/g, "");
  const titleStart = target.search(/\s+["']/);
  if (titleStart >= 0) target = target.slice(0, titleStart);
  target = target.split("#", 1)[0]!;
  return resolve(dirname(source), decodeURIComponent(target));
}

const sources = [
  join(root, "README.md"),
  join(root, "AGENTS.md"),
  join(root, "PLANS.md"),
  ...await markdownFiles(join(root, "docs")),
  ...await markdownFiles(join(root, "plans")),
].sort();

const failures: string[] = [];
let localLinkCount = 0;
for (const source of sources) {
  const markdown = await readFile(source, "utf8");
  for (const target of localTargets(markdown)) {
    localLinkCount += 1;
    const path = targetPath(source, target);
    if (!(await exists(path))) {
      failures.push(`${relative(root, source)}: missing local link target '${target}'`);
    }
  }
}

const docsIndex = await readFile(join(root, "docs", "README.md"), "utf8");
for (const path of await markdownFiles(join(root, "docs", "design"))) {
  const expected = `design/${relative(join(root, "docs", "design"), path)}`;
  if (!docsIndex.includes(expected)) failures.push(`docs/README.md: does not index '${expected}'`);
}

const plansIndex = await readFile(join(root, "PLANS.md"), "utf8");
for (const path of await markdownFiles(join(root, "plans"))) {
  const expected = `plans/${relative(join(root, "plans"), path)}`;
  const count = plansIndex.split(expected).length - 1;
  if (count !== 1) failures.push(`PLANS.md: expected exactly one index entry for '${expected}', found ${count}`);
}

if (failures.length > 0) {
  console.error(`Documentation audit failed with ${failures.length} issue(s):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Documentation audit passed: ${sources.length} Markdown files, ${localLinkCount} local links, complete design and Plan indexes.`);
