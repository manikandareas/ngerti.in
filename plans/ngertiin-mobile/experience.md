# Ngertiin Mobile experience

Part of the [mobile plan](../ngertiin-mobile.md). This file owns how the app looks, moves and speaks. Values were read from the prototype source; the file named under each screen is the one to port.

**How to check a screen.** Run `npm --prefix apps/web run dev`, open `/gallery-mobile.html?screen=<key>&os=ios|android&theme=ink&offline=1`, and put the phone next to it. The prototype screen is 393×852 points. All sizes below are points on iOS and dp on Android.

## 1. Foundations

### Colour

Colours come from [`packages/design-tokens`](../../packages/design-tokens/src/tokens.mjs) in two themes, Paper (light) and Ink (dark). The app follows the system unless the user picks one. Class names stay the same as on web: `bg-surface-canvas`, `text-primary`, `text-tertiary`, `bg-accent-primary`.

| Token | Paper | Ink | Use |
| --- | --- | --- | --- |
| `surface.canvas` | `#FAFAFA` | `#080808` | Page |
| `surface.sheet` | `#FFFFFF` | `#111111` | Tab bar on iOS, sheets |
| `surface.raised` | `#FFFFFF` | `#1E1E1E` | Cards |
| `surface.sunken` | `#F2F2F2` | `#1A1A1A` | Fields, quiet buttons, Android tab bar |
| `text.primary` / `secondary` / `tertiary` | `#191919` / `#555555` / `#666666` | `#FAFAFA` / `#CCCCCC` / `#AFAFAF` | Text |
| `accent.primary` | `#FF826D` | `#FF826D` | Fill only, with dark text on it |
| `status.attention` / `danger` / `success` | `#AA3125` / `#C02B3A` / `#1F784D` | `#FFA496` / `#FF5667` / `#38D591` | State text |
| `bubble.user` / `assistant` | `#EEEEEE` / `#F3F3F3` | `#333333` / `#1E1E1E` | Chat |

**Stage theme** is used by Review, Terminal and Remote in both Paper and Ink: canvas `#16151D`, sunken `#312F3E`, text `#FAF9FF`, tertiary `#B0ACC2`. Fixed colours outside the tokens: Talk overlay `#17131D`, terminal `#0F0E14`, key row `#1F1D29`, trackpad `#24222F`, snack `#2B2933`, balloon `#FFFAF0` with ink `#2C2B3D`, name tag `#201D2C`, lamp button `#FFCC81`, diff added `#12372A` / `#B6F5D0`, diff removed `#43202A` / `#FFC4C8`, review progress `#7EE2A8`.

### Type

System font on each platform: SF Pro and Roboto. Mono: SF Mono and Roboto Mono. The web's product fonts are not used here.

| Role | iOS | Android |
| --- | --- | --- |
| Tab title | 32 / 700, tracking −0.02 em, line 44 | 26 / 400, line 44 |
| Page title in bar | 17 / 600, centred | 20 / 500, left |
| Section heading | 17 / 600, 28 above | same |
| Row title, chat text | 17 | 17 |
| Row note | 15 | 15 |
| Button | 17 / 600 | 17 / 600 |
| Tab label, time | 12 / 500 | 12 / 500 |

Sizes scale with the system text size. Fixed exceptions: the pixel scene, tab labels up to 1.3×, Dynamic Island and widgets.

### Space and shape

| Item | iOS | Android |
| --- | --- | --- |
| Safe top in prototype | 62 | 46 |
| Safe bottom in prototype | 30 | 22 |
| Space kept clear above tabs | 112 | 180 (Talk button floats) |
| Side margin | 20 | 20 |
| Primary button | height 52, radius 16 | height 52, full round |
| Sheet radius | 34 | 28 |
| Card radius | 20 (Kantor, Board), 24 (Code), 28 (Deck) | same |

Real devices use their own safe areas. The prototype numbers are only for comparison.

### Motion

