# Simplifying the desktop and web workspace

A first-time user should be able to give a Bot work, see progress, answer a question and find the result. The shared renderer serves both web and Tauri. Keep provider billing, computer access, permission requests, audience and stop controls visible. Never switch payers implicitly.

## P0 · Getting started and sharing safely

- Custom OpenAI needs explicit model IDs. Reject incomplete configuration, explain how to repair existing connections and distinguish configuration from a successful call.
- Let the owner select an eligible account for another Bot. Preserve the exact connection through creation, introduction and subsequent messages. Recheck permissions on the server.
- Distinguish group conversations from private DMs in the list and chat. Make adding participants the next step and explain how a single Bot answers.
- Explain when a computer or an AI account is missing. Keep local access optional and make the Mac choices understandable.

## P1 · Everyday work

- Give new work one clear entry point. Keep direct Bot chats, group creation and shortcuts easy to find.
- Make the first conversation useful immediately. Respect the selected language and make personalization optional.
- Open the last direct Bot conversation at launch. Keep decisions accessible through Inbox and work accessible through search and Board.
- Show schedules in human language with time zones, clarify periodic checks and reflect the active account in Bot status.

## P2 · Focus and customization

- Keep Flow and Code visible. Give conversations priority and reserve the bottom of the sidebar for navigation, the account and Marketplace.
- Consolidate settings entry points. Keep computer metrics and technical configuration in details and preserve access to billing and permissions.

## Interaction decisions

In Flow, start [background work](bot-work.md) by asking a Bot. The conversation stays available while the Task runs. In Code, people can also create a Task directly.

- Keep one explicit workspace confirmation. The user can accept a localized suggestion immediately, edit it or join an invited team. Preserve the account, costs and permission steps for each execution option. The desktop introduction lasts at most 800 ms before continuing automatically and respects reduced motion.
- Keep the pixel office and character artwork in setup, the Bot profile and the creation dialog. Use one consistent group icon in the conversation list and title bar. A group with one Bot still has group visibility.
- Flow **New** offers **New Bot** and **New Group Chat**. Import is available under **New Bot → More**. The Flow shortcut and palette action **Message a Bot** focus an eligible DM. Quick Chat does the same from the tray. In Code, the shortcut creates a draft in the selected Project. Keep browser shortcuts available to the browser.
- Briefly greet the owner in the selected locale without posting a fabricated owner message or requiring preference cards. Keep the editable, explicitly billed first message for managed plans. Existing transcripts and pending questions stay intact.
- Keep pending questions in Inbox. Use the conversation header to find active work and recent results, or **Search** for older Tasks. A card opens the Task, and a revision updates the same card. Show completion only with evidence for the current request.
- Use the stored schedule zone for both the recurrence and the next instant. Display Indonesian zone abbreviations when appropriate. For a custom expression outside the supported presets, show a custom schedule label and the next known time. Keep the original expression for editing.
- Use the 280 px Orbit sidebar in the shared web and desktop renderer. Flow scrolls as a whole. Keep the native title bar, collapse control and history on desktop. Preserve project filters, task navigation and attention indicators in Code.
- **Obrolan** is selected in Flow by default. The bottom shortcuts are Chat, Inbox and Board in one centered row. The profile sits next to Marketplace. The profile menu retains team switching, settings and the account controls. Settings retains the existing role checks.
- The Flow list shows Bot conversations and groups. Launch, switching workspace, selecting Flow or Chat, and following an old Home link open the last direct Bot conversation. An explicit link to a conversation or page takes priority.
- Remember the last direct Bot chat opened on this device per account, workspace and pane. Viewing a group, task, Inbox, Board, Marketplace or Code leaves that choice intact. Preserve Code drafts when returning to Flow. Restore existing split panes independently.
- When that chat is unavailable, use the most recently active eligible Bot conversation from the workspace list. Skip archived and read-only conversations. Initial setup can open the newly provisioned Chief of Staff conversation. If none is available, offer Bot creation. A failed list request offers a retry.
- Pin a conversation from the row or its context menu. Center the larger avatars above the list with up to three per row. Keep the red pixel pin, Chief of Staff crown, provider badge and live status. Drag to reorder, drag back to the list or click the red pin to unpin. Use the existing account and team favorites to persist pin order. No Bot is pinned automatically.

