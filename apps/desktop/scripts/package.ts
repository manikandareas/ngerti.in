import { buildDesktop } from "./build";
import { installDesktopPackage, quitInstalledDesktop } from "./install-package";
import { verifyPackage } from "./verify-package";

await buildDesktop(true);
if (process.argv.includes("--install")) {
  const installed = await installDesktopPackage({ beforeReplace: quitInstalledDesktop });
  console.log(`Installed and verified Tauri application: ${installed}`);
} else await verifyPackage();
console.log(
  "Tauri application: apps/desktop/src-tauri/target/release/bundle/macos/Ngertiin Tauri.app",
);
