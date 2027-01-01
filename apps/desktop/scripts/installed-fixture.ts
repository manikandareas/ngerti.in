// The account service is a separate process. Test-only TLS trust is scoped to a
// disposable profile. Neither the private CA nor the development inbox is exported.
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { storageFixture } from "./installed-storage";
import { prepareHome, writePrivate } from "./profile";
import { platform } from "./target";
import { root, tarProgram } from "./toolchain";

const mongo = {
  "win32-x64": [
    "windows/mongodb-windows-x86_64-8.0.12.zip",
    "d1b4a8ce75f0d474218768facb91f07b7de6d3d8126f3732c90d72978639049a",
  ],
  "linux-x64": [
    "linux/mongodb-linux-x86_64-ubuntu2404-8.0.12.tgz",
    "7665edf8ec6f0da2515c49f784da22619f686fffed990a7696c5365ee9d334b3",
  ],
  "darwin-arm64": [
    "osx/mongodb-macos-arm64-8.0.12.tgz",
    "f5215f45b2165573eea71bea99096469c99cb61c9cbbce34548ba908d05fec4c",
  ],
} as const;

export async function until<T>(
  step: string,
  read: () => Promise<T | null | undefined | false>,
  ms = 30_000,
): Promise<T> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await Bun.sleep(300);
  }
  throw new Error(`Timed out waiting for ${step}.`);
}

export function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      server.close(() => {
        if (!addr || typeof addr === "string") reject(new Error("No ephemeral port"));
        else resolve(addr.port);
      });
    });
  });
}
async function command(cwd: string, args: string[], env?: NodeJS.ProcessEnv) {
  const process = Bun.spawn(args, { cwd, stdout: "ignore", stderr: "ignore", env });
  if ((await process.exited) !== 0) throw new Error(`Test prerequisite failed: ${args[0]}.`);
}

async function mongoServer(folder: string) {
  if (process.env.NGERTIIN_TEST_MONGOD) return process.env.NGERTIIN_TEST_MONGOD;
  const [file, digest] = mongo[platform()];
  const name = join(folder, file.endsWith("zip") ? "mongo.zip" : "mongo.tgz");
  await command(folder, [
    "curl",
    "--fail",
    "--silent",
    "--location",
    "--retry",
    "3",
    "--output",
    name,
    `https://fastdl.mongodb.org/${file}`,
  ]);
  const hash = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(name).stream()) hash.update(chunk);
  if (hash.digest("hex") !== digest)
    throw new Error("The MongoDB archive checksum does not match.");
  await command(folder, [tarProgram, "-xf", name]);
  const item = (await readdir(folder)).find((x) => x.startsWith("mongodb-"));
  if (!item) throw new Error("MongoDB could not be extracted");
  return join(folder, item, "bin", process.platform === "win32" ? "mongod.exe" : "mongod");
}

export async function testCertificate(folder: string) {
  const openssl = process.env.NGERTIIN_TEST_OPENSSL ?? "openssl";
  const cert = join(folder, "server.pem");
  const key = join(folder, "key.pem");
  const ca = join(folder, "ca.pem");
  await command(folder, [
    openssl,
    "req",
    "-x509",
    "-nodes",
    "-newkey",
    "rsa:2048",
    "-days",
    "1",
    "-keyout",
    "ca.key",
    "-out",
    ca,
    "-subj",
    "/CN=Private desktop test CA",
    "-addext",
    "basicConstraints=critical,CA:TRUE",
    "-addext",
    "keyUsage=critical,keyCertSign,cRLSign",
  ]);
  await command(folder, [
    openssl,
    "req",
    "-new",
    "-nodes",
    "-newkey",
    "rsa:2048",
    "-keyout",
    key,
    "-out",
    "server.csr",
    "-subj",
    "/CN=127.0.0.1",
  ]);
  await writeFile(
    join(folder, "extensions.cnf"),
    "subjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n",
  );
  await command(folder, [
    openssl,
    "x509",
    "-req",
    "-in",
    "server.csr",
    "-CA",
    ca,
    "-CAkey",
    "ca.key",
    "-CAcreateserial",
    "-days",
    "1",
    "-out",
    cert,
    "-extfile",
    "extensions.cnf",
  ]);
  return { ca, cert, key };
}

export async function stopChild(child: Bun.Subprocess) {
  if (child.exitCode !== null) return;
  child.kill();
  if (!(await Promise.race([child.exited.then(() => true), Bun.sleep(6_000).then(() => false)]))) {
    child.kill("SIGKILL");
    await child.exited;
  }
}