| What | Value |
| --- | --- |
| Every spring | stiffness 420, damping 40 |
| Press | scale 0.97, 160 ms, ease out |
| Push, iOS | from x 460 with the spring; the page behind moves to −90 |
| Push, Android | from x 70 with a fade, 260 ms |
| Back drag | starts within 16 of the left edge; completes past 130 or 500 pt/s |
| Cover (Deck, Connect) | y 900 → 0, 380 ms, `cubic-bezier(.22,1,.36,1)` |
| Sheet | spring from 700; closes past 110 or 600 pt/s |
| Haptics | light on select, medium on threshold crossed, success and warning on result |

With reduced motion: pages and sheets fade in 120 ms, no springs, Bots stand still, lights switch at once.

### Navigation

Four tabs and a Talk button. **Kantor** (`Building2`), **Chat** (`MessageCircle`), **Code** (`Code2`), **Kerja** (`CalendarCheck`). Icons 25, stroke 2.2 active and 1.7 idle.

- iOS: sheet surface, 1 pt line on top, five columns with 84 in the middle for Talk. Talk is a 66 accent circle.
- Android: sunken surface, four columns, active icon in a 62×32 pill of accent at 35%. Talk is a 66 square with radius 20, bottom right, 8 above the bar.
- Kantor's badge: 19 high, accent, the number of waiting decisions.

### Shared parts

Port of `kit.tsx`, `gestures.tsx`, `Segmented.tsx`, `PageFrame.tsx`.

| Part | Rules |
| --- | --- |
| Face | Circle tinted with the Bot's `avatar.*` colour, 32×32 sprite inside, nearest-neighbour scaling |
| Icon button | 44×44 target, icon 22, stroke 1.9 |
| Row | Minimum 60, side 20, gap 14 |
| Segmented | iOS: track radius 12, inset 3, raised thumb radius 10. Android: chips radius 10, gap 8, accent when selected |
| Swipe row | Action 92 wide. Opens past 46, runs past 190 |
| Hold button | 1,100 ms, red fill grows from the left. Release early cancels |
| Switch | 52×32 |
| Snack | Minimum 52, radius 18, 15 pt, action "Urungkan" in accent, 3.6 s |
| Empty | Face or icon, one sentence, one action. Never an illustration alone |

**States every list has.** Loading: three rows at 40% opacity after 250 ms, never a spinner on a screen that has cached data. Offline: the last data plus one line, "Terakhir 14.02". Error: the sentence and "Coba lagi". No permission: what role is needed.

## 2. Connect

`Connect.tsx`, screen key `connect`. Cover. Four steps, title 31 / 600.

| Step | Title | Content |
| --- | --- | --- |
| Scan | Arahkan ke kode di komputermu | 272 viewfinder, radius 34, 6 pt accent corners, moving line. Below: "Buka Ngertiin di web atau Mac, lalu pilih Akun, Sambungkan ponsel." Second button "Ketik alamat server" |
| Address | Alamat server kamu | One field, URL keyboard, `https://` added by the app. It calls `/mobile/config` and shows the server name before going on |
| Code | Cek email kamu | Email, then six 46×64 boxes, radius 14, one-time-code autofill. "Tempel 482 913 dari Mail" when the clipboard has six digits. Links: "Pakai kata sandi", Google, Apple |
| Ready | Kantormu sudah di ponsel | Faces of the user's Bots, a switch "Kunci dengan Face ID" or "sidik jari", "Masuk ke kantor" |

After a scan the app asks first: "Masuk ke **ngertiin.contoh.id** sebagai **Vina**?" with "Masuk" and "Bukan saya".

