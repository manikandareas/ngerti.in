import { mkdir } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { desktop, run } from "./toolchain";

export async function offlineProvider(folder: string, env: NodeJS.ProcessEnv) {
  const windows = process.platform === "win32";
  const bin = join(folder, ".local", "bin");
  await mkdir(bin, { recursive: true });
  const program = join(bin, windows ? "opencode.exe" : "opencode");
  await run(
    [
      process.execPath,
      "build",
      "--compile",
      "--no-compile-autoload-dotenv",
      "--no-compile-autoload-bunfig",
      join(desktop, "tests/native/offline-acp.mjs"),
      "--outfile",
      program,
    ],
    folder,
  );
  // A Windows process can supply "Path" instead of "PATH". Spreading
  // process.env loses case-insensitive lookup. Never emit both keys.
  const searchPath = Object.keys(env).find((key) => key.toUpperCase() === "PATH");
  if (!searchPath || !env[searchPath]) throw Error("Missing test executable search path.");
  env[searchPath] = bin + delimiter + env[searchPath];
  return bin;
}