## API changes

- A channel message accepts an optional `workId` for a validated Task reference. The originating chat exposes its own linked work through `GET /agent/conversations/:sessionId/work`. Owners can stop an eligible Flow run with `POST /agent/conversations/:sessionId/work/:id/stop`, passing the displayed `streamId` for an active run. A stale run returns 409. The response records stop intent and the card shows confirmation separately.
- Custom OpenAI configuration requires an API base URL and at least one explicit model ID when creating or activating a connection. Existing incomplete configurations can be repaired. Changing the endpoint requires a new key. Disabling or revoking an incomplete connection remains possible.
- The administrator action `POST /teams/:teamId/providers/check-models` reads the HTTPS model catalog using only the URL and key submitted together. It does not save the key or run inference. Providers without a compatible catalog still accept manual IDs. A configured connection is distinct from a verified inference result.
- Bot creation accepts an optional `providerConnectionId` alongside the runtime ID. Resolve the owner's access, account compatibility and private placement on the server. Keep the selected ID for later turns. Presence checks use that connection's eligibility without relying on the CLI subscription login.

## Verification on 2026-12-27

| Area | Observed result |
| --- | --- |
| First visit | Verified email in the development inbox, accepted the suggested workspace name, opened the computer choices and created Mochi with setup deferred. Home offered account connection with no sample activity. |
| Provider | A blank custom model list blocked saving. Catalog discovery returned models from a real provider. Editing also required a nonempty list. |
| Chat | A second Bot answered 7 + 9 with 16 on the selected team connection. A new Bot greeted the user in Indonesian without a preference interview. |
| Groups | Creation opened the member picker. Adding Bots updated the sidebar and title. In a group with two Bots, only the mentioned Bot answered 23 + 25 with 48. The quoted mention showed the name. |
| Work | A real task returned 42 for 21 + 21. Home showed the reply and opened the task. Dismissing an existing question removed the empty section. |
| Routine | A Bot created a weekly Friday routine from chat. The provider chose 09:00 UTC, equivalent to 16:00 WIB. A focused test verified an explicit Asia/Jakarta recurrence and next instant. |
| Navigation | Checked the earlier More menu and opened provider and computer settings from the profile. Reviewed Paper and Ink in Chromium. |
| Loss of access | Removing the test connection showed an unavailable account and Bot without switching billing sources. Disconnected the isolated test computer and stopped test services. |

The focused checks cover 50 server tests and 38 web tests. Both TypeScript checks passed. The desktop mode screen was reviewed in the shared renderer's gallery. Native macOS permissions, commercial billing, external OAuth consent and scheduled delivery were outside this Linux test run. Redis scheduling was disabled. No real mailbox was connected.

## Workspace design gallery

Open `/gallery-workspace.html` on the web development server. The gallery opens with the current `Sidebar` and a simulated conversation with Mochi. The former `HomeView` is available only in the gallery under **Arsip Beranda → Sebelumnya**. Independent frames share a sample studio, three Bots, a group, a pending choice, recent tasks, a board item, a goal and a routine. Actions are local previews. The gallery uses no account, provider or workspace service.

