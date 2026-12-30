import { until } from "./installed-fixture";

export type Execute = (script: string, ...args: unknown[]) => Promise<unknown>;

export async function waitForWorkspace(evaluate: Execute, reload = false) {
  // WebKit can still run scripts on the outgoing document during a reload.
  if (reload) await evaluate("window.__beforeReload=true;window.location.reload();return true;");
  await until(
    "the authenticated workspace",
    async () =>
      evaluate(`
        return !window.__beforeReload && document.readyState === "complete" &&
          !!document.querySelector('button[aria-label="Installed client · one@example.test"]')?.getClientRects().length;
      `).catch(() => false),
    45_000,
  );
}

// Run inside the installed webview. Never export cookies, gateway credentials
// or raw streaming frames to the driver or a test log.
export function installedApi(run: Execute, teamId: string) {
  return async function request<T = unknown>(
    path: string,
    body?: object,
    method = body ? "POST" : "GET",
    expected = [200],
  ): Promise<T> {
    const response = (await run(
      `
      const [path,teamId,method,body]=arguments;
      const url=new URL("/_workspace"+path,location.origin);
      url.searchParams.set("teamId",teamId);
      const response=await fetch(url,{method,headers:{"x-ngertiin-client":"workspace","content-type":"application/json"},body:body?JSON.stringify(body):undefined});
      const json=response.headers.get('content-type')?.includes("json");
      if(!json && path==="/agent/chat"){
        const stream=await response.text();
        return {status:response.status,data:{fixture:stream.includes("Installed fixture") && stream.includes("completed.")}};
      }
      if (!json) await response.body?.cancel();
      return {status:response.status,data:json?await response.json():null};
    `,
      path,
      teamId,
      method,
      body,
    )) as { status: number; data: T };
    if (!expected.includes(response.status)) {
      const code = (response.data as { error?: { code?: unknown } } | null)?.error?.code;
      const known = typeof code === "string" && /^[a-z_]{1,70}$/.test(code);
      throw new Error(
        `Workspace ${method} ${path.split("?")[0]?.split("/").pop()} returned ${response.status} (${known ? code : "unexpected response"}).`,
      );
    }
    return response.data;
  };
}
