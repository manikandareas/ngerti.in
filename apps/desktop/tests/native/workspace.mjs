// Drive the installed renderer with its real account and local service.
// Only a fixed stage name may cross the WebDriver boundary on failure.
window.testWorkspace = async function* (imported, privateChatId) {
  let stage = "workspace";
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let deadline = performance.now() + 50_000;
  const wait = async (name, test) => {
    stage = name;
    const end = Math.min(deadline, performance.now() + 8500);
    while (performance.now() < end) {
      const result = await test();
      if (result) return result;
      await delay(90);
    }
    throw Error();
  };
  const visible = (query) =>
    [...document.querySelectorAll(query)].filter((el) => el.getClientRects().length);
  const button = (label) =>
    visible("button,[role=menuitem]").find(
      (el) =>
        !el.disabled &&
        ([el.ariaLabel, el.title, el.innerText.trim()].includes(label) ||
          (el.matches("[role=menuitem]") &&
            [...el.children].some((child) => child.textContent === label))),
    );
  const click = async (label) => (await wait(label, () => button(label))).click();
  const field = (name) =>
    wait(name, () => visible("input,textarea").find((el) => el.ariaLabel === name && !el.disabled));
  const fill = async (el, value) => {
    el.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await delay(110);
  };
  const key = (el, modifier) => {
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      code: "Enter",
      bubbles: true,
      cancelable: true,
      [modifier]: true,
    });
    el.dispatchEvent(event);
    if (!event.defaultPrevented) throw Error();
  };
  const text = (s) => document.body.innerText.includes(s);
  const summary = () => visible("button[data-summary-toggle]")[0];
  const goal = () =>
    visible("button").find((b) => b.innerText.trim().startsWith("Track the installed review"));
  const routine = () => button("Enable Proactive check-ins");
  const details = async () => {
    const toggle = await wait("conversation details", summary);
    if (!toggle.matches('[aria-pressed="true"],[aria-expanded="true"]')) toggle.click();
  };
  try {
    if (imported) {
      await click("Search");
      await fill(await field("Search Bots and tasks"), "Preview the synthetic");
      const option = await wait("search results", () =>
        visible('[role="option"]').find((el) =>
          el.innerText.includes("Preview the synthetic session · 雪"),
        ),
      );
      option.click();
      await wait(
        "open search result",
        () => text("Selected session only.") && !visible('[role="option"]').length,
      );
    }
    await click("Board");
    for (const instructions of [false, true]) {
      const title = instructions ? "Ticket from instructions" : "Ticket from title";
      await click("New ticket in Todo");
      const input = await field("Ticket title");
      await fill(input, title);
      const target = instructions ? await field("Instructions") : input;
      if (instructions) await fill(target, "Keep the test review in this team.");
      stage = title;
      key(target, "ctrlKey");
      await wait(title, () => text(title) && !button("Create ticket"));
    }
    await wait("distinct tickets", () => text("2 tickets"));
    await click("Marketplace");
    await click("Bot Templates");
    await wait("catalog", () => text("Personal Assistant") && text("Code Reviewer"));
    await click("Installed client · one@example.test");
    await click("Settings");
    await click("Preferences");
    await wait("app icons", () => button("Boba Cat") && button("Ngertiin"));
    // Windows and Mac paint separate surfaces over a transparent body.
    // Verify both applied palette values and the persisted preference.
    const appearance = (theme) => {
      const root = document.documentElement;
      if (
        localStorage.getItem("atlas.theme") !== theme ||
        root.classList.contains("light") !== (theme === "light")
      )
        return false;
      const css = getComputedStyle(root);
      const surface = css.getPropertyValue("--color-surface-sheet").trim();
      const text = css.getPropertyValue("--color-text-primary").trim();
      return surface && text && surface !== text ? { surface, text } : false;
    };
    await click("Light");
    const paper = await wait("Paper", () => appearance("light"));
    await click("Dark");
    await wait("Ink", () => {
      const ink = appearance("dark");
      return ink && ink.surface !== paper.surface && ink.text !== paper.text;
    });
    await click("System");
    await click("Back to app");
    await click("Chat");
    const chat = await wait(
      "private Bot chat",
      () => visible(`[data-bot-pin-key="agent-session:${CSS.escape(privateChatId)}"] button`)[0],
    );
    chat.click();
    await wait("private reply", () =>
      visible("p").some((el) => el.innerText.trim() === "Installed private reply."),
    );
    // The compact Code layout can hide the composer. Hand control back to
    // the driver while the private conversation is visible on all displays.
    yield { chat: true };
    deadline = performance.now() + 50_000;
    await details();
    await wait("Goal and Routine", () => goal()?.innerText.includes("Paused") && routine());
    goal().click();
    await click("Stop");
    await wait("stopped Goal", () => goal()?.innerText.includes("Stopped"));
    await wait(
      "active Routine after Goal stop",
      () => routine()?.getAttribute("aria-checked") === "true",
    );
    await click("Board");
    await wait("return to Board", () => text("Ticket from title"));
    await click("Chat");
    await wait("restored private chat", () => text("Installed private reply."));
    await details();
    await wait(
      "saved Goal and Routine",
      () =>
        goal()?.innerText.includes("Stopped") && routine()?.getAttribute("aria-checked") === "true",
    );
    await click("Installed client · one@example.test");
    await click("Create or join team");
    const name = await wait("team name", () =>
      visible("input").find((el) => el.placeholder === "Engineering"),
    );
    await fill(name, "Second workspace");
    await click("Create");
    const other = "Second workspace · one@example.test";
    await wait(
      "separate team",
      () =>
        button(other) &&
        text("Getting started") &&
        !text("Dara") &&
        !text("Installed private reply.") &&
        !text("Preview the synthetic session"),
    );
    await click("Board");
    await wait(
      "empty team board",
      () => button("New ticket in Todo") && !text("Ticket from title"),
    );
    await click(other);
    await click("Installed client");
    await wait(
      "previous team",
      () => button("Installed client · one@example.test") && text("Installed private reply."),
    );
    await click("Board");
    await wait("previous team tickets", () => text("2 tickets") && text("Ticket from title"));
    return { ok: true };
  } catch {
    return { ok: false, stage };
  }
};