| Problem | Message and action |
| --- | --- |
| Camera refused | "Kamera tidak diizinkan." Buka Pengaturan / Ketik alamat |
| Code older than 2 minutes | "Kode ini sudah lewat. Kode baru muncul sendiri di komputermu." Pindai lagi |
| Not an Ngertiin code | "Ini bukan kode Ngertiin." Keep scanning |
| Server not reachable | "Tidak ada jawaban dari server ini." Coba lagi / Ubah alamat |
| Two-factor needed | Same six boxes, "Kode dari aplikasi autentikator" and "Pakai kode cadangan" |
| Server too old | "Server ini belum mendukung ponsel. Minta admin memperbaruinya." |

## 3. Kantor

`Office.tsx`, `Room.tsx`, `roomArt.tsx`, key `office`. Home.

**Top bar.** Server pill, height 44: green dot or `WifiOff`, server name, `ChevronDown` → Server sheet. Right: search 44, own face 42 → Akun.

**Room strip.** Height 424, one Computer per page. The scene is 100×100 pixel art, scaled from the bottom centre. Up to three Bots at desks.

| Element | Spec | Data |
| --- | --- | --- |
| Bot | Slot 150 wide, sprite 96, desk in front | Conversations on this Computer: running first, then asking, then most recent |
| Balloon | 36×28 above the head | Three moving dots = running. Accent `?` = a decision waits. `zz` = Computer asleep |
| Name tag | 13 / 600 white on `#201D2C` | Bot name |
| Lights | `#0D0B16` at 66% over the scene, 500 ms in 4 steps | On when the Computer is online |
| Lamp button | "Nyalakan lampu" → "Membangunkan…" at 34% from top | Boxes only. A Mac shows "Nyalakan dari Mac-mu" as text |

Under the scene: "**MacBook Vina** · 2 Bot bekerja" (or "menyala", "tidur", "terakhir terlihat 14.02") and 8 pt page squares. Tap a Bot → its chat, or the Deck at its card when it asks. Hold a Bot → Bot page.

**Waiting card.** Radius 20, accent, two more cards peeking behind at 65% and 35%. Face 52, "Aria menunggu, 2 lagi di belakangnya" 15, title 19 / 600. Opens the Deck. When empty: "Tidak ada yang menunggu kamu. Bot jalan terus."

**Sekarang.** Up to three rows: a run in progress → Run sheet; a Task ready to review → Review; the next Routine → Kerja.

First use, no Computer: an empty lit room, "Belum ada komputer di sini." and "Tambahkan dari web". No Bot: "Ajak Bot pertamamu" → Bot baru.

## 4. Keputusan (Deck)

`Deck.tsx`, key `deck`. Cover. Header "3 menunggu kamu" 22 / 600 and `X`.

**Card.** Radius 28, inside 24. Face 56, title 27 / 600, detail 17. Cards behind: scale −0.05 and +22 down each. Drag turns the card ±9° over ±240.

| Move | Past | Stamp | Allowed when |
| --- | --- | --- | --- |
| Right | 120 | Izinkan | Command or plan, not destructive, not cut |
| Left | −120 | Tolak | Always |
| Up | −130 with less than 110 sideways | Tunda 1 jam | Questions only |

Stamps fade in from 30 to 120. Exit: x ±520 turned 16°, or y −760, in 320 ms. A move that is not allowed springs back with a warning haptic and "Yang ini perlu dijawab dengan tombol."

| Kind | Body | Buttons |
| --- | --- | --- |
| Question | Options as buttons, minimum 54. Several choices: check rows and "Kirim". Free text field when there are no options | Tunda 1 jam |
| Plan | Numbered steps, "Baca rencana lengkap" | Tolak / Setujui |
| Command | `#16151D` block, mono 15, scrolls inside. "Sisa 6.42" top right, red under a minute | Tolak / Izinkan sekali |
| Destructive command | Same, plus one line on what is lost | Tolak / **Tahan untuk hapus** |
| Website sign-in | Site, account name, which Bot asks | Tolak / Izinkan (Face ID first) |
| Secret or integration | What is asked and where it is used | Isi di sini / Buka di web |
| Other | Short text | Buka chat |

