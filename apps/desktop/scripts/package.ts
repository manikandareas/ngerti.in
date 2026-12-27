import { join } from "node:path";
import { buildDesktop } from "./build";
import { installDesktopPackage, quitInstalledDesktop } from "./install-package";
import { native, run } from "./toolchain";
import { installer, verifyInstalled, verifyPackage } from "./verify-package";

await buildDesktop(true);
await verifyPackage();
const install = process.argv.includes("--install");
if (process.platform === "darwin") {
  if (install) {
    const installed = await installDesktopPackage({ beforeReplace: quitInstalledDesktop });
    console.log(`Installed and verified Tauri application: ${installed}`);
  } else console.log(join(native, "target/release/bundle/macos/Ngertiin.app"));
} else {
  const file = await installer();
  console.log(`Tauri installer: ${file}`);
  if (install) {
    if (process.platform === "win32") {
      const dest = join(process.env.LOCALAPPDATA ?? "", "Ngertiin");
      await run([file, "/S", `/D=${dest}`]);
      await verifyInstalled(dest);
    } else {
      await run(["sudo", "apt-get", "install", "--reinstall", file]);
      await verifyInstalled("/");
    }
  }
}
