import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANVAS_SIZE = 1024;
const TILE_SIZE = 824;
const TILE_INSET = (CANVAS_SIZE - TILE_SIZE) / 2;

/** Generate application and template icons for the native host. */
export async function generateIcons(desktop: string): Promise<void> {
  const sharp = (await import("sharp")).default;
  const iconSource = join(desktop, "assets/app-icon-macos.png");
  const metadata = await sharp(iconSource).metadata();
  if (!metadata.width || metadata.width !== metadata.height)
    throw new Error("Application artwork must be square.");
  // Fit the full-bleed square artwork into the macOS tile; alpha outside the mask never enters ICNS.
  const artwork = await sharp(iconSource).resize(TILE_SIZE, TILE_SIZE).png().toBuffer();
  const tile = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}"><rect x="${TILE_INSET}" y="${TILE_INSET}" width="${TILE_SIZE}" height="${TILE_SIZE}" rx="185" fill="#fff0e6"/></svg>`,
  );
  const rim = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}"><rect x="${TILE_INSET + 2}" y="${TILE_INSET + 2}" width="${TILE_SIZE - 4}" height="${TILE_SIZE - 4}" rx="183" fill="none" stroke="rgba(24,20,16,0.08)" stroke-width="4"/></svg>`,
  );
  const icon = await sharp({
    create: { width: CANVAS_SIZE, height: CANVAS_SIZE, channels: 4, background: "#00000000" },
  })
    .composite([
      { input: tile },
      { input: artwork, left: TILE_INSET, top: TILE_INSET },
      { input: rim },
      { input: join(desktop, "assets/macos-icon-mask.svg"), blend: "dest-in" },
    ])
    .png()
    .toBuffer();
  const png = join(desktop, "dist/app-icon.png");
  await writeFile(png, icon);
  {
    const output = await mkdtemp(join(tmpdir(), "ngertiin-icons-"));
    try {
      const tauri = Bun.resolveSync("@tauri-apps/cli/tauri.js", desktop);
      const convert = Bun.spawn([process.execPath, tauri, "icon", png, "--output", output], {
        stdout: "ignore",
        stderr: "inherit",
      });
      if (await convert.exited) throw new Error("The application icon could not be generated.");
      for (const name of ["icon.ico", "32x32.png", "128x128.png", "128x128@2x.png"])
        await copyFile(join(output, name), join(desktop, "dist", name));
      if (process.platform === "darwin")
        await copyFile(join(output, "icon.icns"), join(desktop, "dist/app.icns"));
    } finally {
      await rm(output, { recursive: true, force: true });
    }
  }
  // The menu bar uses monochrome templates (alpha only) in both system appearances.
  const line =
    'fill="none" stroke="black" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"';
  const bubble = `<path d="M11 5.5h14a6.5 6.5 0 0 1 6.5 6.5v7a6.5 6.5 0 0 1-6.5 6.5H17l-6 5v-5A6.5 6.5 0 0 1 4.5 19v-7A6.5 6.5 0 0 1 11 5.5z" ${line}/>`;
  const letter = `<path d="M13.5 20.5V10.5l9 10V10.5" ${line}/>`;
  const dots = (lifted: number) =>
    [12, 18, 24]
      .map((x, index) =>
        index === lifted
          ? `<circle cx="${x}" cy="14" r="2.6"/>`
          : `<circle cx="${x}" cy="15.5" r="2" opacity="0.5"/>`,
      )
      .join("");
  const tray = {
    tray: bubble + letter,
    "tray-attention": `<mask id="m"><rect width="36" height="36" fill="white"/><circle cx="29.5" cy="7" r="8.5"/></mask><g mask="url(#m)">${bubble}${letter}</g><circle cx="29.5" cy="7" r="5.5"/>`,
    "tray-offline": `<g opacity="0.4">${bubble}${letter}</g>`,
    "tray-working-0": bubble + dots(0),
    "tray-working-1": bubble + dots(1),
    "tray-working-2": bubble + dots(2),
  };
  for (const [name, body] of Object.entries(tray))
    await writeFile(
      join(desktop, `dist/${name}.png`),
      await sharp(
        Buffer.from(`<svg width="36" height="36" xmlns="http://www.w3.org/2000/svg">${body}</svg>`),
      )
        .png()
        .toBuffer(),
    );
}
