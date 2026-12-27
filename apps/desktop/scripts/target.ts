import { open } from "node:fs/promises";

export const targets = {
  "darwin-arm64": {
    archive: "darwin-arm64.tar.gz",
    sha256: "e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d",
    programs: ["node", "openab", "cua-permission", "mac-screen-host"],
  },
  "linux-x64": {
    archive: "linux-x64.tar.gz",
    sha256: "c54118104acc524633b5abe106bbf44a53126ec8b4e5fa105cb92b5d7de8a1a1",
    programs: ["node", "openab"],
  },
  "win32-x64": {
    archive: "win-x64.zip",
    sha256: "4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3",
    programs: ["node.exe", "openab.exe"],
  },
} as const;

export type Platform = keyof typeof targets;
export function platform(): Platform {
  const key = `${process.platform}-${process.arch}`;
  if (!Object.hasOwn(targets, key)) throw new Error(`Unsupported desktop target: ${key}`);
  return key as Platform;
}

// Validate the actual installed bytes, including the machine field. A filename
// or the architecture running the verification script does not identify a binary.
export async function verifyExecutable(file: string, os: Platform) {
  const handle = await open(file, "r");
  try {
    const header = Buffer.alloc(64);
    if ((await handle.read(header, 0, 64, 0)).bytesRead === 64) {
      if (
        os === "linux-x64" &&
        header.readUInt32BE() === 0x7f454c46 &&
        header[4] === 2 &&
        header[5] === 1 &&
        header.readUInt16LE(18) === 62
      )
        return;
      if (
        os === "darwin-arm64" &&
        header.readUInt32LE() === 0xfeedfacf &&
        header.readUInt32LE(4) === 0x100000c
      )
        return;
      if (os === "win32-x64" && header.toString("ascii", 0, 2) === "MZ") {
        const offset = header.readUInt32LE(60);
        if (
          (await handle.read(header, 0, 26, offset)).bytesRead === 26 &&
          header.readUInt32LE() === 0x4550 &&
          header.readUInt16LE(4) === 0x8664 &&
          header.readUInt16LE(24) === 0x20b
        )
          return;
      }
    }
    throw new Error(`Unexpected executable architecture for ${os}: ${file}`);
  } finally {
    await handle.close();
  }
}
