import { join } from "node:path";

export function rendererTestRunner(path: string, source: string): "bun" | "node" {
  return path.endsWith(".test.tsx") || /(?:from\s+|import\s*)["']bun:test["']/u.test(source)
    ? "bun"
    : "node";
}

export async function testProductRenderer(root: string) {
  const cwd = join(root, "apps/web");
  const files = new Set<string>();
  for (const pattern of ["src/**/*.test.ts", "src/**/*.test.tsx", "electron/**/*.test.ts", "electron/**/*.test.tsx", "local-runtime/*.test.mjs"]) {
    for await (const path of new Bun.Glob(pattern).scan({ cwd, onlyFiles: true })) files.add(path);
  }
  const nodeTests: string[] = [];
  const bunTests: string[] = [];
  for (const path of [...files].sort()) {
    const source = await Bun.file(join(cwd, path)).text();
    (rendererTestRunner(path, source) === "bun" ? bunTests : nodeTests).push(path);
  }
  if (!files.size) throw new Error("No adopted renderer or local runtime tests were found.");
  const node = Bun.which("node");
  if (nodeTests.length && !node) throw new Error("Node.js is required for the upstream renderer tests.");
  let failedBatches = 0;
  const run = async (args: string[]) => {
    const child = Bun.spawn(args, { cwd, stdout: "inherit", stderr: "inherit", stdin: "ignore" });
    const code = await child.exited;
    if (code) failedBatches++;
  };
  // Upstream Node tests depend on Node's test-module mocking and timers. One
  // worker at a time keeps the validation from overwhelming a small Mac.
  for (let offset = 0; offset < nodeTests.length; offset += 32) {
    await run([node!, "--experimental-strip-types", "--experimental-test-module-mocks", "--test", "--test-concurrency=1", ...nodeTests.slice(offset, offset + 32)]);
  }
  // Bun/TSX tests often replace window or document; isolate their globals.
  for (const path of bunTests) await run([process.execPath, "--smol", "test", path]);
  if (failedBatches) throw new Error(`Product renderer tests failed in ${failedBatches} batch(es).`);
}

if (import.meta.main) await testProductRenderer(join(import.meta.dir, ".."));
