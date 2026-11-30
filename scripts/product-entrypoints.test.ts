import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rendererTestRunner, testProductRenderer } from "./test-product-renderer";

test("default validation targets the adopted product and native account client", async () => {
  const scripts = (await Bun.file(new URL("../package.json", import.meta.url)).json()).scripts;
  expect(scripts["build:web-client"]).toContain("build:product:web");
  expect(scripts["typecheck:server"]).toContain("product/apps/backend");
  expect(scripts["typecheck:web-client"]).toContain("product/apps/desktop");
  expect(scripts["test:server"]).toContain("product/apps/backend");
  expect(scripts["test:web-client"]).toContain("test-product-renderer.ts");
  expect(scripts.typecheck).toContain("typecheck:desktop");
  expect(scripts.check).toContain("test:desktop");
  expect(scripts["install:desktop"]).toContain("install:local");
  expect(scripts["build:web-client:legacy"]).toBeUndefined();
});

test("renderer validation preserves the real runner for upstream Node mocks and Bun UI tests", () => {
  expect(rendererTestRunner("src/panel.test.ts", "import {test,mock} from 'node:test'\nmock.timers.enable()")).toBe("node");
  expect(rendererTestRunner("src/attachments.test.ts", "import {test} from 'bun:test'")).toBe("bun");
  expect(rendererTestRunner("src/Component.test.tsx", "import {test} from 'node:test'")).toBe("bun");
});

test("product renderer validation actually discovers and runs both test formats", async () => {
  const root = await mkdtemp(join(tmpdir(), "ngertiin-product-tests-"));
  const desktop = join(root, "product/apps/desktop");
  try {
    await mkdir(join(desktop, "src"), { recursive: true });
    await writeFile(join(desktop, "src/native.test.ts"), `
      import { test } from 'node:test';
      import { writeFileSync } from 'node:fs';
      test('Node format', () => writeFileSync('node-passed.flag', 'node'));
    `);
    await writeFile(join(desktop, "src/view.test.tsx"), `
      import { test } from 'bun:test';
      import { writeFileSync } from 'node:fs';
      test('Bun TSX format', () => writeFileSync('bun-passed.flag', 'bun'));
    `);
    await testProductRenderer(root);
    expect(await readFile(join(desktop, "node-passed.flag"), "utf8")).toBe("node");
    expect(await readFile(join(desktop, "bun-passed.flag"), "utf8")).toBe("bun");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