A command is destructive when it matches the list in `isDestructive` (`rm`, `drop`, `delete`, `truncate`, `reset --hard`, `push --force`, `destroy` and similar). The list only makes approving slower. It never approves anything by itself.

**After answering.** The card leaves and the snack says "Diizinkan. Urungkan". The answer goes out after 3.6 s, at once when the app leaves the screen, and at once when under 15 s remain. If the server says `409`, the card's place shows "Sudah dijawab di tempat lain" or "Waktunya habis. Aria sudah diberi tahu."

Offline: gestures and buttons off, "Kamu sedang offline. Kartu tetap di sini sampai kamu tersambung lagi." Done: Face 128, "Beres semua", "Kembali ke kantor".

## 5. Bicara (Talk)

`Talk.tsx`, key `talk`. On every tab.

1. Hold 220 ms. The button moves to the centre, becomes a circle at 1.18, and the overlay `#17131D` covers the screen.
2. Speak. The text appears live, 31 / 500, line 1.25. Five bars follow the microphone level.
3. Slide to a face. Five faces of 68 on an arc at `[-138,-96] [-80,-176] [0,-208] [80,-176] [138,-96]`, entering 25 ms apart (spring 380 / 26). The aimed face grows to 1.28 with a 4 pt accent ring. Hit radius is 0.85 of its width.
4. Release to send. Hint: "Geser ke Bot, atau lepas untuk **Mochi**" → "Lepas untuk mengirim ke **Aria**". Slide to `X` at the top right to cancel.

Tap instead of hold → Tugas baru sheet with the keyboard. Five faces: the Chief of Staff in the centre, then the most recently used Bots.

After release: snack "Dikirim ke Aria. Lihat". With no speech: "Tidak terdengar apa-apa." and nothing is sent. Microphone refused: the overlay offers "Tulis saja" and "Buka Pengaturan".

VoiceOver and TalkBack: the button is "Beri tugas" and opens the sheet.

## 6. Chat

**List** (`Chats.tsx`, key `chats`). Search and `Plus`. Rows with Face or up to three Faces, 56. Title 17 / 600, last message 15 in one line, time 12, unread dot in accent. A waiting Bot shows "Menunggu jawabanmu" in attention colour. Swipe left: Arsipkan, with undo.

**Conversation** (`Chat.tsx`, key `chat`). Nav: Face 34, name, note "Bekerja di MacBook Vina" or "Offline, pesan dikirim nanti".

| Part | Spec |
| --- | --- |
| Bubble | Radius 22, tail corner 6, text 17 at 1.42, width up to 86% (assistant 90%) |
| Reply | Swipe a bubble right past 90, elastic 0.55 → strip above the composer |
| Hold a bubble | Salin, Balas, Bagikan, Buat tugas |
| Decision | Card inside the bubble: "Putuskan" → Deck at that card. Later "Sudah diputuskan" |
| File | Icon, name, size, tap to open, share |
| Steps | One quiet line "6 langkah", opens the Run sheet. Never raw commands in the list |
| Run bar | Radius 20, minimum 52, Face 38, "Mengubah file · 6 mnt", stop button. After stop: "Balasan dihentikan. Goal tetap berjalan." |
| Composer | `Plus`, field up to 128 high, radius 22 iOS and 26 Android, send 44. In groups, `@` chips 44 high above it |
| Not sent yet | Bubble at 60%, "Menunggu koneksi". Tap → Kirim ulang / Hapus |
| Queue | While a run is active the button says "Antrekan"; hold it for "Belokkan sekarang" |

Opening a chat goes to the first unread message. New text follows only when the user is at the bottom; otherwise a round button with an arrow appears.

**Sheets.** Tambahkan: Foto, Galeri, File (up to 100 MB), Skill, Sebut, and the Full Access switch. Turning it on asks once: "Bot bisa menjalankan perintah tanpa bertanya di percakapan ini." Run: steps with state, "Tambahkan arahan", "Hentikan balasan ini".

## 7. Code

**List** (`Code.tsx`, key `code`). Header buttons `Terminal` and `Plus`.

