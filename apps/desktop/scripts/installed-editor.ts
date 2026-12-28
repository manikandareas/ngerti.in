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
  const editor = `
    const container=[...document.querySelectorAll('.code-source diffs-container')].find(e=>e.getClientRects().length);
    const shadow=container?.shadowRoot;
    const text=shadow?.querySelector('[role=textbox]');
    if(!text?.isContentEditable||text.ariaLabel!==arguments[0]||!text.textContent.includes('New revision'))return false;
  `;
  await until("the editable source action", async () =>
    evaluate(
      `${editor}return !!text.querySelector('[data-line="1"]')?.getClientRects().length;`,
      note,
    ),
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
  // Opening and closing the native editor list can move the code surface.
  // Focus the actual shadow editor, never a cached viewport coordinate.
  // Only WebDriver keyboard input may change the document.
  await until("the editor focus action", async () =>
    evaluate(
      `${editor}
      const line=text.querySelector('[data-line="1"]');
      if(!line?.getClientRects().length)return false;
      text.focus({preventScroll:true});
      if(shadow.activeElement!==text)return false;
      const cursor=document.createTreeWalker(line,NodeFilter.SHOW_TEXT);
      const first=cursor.nextNode();
      if(!first)return false;
      const selection=shadow.getSelection?.()??window.getSelection();
      selection.collapse(first,0);
      return selection.isCollapsed && shadow.activeElement===text;
    `,
      note,
    ),
  );
  await key("z");
  await until("the editor keystroke action", async () =>
    evaluate(`
      const container=[...document.querySelectorAll('.code-source diffs-container')].find(e=>e.getClientRects().length);
      return !!container?.shadowRoot?.querySelector('[role=textbox]')?.textContent.includes('z');
    `),
  );
  await click("Save", 'b.textContent.trim()==="Save"');
  await until("the saved editor action", async () => {
    const saved = await readFile(target, "utf8");
    return (
      saved.includes("z") &&
      saved.replace("z", "").replaceAll("\r", "") === before.replaceAll("\r", "")
    );
  });
  console.log("Verified checkout selection, installed editor menu, keyboard editing and save.");
}
