// This is bundled only into the test session. Use the same account key
// and composer store as the workspace and compare in the client.
import { setStorageAccount } from "../../../web/src/app/accountStorage.ts";
import {
  loadComposerDraft,
  saveComposerDraft,
} from "../../../web/src/components/agent/panel/composerDrafts.ts";

window.checkInstalledDraft = async (team, write) => {
  const auth = await window.api.authStatus();
  if (!auth.loggedIn || auth.user.email !== "one@example.test") return false;
  const accounts = await window.api.authListAccounts().catch(() => []);
  setStorageAccount(accounts.find((a) => a.active)?.key ?? `${auth.user.id}@unlisted`);
  const key = `${team}:new:code:upgrade`;
  const text = "Private draft · 次";
  if (write) saveComposerDraft(key, { text, filePaths: [], folderPaths: [] });
  return loadComposerDraft(key)?.text === text;
};
