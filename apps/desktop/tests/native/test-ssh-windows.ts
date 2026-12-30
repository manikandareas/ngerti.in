// Use a real POSIX bootstrap target on the hosted Windows builder.
// WSL 1 shares loopback with Windows. It is not a desktop dependency.
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { freePort } from "../../scripts/installed-fixture";
import { cargo, native, run } from "../../scripts/toolchain";

if (
  process.platform !== "win32" ||
  process.env.RUNNER_ENVIRONMENT !== "github-hosted" ||
  !process.env.RUNNER_TEMP ||
  !process.env.SystemRoot
)
  throw Error("The SSH target requires a disposable Windows runner.");
const system = join(process.env.SystemRoot, "System32");
const wsl = join(system, "wsl.exe");
const guest = `NgertiinSSH-${randomUUID()}`;
const dir = await mkdtemp(join(process.env.RUNNER_TEMP, "ssh-"));
const target = [wsl, "-d", guest, "-u", "root", "--cd", "/", "--exec"];
const archive = join(dir, "ubuntu.tar");
const port = await freePort();
let imported = false;
let daemon: Bun.Subprocess | undefined;
function publicKey(text: string) {
  const match = /^ssh-ed25519 ([a-zA-Z0-9+/=]{68})(?:\s|$)/m.exec(text);
  if (!match?.[1]) throw Error("No public key from the temporary SSH host.");
  return match[1];
}
try {
  const url =
    "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.5-base-amd64.tar.gz";
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw Error("Could not get the Ubuntu SSH test image.");
  const compressed = new Uint8Array(await response.arrayBuffer());
  if (
    createHash("sha256").update(compressed).digest("hex") !==
    "e77b6f10c2590cef872b33ee9f635a0e3fd1f57fb074c0e52b5c7f56147a0c86"
  )
    throw Error("The Ubuntu Base test image differs from the pinned checksum.");
  await writeFile(archive, gunzipSync(compressed));
  await run([wsl, "--import", guest, join(dir, "target"), archive, "--version", "1"], dir);
  imported = true;
  await run(
    [
      join(system, "OpenSSH", "ssh-keygen.exe"),
      "-qt",
      "ed25519",
      "-N",
      "",
      "-f",
      join(dir, "client"),
    ],
    dir,
  );
  const key = publicKey(await readFile(join(dir, "client.pub"), "utf8"));
  const setup = Bun.spawn([...target, "/bin/sh", "-s", "--", String(port), key], {
    cwd: dir,
    stdin: Bun.file(join(import.meta.dir, "ssh-target.sh")),
    stdout: "pipe",
    stderr: "inherit",
  });
  const hostKey = await new Response(setup.stdout).text();
  if (await setup.exited) throw Error("The disposable SSH target could not start.");
  await writeFile(join(dir, "host.pub"), `ssh-ed25519 ${publicKey(hostKey)}\n`);
  const base = dir.replaceAll("\\", "/");
  await writeFile(
    join(dir, "client_config"),
    `Host 127.0.0.1
  User fixture
  IdentityFile "${base}/client"
  IdentitiesOnly yes
  UserKnownHostsFile "${base}/known"
  GlobalKnownHostsFile none
  CheckHostIP yes
`,
  );
  daemon = Bun.spawn([...target, "/usr/sbin/sshd", "-D", "-e", "-f", "/etc/ssh/fixture.conf"], {
    cwd: dir,
    stdout: "ignore",
    stderr: "ignore",
  });
  await run(
    [
      ...target,
      "/bin/sh",
      "-c",
      "for i in $(seq 1 60); do test -s /run/fixture.pid && exit 0; sleep .15; done; exit 1",
    ],
    dir,
  );
  if (daemon.exitCode !== null) throw Error("The disposable SSH daemon exited early.");
  await run(
    [cargo, "test", "--locked", "--lib", "openssh_to_disposable_unix", "--", "--ignored"],
    native,
    {
      ...process.env,
      NGERTIIN_TEST_SSH: dir,
      NGERTIIN_TEST_SSH_PORT: String(port),
    },
  );
} finally {
  if (imported) {
    try {
      await run([wsl, "--terminate", guest], dir);
    } finally {
      await run([wsl, "--unregister", guest], dir);
    }
  }
  if (daemon) await daemon.exited;
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
}
