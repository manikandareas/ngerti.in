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
      document
        .querySelector('button[aria-label="WebKit trial · webkit@example.test"]')
        ?.getClientRects().length,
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
  window.__testScope = [id, teamId];
  const signal = async (step) => {
    window.__testStep = step;
    await wait(() => window.__testAck === step);
  };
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
    await signal(61 + cycle);
    window.__testStep = base + 1;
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
  // One-way stage markers keep account and viewer tickets in the webview.
  window.__testStep = 70;
  if (!(await window.__testViewer)) throw Error();
  const viewer = window.installedDisplay;
  const decoded = await viewer.decode();
  await signal(71);
  await wait(() => viewer.open(teamId, true));
  try {
    await wait(() => viewer.state().picture && viewer.marker() > 8000);
    if (viewer.state().control !== "agent") throw Error();
    viewer.control("human");
    await wait(() => viewer.state().control === "human");
    viewer.point();
    await new Promise((resolve) => setTimeout(resolve, 400));
    await signal(72);
  } finally {
    viewer.close();
  }
  await signal(73);
  // A system lacking H.264 must still be able to view other RFB encodings.
  window.__testStep = decoded ? 99 : 98;
})().catch(() => {
  window.__testStep = 100;
});
