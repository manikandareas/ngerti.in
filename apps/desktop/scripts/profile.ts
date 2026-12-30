import { execFileSync } from "node:child_process";
import {
  accessSync,
  constants,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";

export type Profile = {
  version: 2;
  managerId: string;
  serverOrigin: string;
  serverCertificate?: string;
  initialPath?: string;
  projectRoot: string;
  uiPort: number;
};
// Preserve the original profile location across the application display-name change.
export function desktopHome(): string {
  return resolve(
    process.env.NGERTIIN_DESKTOP_HOME ??
      join(
        process.platform === "darwin"
          ? join(homedir(), "Library/Application Support")
          : process.platform === "win32"
            ? (process.env.APPDATA ?? join(homedir(), "AppData/Roaming"))
            : process.env.XDG_DATA_HOME || join(homedir(), ".local/share"),
        "Ngertiin Tauri",
      ),
  );
}
// Match the native profile boundary. Only the owner, SYSTEM and Administrators
// may access the directory. Use a constant script and pass paths as data.
function windowsProfile(path: string, create = false) {
  const system = process.env.SystemRoot;
  if (!system) throw new Error("Windows system directory unavailable.");
  execFileSync(
    join(system, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `
    $ErrorActionPreference = 'Stop'
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $path = $env:NGERTIIN_PROFILE_PATH
    if ([IO.Directory]::Exists($path)) {
      $acl = [IO.Directory]::GetAccessControl($path)
    } else {
      $acl = [IO.File]::GetAccessControl($path)
    }
    $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    if ($env:NGERTIIN_NEW_ENTRY -eq 'yes' -and ($owner -in @($me.Value,'S-1-5-32-544'))) {
      $directory = [IO.Directory]::Exists($path)
      $inherit = if ($directory) { 'ContainerInherit,ObjectInherit' } else { 'None' }
      $acl.SetOwner($me)
      $acl.SetAccessRuleProtection($true,$false)
      $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($me,'FullControl',$inherit,'None','Allow'))
      if ($directory) {
        [IO.Directory]::SetAccessControl($path,$acl)
        $acl = [IO.Directory]::GetAccessControl($path)
      } else {
        [IO.File]::SetAccessControl($path,$acl)
        $acl = [IO.File]::GetAccessControl($path)
      }
    }
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $me.Value) { throw 'Invalid profile owner' }
    foreach ($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
      if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin @($me.Value,'S-1-5-18','S-1-5-32-544')) { throw 'Unsafe profile access' }
    }`,
    ],
    {
      env: {
        ...process.env,
        NGERTIIN_PROFILE_PATH: path,
        NGERTIIN_NEW_ENTRY: create ? "yes" : "no",
      },
      stdio: "pipe",
    },
  );
}
export function privateJson<T>(path: string): T {
  const info = lstatSync(path);
  if (
    !info.isFile() ||
    info.nlink !== 1 ||
    info.isSymbolicLink() ||
    (process.platform !== "win32" && (info.mode & 0o077) !== 0) ||
    info.size > 65536
  )
    throw new Error("Private configuration has invalid permissions or format.");
  if (process.platform === "win32") windowsProfile(path);
  return JSON.parse(readFileSync(path, "utf8"));
}
export function writePrivate(path: string, value: unknown): void {
  const temporary = `${path}.${crypto.randomUUID()}`;
  writeFileSync(temporary, "", { mode: 0o600, flag: "wx" });
  try {
    if (process.platform === "win32") windowsProfile(temporary, true);
    writeFileSync(temporary, JSON.stringify(value, null, 2));
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}
export function loadProfile(home = desktopHome()): Profile {
  const profile = privateJson<Profile>(join(home, "profile.json"));
  const allowed = [
    "version",
    "managerId",
    "serverOrigin",
    "serverCertificate",
    "initialPath",
    "projectRoot",
    "uiPort",
  ];
  if (
    profile.version !== 2 ||
    !/^[a-f0-9-]{36}$/.test(profile.managerId) ||
    Object.keys(profile).some((key) => !allowed.includes(key)) ||
    !Number.isInteger(profile.uiPort) ||
    profile.uiPort < 1024 ||
    profile.uiPort > 65535 ||
    !isAbsolute(profile.projectRoot) ||
    (profile.serverCertificate && !isAbsolute(profile.serverCertificate)) ||
    (profile.initialPath && !/^\/invitations\/[a-f0-9-]{36}$/.test(profile.initialPath))
  )
    throw new Error(
      "The desktop profile is invalid. Run setup:desktop with an account-authenticated server.",
    );
  validateServerOrigin(profile.serverOrigin);
  return profile;
}
export function validateServerOrigin(value: string) {
  const url = new URL(value);
  const loopback =
    process.env.APP_ENV !== "production" &&
    url.protocol === "http:" &&
    url.hostname === "127.0.0.1" &&
    !!url.port;
  if (
    (url.protocol !== "https:" && !loopback) ||
    url.origin !== value ||
    url.username ||
    url.password
  )
    throw new Error(
      "Select one canonical HTTPS origin; development also supports IPv4 loopback HTTP.",
    );
  return value;
}
export function findExecutable(command: string | undefined): string | undefined {
  if (!command) return undefined;
  if (process.platform === "win32" && !/\.exe$/i.test(command)) command += ".exe";
  const candidates = isAbsolute(command)
    ? [command]
    : [
        ...(process.env.PATH ?? "").split(delimiter).filter(isAbsolute),
        ...(process.platform === "win32"
          ? []
          : [
              "/opt/homebrew/bin",
              "/usr/local/bin",
              join(homedir(), ".bun/bin"),
              "/usr/bin",
              "/bin",
            ]),
      ].map((p) => join(p, command));
  return candidates.find((p) => {
    try {
      accessSync(p, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}
export function prepareHome(home = desktopHome()): string {
  const created = mkdirSync(home, { recursive: true, mode: 0o700 });
  const info = lstatSync(home);
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (process.platform !== "win32" && (info.mode & 0o077) !== 0)
  )
    throw new Error("The desktop data directory must be private (0700).");
  if (process.platform === "win32") windowsProfile(home, !!created);
  return home;
}