- **Ready card** on top: radius 24, four real changed lines on `#16151D`, title 21 / 600, "Baca 7 perubahan", +128 −41.
- Groups: Sedang dikerjakan, Ditunda, Selesai. Row: provider icon in 44 with radius 14, title, branch in mono 13. Swipe left: Tunda or Bangunkan.
- Nothing ready: the card is absent. No project: "Belum ada project. Tambahkan dari web."

**Review** (`Review.tsx`, key `review`). Stage theme. One hunk per vertical page.

| Part | Spec |
| --- | --- |
| Progress | Segments 4 high, `#7EE2A8` when read |
| Title | 24 / 600: file name, then the function from the hunk header. Mono 13 path below |
| Lines | Mono 14, row minimum 34, long lines scroll sideways together. Tap a line to mark it with an accent outline |
| Actions | "Komentar" or "Baris 42", and "Oke" to go to the next |
| Big or binary files | "File ini terlalu besar untuk ponsel. Buka di web." It still counts as a page |
| Last page | 31 / 600 "Semua sudah dibaca" or "2 komentar", list of comments, "Commit dan buka PR" or "Kirim komentar" |

Ship sheet: title, message, draft switch, "Push dan buka PR", or "Kirim ke Bot". Progress shows the real steps: Commit → Push → PR, and stops at the one that failed.

**Terminal** (`Terminal.tsx`, key `terminal`). `#0F0E14`, mono 14 at 1.65, accent `$`. Chips with recent commands. Key row `esc tab ctrl / | - ~ ↑` on `#1F1D29`, 44 high, `ctrl` sticks for one key. Back leaves the shell running for five minutes.

## 8. Layar komputer (Remote)

`Remote.tsx`, key `remote`. Stage theme.

- Screen 300 high in portrait, full in landscape. Zoom 1.45 follows the pointer; the button switches to fit.
- Pointer: coral while the Bot holds it, dark while you do.
- State line: "Aria yang memegang", "Kamu yang memegang", "Tidur".
- "Ambil alih" sends the control request and shows "Meminta…" until the server confirms. "Kembalikan ke Aria" gives it back. Leaving the page gives it back too.
- Trackpad: radius 26, dotted `#24222F`, gain 1.1. Move under 6 pt = click. Two fingers scroll. Hold then drag = drag. Two-finger tap = right click.
- Keyboard button opens the system keyboard; typed text goes to the Computer.
- Busy: "Orang lain sedang memegang layar ini." Unsupported: the button is absent.

## 9. Kerja

`Work.tsx`, key `work`. Segmented Hari ini / Board / Goals.

**Hari ini.** Time column 50, Face 44. Past and future on one line of time, a 3 pt accent line at now with "14.05". Swipe: Jeda or Lanjutkan. A failed row: reason in one line and "Bangunkan dan coba lagi" or "Coba lagi".

**Board.** Column tabs 17, underline 3 accent, counts. One column per page. Card radius 20, inside 16: ID mono 13, title 19 / 500, Face 34, state. Hold 380 ms lifts the card; the bar at the bottom says "Taruh di Dikerjakan" and "Batal" while columns still page. Tap → ticket sheet with the columns in a grid and "Buka percakapan".

**Goals.** Face 56, title, "Jalan. Cek berikutnya 16.00". "Terhambat" in attention colour opens its card in the Deck. Bottom: "Titipkan tanggung jawab baru".

## 10. Bot

`BotPages.tsx`, keys `bot`, `newbot`.

**Bot page.** Banner 190 with the room, sprite 160, name 27. Buttons Chat and Layar. Tanggung jawab: Goals and Routines with switches. Cara kerjanya: Bekerja di, Runtime, Model, Instruksi, Memori.

**Bot baru.** Face 224, "Kocok wajah" (or shake the phone), name 32, Bekerja di, "Ajak bergabung". The face hops when it changes.

## 11. Akun

