// Run after the verified account and its team have survived a page reload.
window.__testStep = 5;
(async () => {
  const read = async (path) => {
    const result = await fetch(`/_workspace/${path}`, {
      headers: { "x-ngertiin-client": "workspace" },
    });
    if (!result.ok) throw Error();
    return result.json();
  };
  const wait = async (check) => {
    const deadline = Date.now() + 40_000;
    while (Date.now() < deadline) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw Error();
  };
  const { id } = await read("auth/me");
  await wait(
    () =>
      document.body.innerText.includes("WebKit trial") ||
      document.body.innerText.includes("webkit@example.test"),
  );
  const [{ id: teamId }] = (await read("teams")).teams;
  const { localRuntime, platform } = window.ngertiinDesktop;
  const mode = async (name) => {
    const state = await localRuntime(name ? { action: "set_mode", mode: name } : "status");
    const thin = !name || name === "client_only";
    if (state.phase !== (thin ? "stopped" : "running") || state.mode !== (name ?? "client_only"))
      throw Error();
    await wait(async () => {
      const { devices } = await read("agent/devices");
      if (devices.length > 1) throw Error();
      const [device] = devices;
      if (thin) return !device?.online;
      const full = name === "full_local_runtime";
      return (
        device?.online &&
        device.platform === platform &&
        device.allowLocalExec === full &&
        device.mode === (full ? "full_runtime" : "bridge")
      );
    });
  };
  window.__testStep = 6;
  await mode();
  let sid;
  let previous;
  for (let cycle = 0; cycle < 2; cycle++) {
    const base = cycle === 0 ? 10 : 30;
    window.__testStep = base;
    await mode("device_bridge");
    window.__testStep = base + 1;
    await mode("full_local_runtime");
    const { deviceId } = await localRuntime("status");
    if (!deviceId || (previous && previous !== deviceId)) throw Error();
    previous = deviceId;
    const profile = `local_${id}_${deviceId}_opencode`;
    for (const scenario of cycle === 0
      ? ["stream", "stop", "deny", "allow", "dm", "group"]
      : ["restart"]) {
      window.__testStep++;
      const response = await window.testConversation(teamId, profile, scenario, sid);
      if (!response?.ok) throw Error();
      sid ??= response.sid;
    }
    window.__testStep = base + 9;
    await mode("client_only");
  }
  window.__testStep = 99;
})().catch(() => {
  window.__testStep = 100;
});
