import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceClosureHash } from "./runtime";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map(
      async (root) => await rm(root, { recursive: true, force: true }),
    ),
  );
});

describe("authority-scoped source identity", () => {
  test("ignores unrelated files but changes for included files and regions", async () => {
    const root = await mkdtemp(join(tmpdir(), "mujica-source-identity-"));
    temporaryRoots.push(root);
    const included = join(root, "included.ts");
    const regional = join(root, "regional.ts");
    const unrelated = join(root, "unrelated.ts");
    await writeFile(included, "export const included = 1;\n");
    await writeFile(
      regional,
      [
        "// authority-source:judge:start",
        "export const decision = 'KEEP';",
        "// authority-source:judge:end",
        "export const presentation = 'first';",
        "",
      ].join("\n"),
    );
    await writeFile(unrelated, "export const unrelated = 1;\n");

    const hash = async () => await sourceClosureHash(
      root,
      "test-authority",
      ["included.ts"],
      [{ path: "regional.ts", name: "judge" }],
    );
    const initial = await hash();

    await writeFile(unrelated, "export const unrelated = 2;\n");
    expect(await hash()).toBe(initial);

    await writeFile(
      regional,
      [
        "// authority-source:judge:start",
        "export const decision = 'KEEP';",
        "// authority-source:judge:end",
        "export const presentation = 'second';",
        "",
      ].join("\n"),
    );
    expect(await hash()).toBe(initial);

    await writeFile(included, "export const included = 2;\n");
    expect(await hash()).not.toBe(initial);

    await writeFile(included, "export const included = 1;\n");
    await writeFile(
      regional,
      [
        "// authority-source:judge:start",
        "export const decision = 'REVERT';",
        "// authority-source:judge:end",
        "export const presentation = 'second';",
        "",
      ].join("\n"),
    );
    expect(await hash()).not.toBe(initial);
  });

  test("rejects missing or malformed authority markers", async () => {
    const root = await mkdtemp(join(tmpdir(), "mujica-source-identity-"));
    temporaryRoots.push(root);
    await writeFile(join(root, "regional.ts"), "export const value = 1;\n");
    await expect(
      sourceClosureHash(
        root,
        "test-authority",
        [],
        [{ path: "regional.ts", name: "judge" }],
      ),
    ).rejects.toThrow("missing or malformed");
  });
});
