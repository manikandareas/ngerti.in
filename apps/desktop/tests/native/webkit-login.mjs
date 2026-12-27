// Only the separate native WebKit example injects this script.
window.__testStep = 2;
(() => {
  const email = "webkit@example.test";
  const submit = async (path, body) => {
    const result = await fetch(`/_workspace/${path}`, {
      method: "POST",
      headers: { "x-ngertiin-client": "workspace", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!result.ok) throw Error();
  };
  const failed = () => {
    window.__testStep = 100;
  };
  window.__testVerify = async (code) => {
    delete window.__testVerify;
    try {
      window.__testStep = 4;
      await submit("auth/email/verify-code", { email, code });
      await submit("teams", { name: "WebKit trial" });
      location.reload();
    } catch {
      failed();
    }
  };
  submit("auth/email/request-code", { email }).then(() => {
    window.__testStep = 3;
  }, failed);
})();
