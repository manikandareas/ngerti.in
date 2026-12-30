import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PROJECT_FILE_PROGRAM } from "../../server/src/lib/agent/projects/file-program";
import { layoutProgram } from "../../server/src/lib/agent/projects/layout-command-program";
import { contextProgram } from "../../server/src/lib/agent/projects/pull-context-program";
import { discoveryProgram } from "../../server/src/lib/agent/projects/repositories-program";
import { retentionProgram } from "../../server/src/lib/agent/projects/retention-command-program";

// Install the same fixed programs used by the server's Unix adapter. Only
// parameters cross the tunnel, including edits too large for Windows argv.
const programs = {
  "project-file.mjs": PROJECT_FILE_PROGRAM,
  "project-layout.cjs": layoutProgram,
  "project-retention.cjs": retentionProgram,
  "project-discover.mjs": discoveryProgram,
  "project-pull-context.cjs": contextProgram,
};
export const projectAssets = ["project-host.mjs", ...Object.keys(programs)];

export async function installProjectPrograms(directory: string) {
  await Promise.all(
    Object.entries(programs).map(([name, program]) => {
      const fs = name.endsWith(".cjs") ? "require('node:fs')" : "(await import('node:fs'))";
      return writeFile(
        join(directory, name),
        `process.argv.push(${fs}.readFileSync(0,'utf8'));\n${program}\n`,
      );
    }),
  );
}