Use [Saat ini](http://mamvps.tail5fcbb6.ts.net:8416/?design=actual&theme=ink) for the current application sidebar with three sample pins. The original **J · Orbit** study remains available for comparison. Try [Ink](http://mamvps.tail5fcbb6.ts.net:8416/?design=j&theme=ink), [Paper](http://mamvps.tail5fcbb6.ts.net:8416/?design=j&theme=paper) or [compare the two sidebars](http://mamvps.tail5fcbb6.ts.net:8416/?view=sidebar&set=orbit&design=j). The 280 px sidebar scrolls as a whole on short screens.

In the original Orbit study

- The Flow and Code text buttons switch between conversations and projects. Search and add follow the active mode. Switching modes preserves the selected conversation, its draft and the selected project for the current preview.
- Flow shows three pinned Bots above three more conversations with single-line previews. Obrolan opens the full list, including groups. Tasks remain on the Fokus home screen without a separate sidebar entry.
- The bottom row groups Obrolan, Inbox and Board in that order with equal spacing. Hover or focus an icon to see its name. Press Obrolan again or reselect Flow to return to pinned Bots and Fokus. The portrait opens the account and settings menu. The neighboring Marketplace button shows three locally hosted app logos.

The earlier A–I studies keep their Obrolan and Tugas lists. A–F integrate the profile into a pixel garden. G–I use a workspace monogram, account initials and a plain background.

Open [Sidebar → Menu bawah](http://mamvps.tail5fcbb6.ts.net:8416/?view=sidebar&set=menu) to try all nine footers together. The gallery renders each footer with the same controls, width and artwork used in the full sidebar. Choose a title to open the workspace. Use [A–C](http://mamvps.tail5fcbb6.ts.net:8416/?view=sidebar&set=abc), [D–F](http://mamvps.tail5fcbb6.ts.net:8416/?view=sidebar&set=def) or [G–I · Minimal](http://mamvps.tail5fcbb6.ts.net:8416/?view=sidebar&set=ghi&design=h) to compare full sidebars against the current application.

| Menu | Placement | Question to test |
| --- | --- | --- |
| A · Embun | The Pintasan heading introduces three outline icons above the profile. | Does one shared heading make the menu easier to recognize? |
| B · Saku | The portrait, circular pixel buttons and settings share one row below Mochi. | Is the portrait enough to identify the account? |
| C · Teras | Warm, wide pixel buttons sit above a wooden ledge with the profile. | Does the ledge make the profile easier to find? |
| D · Kuncup | Round controls sit between cherry trees above a centered portrait. | Is the profile easy to spot without distracting from the shortcuts? |
| E · Teduh | Three pastel buttons use familiar symbols. A fruit tree shelters Mochi beside the profile. | How quickly can someone find each destination? |
| F · Taman | Individual raised pixel buttons sit above the meadow and the full-width profile row. | Can someone distinguish buttons from garden artwork before hovering? |
| G · Garis | Three labelled rows align with the primary navigation. | Do the full labels help people find a destination? |
| H · Prisma | A row of color icons and labels sits above the profile. | Can people distinguish the three tools at a glance? |
| I · Rapat | The first name, three icon buttons and settings share a single row. | Are the shortcuts easy to find when space is limited? |

Garis and Prisma keep Papan, Kode and Marketplace visible. The other options use accessible names and reveal a tooltip on hover or keyboard focus. The three targets remain in place as the pointer moves. With motion enabled, Mochi follows the highlighted shortcut in Saku and Taman. The profile and settings open separate previews. Nara's pixel portrait belongs to the gallery fixture. The day and night scenes follow Paper and Ink.

Use **Bandingkan** for a side-by-side comparison with the baseline. **Arsip Beranda** still offers Fokus, Ringkas and Studio independently of the sidebar study. The URL records the view, choice, theme, inbox state and comparison mode. Reload or reset to discard simulated interactions. The sample pins reset with the frame. The application keeps the user’s own pin choices.

### Private desktop review

The confirmed review URL on this tailnet is [mamvps on port 8416](http://mamvps.tail5fcbb6.ts.net:8416/). Use the MagicDNS name that Tailscale Serve reports. A direct IP request on this port returned HTTP 404. The Mac could reach the named route. The earlier host-bound listener on 4186 timed out from the Mac and has been removed.

Refresh the gallery from the repository root with `node apps/web/scripts/build-workspace-gallery.mjs`. The build writes the gallery, compiled assets, favicon and three Marketplace logos to `.dev/workspace-gallery`. The product build keeps its existing entry point. A running Serve mapping picks up the new files on refresh.

To configure a new host, build first, then run the following from the repository root with a Tailscale operator or administrator account.

```sh
tailscale serve --bg --http=8416 "$PWD/.dev/workspace-gallery"
tailscale serve status
```

To retire this preview, use `tailscale serve --http=8416 off`. Leave other Serve ports in place.
