// Disposable in-memory object store for the installed client test. The API
// still uses its S3 client and creates the transfer URLs. No external bucket
// is involved. This fixture does not verify S3 signatures.
import { randomUUID } from "node:crypto";
import { join } from "node:path";

type Stored = { bytes: Uint8Array<ArrayBuffer>; type: string; etag: string };
function xml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function storageFixture(folder: string, gateway: string) {
  const objects = new Map<string, Stored>();
  const salt = randomUUID();
  const files = `files-${salt}`;
  const skills = `skills-${salt}`;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    maxRequestBodySize: 4 * 1024 * 1024,
    async fetch(request) {
      const { pathname, searchParams } = new URL(request.url);
      const [, bucket, ...parts] = pathname.split("/");
      const refuse = () => new Response(null, { status: 403 });
      if (bucket !== files && bucket !== skills) return refuse();
      const origin = request.headers.get("origin");
      if (origin && (origin !== gateway || bucket !== files)) return refuse();
      const headers = new Headers({
        "access-control-allow-origin": gateway,
        "access-control-allow-methods": "GET,PUT,HEAD",
        "access-control-allow-headers": "content-type",
        "cache-control": "no-store",
      });
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      if (!request.headers.has("authorization") && !searchParams.has("X-Amz-Signature"))
        return refuse();
      const id = `${bucket}/${decodeURIComponent(parts.join("/"))}`;
      if (request.method === "GET" && bucket === skills && searchParams.has("list-type")) {
        const prefix = searchParams.get("prefix") ?? "";
        const entries = Array.from(objects.entries()).filter(([key]) =>
          key.startsWith(`${bucket}/${prefix}`),
        );
        const body = entries
          .map(
            ([k, o]) =>
              `<Contents><Key>${xml(k.slice(bucket.length + 1))}</Key><LastModified>2026-01-01T00:00:00.000Z</LastModified><ETag>"${o.etag}"</ETag><Size>${o.bytes.length}</Size></Contents>`,
          )
          .join("");
        return new Response(
          `<ListBucketResult><Name>${bucket}</Name><Prefix>${xml(prefix)}</Prefix><KeyCount>${entries.length}</KeyCount><IsTruncated>false</IsTruncated>${body}</ListBucketResult>`,
          { headers: { "content-type": "application/xml" } },
        );
      }
      if (request.method === "PUT") {
        if (objects.size > 50) return refuse();
        const entry = {
          bytes: new Uint8Array(await request.arrayBuffer()),
          type: request.headers.get("content-type") ?? "application/octet-stream",
          etag: randomUUID().replaceAll("-", ""),
        };
        objects.set(id, entry);
        headers.set("etag", `"${entry.etag}"`);
        return new Response(null, { headers });
      }
      if (request.method === "DELETE") {
        objects.delete(id);
        return new Response(null, { status: 204, headers });
      }
      const entry = objects.get(id);
      if (!entry) return new Response(null, { status: 404, headers });
      headers.set("etag", `"${entry.etag}"`);
      headers.set("content-type", entry.type);
      headers.set("content-length", String(entry.bytes.length));
      if (request.method === "HEAD") return new Response(null, { headers });
      return request.method === "GET" ? new Response(entry.bytes, { headers }) : refuse();
    },
  });
  const endpoint = `http://127.0.0.1:${server.port}`;
  const env = {
    ATLAS_SKILLS_CACHE_DIR: join(folder, "skill-cache"),
    ATLAS_SKILLS_BUCKET: skills,
    ATLAS_SKILLS_S3_ENDPOINT: endpoint,
    ATLAS_SKILLS_S3_ACCESS_KEY_ID: "synthetic",
    ATLAS_SKILLS_S3_SECRET_ACCESS_KEY: salt,
    NGERTIIN_FILE_TRANSFER_S3_BUCKET: files,
    NGERTIIN_FILE_TRANSFER_S3_ENDPOINT: endpoint,
    NGERTIIN_FILE_TRANSFER_S3_ACCESS_KEY_ID: "synthetic",
    NGERTIIN_FILE_TRANSFER_S3_SECRET_ACCESS_KEY: salt,
  };
  server.unref();
  return { env, stop: () => server.stop(true) };
}