`Account.tsx`, `Lists.tsx`, keys `account`, `computers`, `market`, `usage` and lists.

- **Tempat kerja**: Komputer, Marketplace, File, Login & browser.
- **Kamu dan tim**: Notifikasi, Memori, Pemakaian, Anggota, Audit, Keamanan.
- "Sambungkan server lain", then "Keluar" and "Hapus akun" (Buka di web for billing and integrations).

| Page | Content |
| --- | --- |
| Komputer | CPU and memory bars, runtimes with sign-in state, "Layar", "Tugas di sini", or "Bangunkan" |
| Marketplace | Segments Aplikasi, Skill, Template. Buttons Pasang / Terpasang / Ajak |
| Pemakaian | Meters per provider with the reset time, seven bars for the week |
| Notifikasi | Keputusan, Balasan selesai, Rutin gagal, Komputer mati; "Jawab dari layar kunci"; quiet hours follow the system |
| Keamanan | Biometric lock, signed-in devices with "Keluarkan" |
| Login & browser | Sites and account names. "Kelola di web" for passwords |
| Memori, Anggota, Audit, File | Lists; swipe Hapus where the role allows |

**Server sheet.** Each server with name, address, waiting count and a check. "Sambungkan server".

**Cari.** One field, results grouped Bot, Chat, Tugas. Recent searches stay on the phone.

## 12. Outside the app

`System.tsx`, `Lists.tsx`, keys `lock`, `widgets`.

| Surface | Content |
| --- | --- |
| Notification | "Aria perlu izin" with Tolak and Izinkan sekali. After the answer on iOS: "Diizinkan" replaces it for 5 s |
| Live Activity | Face 56, title, activity line, elapsed time 25 in accent, "Buka". Up to three runs, "+2 lagi" |
| Dynamic Island | Compact: Face 26 and time 14 / 600 accent. A waiting decision shows `?` instead of the time |
| Android card | One ongoing notification in the silent channel: Face, title, activity, elapsed. It goes away when nothing runs |
| Widget, medium | Office at 168 on `#FFE4BB`: up to three Bots, "2 Bot bekerja", "Berikutnya jam 16.00" |
| Widget, small | Accent, count 52, "menunggu kamu", faces → Deck |
| Widget, small | Dark, "Bicara ke Bot" → opens Talk |
| Lock screen, iOS | Circular count, one-line status |

"Hentikan" is not on the Live Activity: a button there runs only while the app process is alive, and a stop that silently does nothing is worse than one more tap. Tapping opens the Run sheet, where stop is confirmed by the server.

## 13. App lock and appearance

With the lock on, the app covers itself when it leaves the screen and asks for Face ID after one minute away. A Deck opened from a notification button asks as well. Appearance: Ikuti sistem, Paper, Ink.

## 14. Words

- Indonesian, informal "kamu". Verbs on buttons. No exclamation marks.
- Say what happened, then what the user can do. "Tidak bisa mengirim. Coba lagi."
- Bot, Goal, Board, Code, Computer names and Runtime keep the product's terms. "Komputer" in Indonesian sentences.
- Times as `14.05`, relative up to an hour ("6 mnt"), then a clock time, then a date.
- Never "Izinkan selalu": the server has no such answer for commands.

## 15. Accessibility

| Gesture | Other way |
| --- | --- |
| Deck swipes | Buttons on the card, and accessibility actions Izinkan, Tolak, Tunda |
| Swipe row | The same actions in a long-press menu |
| Hold to delete | With a screen reader: button, then a confirmation dialog |
| Talk | "Beri tugas" opens the text sheet |
| Board lift | "Pindahkan" in the ticket sheet |
| Trackpad | Hardware keyboard and mouse are passed through |

The office scene is one element: "MacBook Vina, menyala. Aria bekerja, Bima menunggu jawabanmu." followed by one button per Bot. Status is never colour alone. Contrast is at least 4.5:1 for text, and text on accent is always dark.
