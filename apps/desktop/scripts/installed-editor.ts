import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Execute } from "./installed-api";
import { until } from "./installed-fixture";

// Loading a file via the API cannot tell us whether the bundled editor can
// attach under the gateway CSP. Drive the real tree and send native keys.
export async function checkEditor(
  client: { evaluate: Execute; actions: (actions: unknown[]) => Promise<unknown> },
  checkout: string,
) {
  const { evaluate, actions } = client;
  const note = "Notes 日本.txt";
  const target = join(checkout, note);
  const before = await readFile(target, "utf8");
  const click = (stage: string, condition: string) =>
    until(
      `the ${stage} action`,
      async () =>
        evaluate(
          `const button=[...document.querySelectorAll("button")].find(b=>
          b.getClientRects().length && !b.disabled && (${condition}));
        button?.click();
        return !!button;`,
          checkout,
        ),
      16_000,
    );
  // WebKit can still execute scripts on the outgoing document during a
  // reload. Wait for the signed-in team on the replacement page first.
  await evaluate("window.__beforeCodeCheck=true;window.location.reload();return true;");
  await until(
    "the reloaded workspace action",
    async () =>
      evaluate(`
    return !window.__beforeCodeCheck && document.readyState==="complete" &&
      [...document.querySelectorAll("button")].some(b=>b.getClientRects().length &&
         (b.ariaLabel==="Installed client · one@example.test" || b.title==="Installed client · one@example.test"));
  `).catch(() => false),
    25000,
  );
  await click("Code", 'b.innerText.trim()==="Code"');
  await click(
    "checkout",
    'b.hasAttribute("data-code-task-key") && b.title.startsWith(arguments[0]) && b.innerText.includes("Disposable project")',
  );
  await click("workspace files", 'b.ariaLabel==="Open workspace files" && b.title===arguments[0]');
  await until("the checkout file action", async () =>
    evaluate(
      `const tree=document.querySelector('file-tree-container')?.shadowRoot;
      const item=[...tree?.querySelectorAll('[role=treeitem]')??[]].find(b=>b.ariaLabel===arguments[0]);
      item?.click();return !!item;`,
      note,
    ),
  );
  const { x, y } = await until(
    "the editable source action",
    async () =>
      (await evaluate(
        `const d=[...document.querySelectorAll('.code-source diffs-container')].find(e=>e.getClientRects().length);
      const text=d?.shadowRoot?.querySelector('[role=textbox]');
      if(!text?.isContentEditable || text.ariaLabel!==arguments[0] || !text.textContent.includes('New revision'))return false;
      const line=text.querySelector('[data-line="1"]')?.getBoundingClientRect();
      return line?.width&&line.height?{x:Math.floor(line.left+6),y:Math.floor(line.top+line.height/2)}:false;`,
        note,
      )) as { x: number; y: number } | false,
  );
  await click("editor menu", 'b.ariaLabel?.startsWith("Open on ")');
  await until("the editor list action", async () =>
    evaluate(`return [...document.querySelectorAll('[role=menuitem]')].some(e=>
      e.getClientRects().length && !e.innerText.includes("Cannot check editors")) ||
      document.body.innerText.includes("No supported applications on this Computer.");`),
  );
  const key = (value: string) =>
    actions([
      {
        type: "key",
        id: "keyboard",
        actions: [
          { type: "keyDown", value },
          { type: "keyUp", value },
        ],
      },
    ]);
  await key("\ue00c");
  await until("the editor menu close action", async () =>
    evaluate("return !document.querySelector('[role=menu]')"),
  );
  await actions([
    {
      type: "pointer",
      id: "mouse",
      parameters: { pointerType: "mouse" },
      actions: [
        { type: "pointerMove", origin: "viewport", x, y, duration: 0 },
        { type: "pointerDown", button: 0 },
        { type: "pointerUp", button: 0 },
      ],
    },
  ]);
  await key("z");
  await click("Save", 'b.innerText.trim()==="Save"');
  await until("the saved editor action", async () => {
    const saved = await readFile(target, "utf8");
    return (
      saved.includes("z") &&
      saved.replace("z", "").replaceAll("\r", "") === before.replaceAll("\r", "")
    );
  });
  console.log("Verified checkout selection, installed editor menu, keyboard editing and save.");
}