export async function disposableDatabase(
  folder: string,
  owned: Bun.Subprocess[],
  server = join(root, "apps/server"),
  bin?: string,
) {
  bin ??= await mongoServer(folder);
  const db = join(folder, "db");
  await mkdir(db);
  const dbPort = await freePort();
  const address = `127.0.0.1:${dbPort}`;
  const uri = `mongodb://${address}/?directConnection=true`;
  const env: NodeJS.ProcessEnv = {
    HOME: folder,
    USERPROFILE: folder,
    MONGODB_URI: uri,
    TEST_ADDRESS: address,
  };
  for (const name of [
    "PATH",
    "TMP",
    "TEMP",
    "TMPDIR",
    "SystemRoot",
    "WINDIR",
    "PATHEXT",
    "COMSPEC",
  ]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const database = Bun.spawn(
    [
      bin,
      "--bind_ip",
      "127.0.0.1",
      "--dbpath",
      db,
      "--port",
      String(dbPort),
      "--replSet",
      "desktop",
      "--logpath",
      join(folder, "mongo.log"),
    ],
    { cwd: folder, env, stdout: "ignore", stderr: "ignore" },
  );
  owned.push(database);
  await command(
    server,
    [
      process.execPath,
      "--no-env-file",
      "-e",
      `
    import { MongoClient } from "mongodb";
    const client = new MongoClient(process.env.MONGODB_URI);
    const db = client.db("admin");
    try {
      await db.command({replSetInitiate:{_id:"desktop",members:[{_id:0,host:process.env.TEST_ADDRESS}]}});
      for(let i=0;i<100;i++){
        if((await db.command({hello:1})).isWritablePrimary) break;
        await Bun.sleep(100);
      }
    } finally { await client.close() }
  `,
    ],
    env,
  );
  return { server, env, bin };
}

export async function backend(
  folder: string,
  owned: Bun.Subprocess[],
  login?: { issuer: string; secret: string },
  peer?: { databaseProgram: string; cloud?: boolean },
  integrations?:
    "synthetic" | { composioApiKey: string } | { testMongoUri: string; openaiKey: string },
  cli?: { version: string; directory: string },
) {
  if (integrations && peer) throw Error("Integration fixtures require the isolated candidate.");
  const keys =
    integrations === "synthetic" ? { composioApiKey: "synthetic-composio" } : integrations;
  const knowledge = keys && "testMongoUri" in keys ? keys : undefined;
  const { server, env, bin } = knowledge
    ? {
        server: join(root, "apps/server"),
        env: { HOME: folder, PATH: process.env.PATH, MONGODB_URI: knowledge.testMongoUri },
        bin: "",
      }
    : await disposableDatabase(
        folder,
        owned,
        peer && !peer.cloud ? join(root, "previous-api/apps/server") : undefined,
        peer?.databaseProgram,
      );
  const dbName = knowledge
    ? "ngertiin_knowledge_test"
    : peer?.cloud
      ? "ngertiin_cloud_test_desktop"
      : "desktop_candidate";
  if (peer?.cloud) {
    // Invite one address on this new, isolated replica. No trial or billing grant.
    await command(
      server,
      [
        process.execPath,
        "--no-env-file",
        "-e",
        `
      import { MongoClient } from "mongodb";
      const client = new MongoClient(process.env.MONGODB_URI);
      try {
        await client.db(process.env.MONGODB_DB).collection("waitlist").insertOne({
          _id: "one@example.test", createdAt:new Date(),
          invitation:{id:crypto.randomUUID(), expiresAt:new Date(Date.now()+600000), delivery:"simulated"}
        });
      } finally { await client.close(); }
    `,
      ],
      { ...env, MONGODB_DB: dbName },
    );
  }
  const { ca, cert, key } = await testCertificate(folder);
  const port = await freePort();
  const origin = `https://127.0.0.1:${port}`;
  const uiPort = await freePort();
  const store = storageFixture(folder, `http://127.0.0.1:${uiPort}`);
  const codes = new Map<string, string>();
  let response: ((result: { probe: string; missingBrowser?: boolean }) => void) | undefined;
  const preload = join(root, "apps/desktop/tests/native/tunnel.mjs");
  const composio = join(root, "apps/desktop-rune/scripts/composio-fixture.ts");
  const api = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      ...(peer || knowledge
        ? []
        : ["--preload", integrations === "synthetic" ? composio : preload]),
      "src/index.ts",
    ],
    {
      ipc(event: unknown) {
        if (
          event &&
          typeof event === "object" &&
          "probe" in event &&
          typeof event.probe === "string"
        )
          response?.({
            probe: event.probe,
            missingBrowser: "missingBrowser" in event && event.missingBrowser === true,
          });
      },
      cwd: server,
      env: {
        ...env,
        ...store.env,
        PORT: String(port),
        NODE_ENV: "development",
        NGERTIIN_BIND_HOST: "127.0.0.1",
        NGERTIIN_LOCAL_STACK: "true",
        NGERTIIN_TEST_TUNNEL: knowledge ? undefined : "1",
        NGERTIIN_TEST_BOX: process.env.NGERTIIN_TEST_BOX,
        NGERTIIN_TEST_AUDIO: process.env.NGERTIIN_TEST_AUDIO,
        // Only this isolated API sees the explicitly supplied key, never the desktop or tools.
        NGERTIIN_COMPOSIO_API_KEY:
          keys && "composioApiKey" in keys ? keys.composioApiKey : undefined,
        OPENAI_API_KEY: knowledge?.openaiKey,
        NGERTIIN_CLI_VERSION: cli?.version,
        NGERTIIN_CLI_RELEASE_DIR: cli?.directory,
        NGERTIIN_JWT_SECRET: randomBytes(32).toString("hex"),
        LINODE_BYOK_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
        ...(login
          ? {
              NGERTIIN_WORKSPACE_ORIGIN: `https://localhost:${port}`,
              OIDC_ISSUER: login.issuer,
              OIDC_CLIENT_ID: "desktop-candidate",
              OIDC_CLIENT_SECRET: login.secret,
              OIDC_DISPLAY_NAME: "Test Workspace",
            }
          : {}),
        DATABASE_CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
        DATABASE_CREDENTIAL_ENCRYPTION_KEY_ID: "local-dev-v1",
        NGERTIIN_AUTH_BASE_URL: origin,
        NGERTIIN_PUBLIC_BACKEND_URL: origin,
        MONGODB_DB: dbName,
        NGERTIIN_CLOUD_ENROLLMENT: peer?.cloud ? "1" : undefined,
        NGERTIIN_CLOUD_ENABLED: peer?.cloud ? "1" : undefined,
        NGERTIIN_DEV_EMAIL_OTP_LOG: "true",
        ATLAS_DEV_TLS_CERT: cert,
        ATLAS_DEV_TLS_KEY: key,
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  owned.push(api);
  void api.exited.finally(store.stop);
  async function observe(stream: ReadableStream<Uint8Array>) {
    let rest = "";
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        try {
          const event = JSON.parse(line);
          if (event.event === "auth.email_otp.dev_code") codes.set(event.email, event.sign_in_code);
        } catch {
          /* Do not persist test account data or raw API logs. */
        }
      }
    }
  }
  void observe(api.stdout);
  void observe(api.stderr);
  const trust = await readFile(ca);
  await until(
    "the isolated HTTPS API",
    async () => {
      if (api.exitCode !== null) throw new Error("The test API exited before readiness.");
      return fetch(`${origin}/health/ready`, {
        tls: { ca: trust },
        signal: AbortSignal.timeout(3000),
      })
        .then((r) => r.ok)
        .catch(() => false);
    },
    // On a busy clean machine, initial storage and queue setup can take
    // more than a minute. A process exit is still an immediate failure.
    120_000,
  );
  const home = prepareHome(join(folder, "Private account with spaces"));
  writePrivate(join(home, "profile.json"), {
    version: 2,
    managerId: crypto.randomUUID(),
    serverOrigin: origin,
    serverCertificate: ca,
    projectRoot: home,
    uiPort,
  });
  return {
    home,
    origin,
    trust,
    databaseProgram: bin,
    gateway: `http://127.0.0.1:${uiPort}`,
    async testTunnel(message: object) {
      const result = await new Promise<{ probe: string; missingBrowser?: boolean }>(
        (resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error("The installed tunnel did not return a result.")),
            90000,
          );
          response = (value) => {
            clearTimeout(timer);
            resolve(value);
          };
          api.send(message);
        },
      ).finally(() => {
        response = undefined;
      });
      if (result.probe !== "ok") {
        const step = /^[a-z_-]{2,30}$/.test(result.probe) ? result.probe : "unknown";
        throw new Error(`The installed tunnel failed the ${step} check.`);
      }
      return result;
    },
    async readCode(email: string) {
      const code = await until("the development inbox", async () => codes.get(email));
      codes.delete(email);
      return code;
    },
  };
}
