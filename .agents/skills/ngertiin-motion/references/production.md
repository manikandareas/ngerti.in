# Producing an Ngertiin motion piece

Run commands from `apps/motion`. For a new story, give it its own `campaigns/<slug>/`, build path, timeline ID, audio cache keys and output name. Keep the existing masters intact. Generated work goes in `build/`, reusable recordings in `audio/cache/` and requested deliverables in `output/`. These directories are local and may be absent on another machine.

## Borrow techniques from Who’s We?

The time ranges below locate examples in `output/Ngertiin-Whos-We.mp4` and the skill’s listening copy. Choose only the techniques that serve the brief. Source paths in this table are relative to `campaigns/whos-we/`.

| When | What to notice | Where to look |
| --- | --- | --- |
| 0–1.5 s and 37.5–40 s | An orange pixel becomes Bao. The sprout keeps moving after landing, letters settle in sequence, and the face changes between greeting and farewell. | `brand.js`, `cast.js` |
| 2–5.7 s and 29.5–32.5 s | Revisit the same framing and gesture. Two muted failures become one clear tap and a visible success. | `phone.js`, `studio-north.tsx`, `sound.mjs` |
| 11–16 s | Grow a device’s composer into a readable page. Type the request, hit Enter and let the actual delegation rows appear in rhythm. | `product.js`, `extract.mjs`, `layers.css` |
| 16–23.5 s | Layer distant scenery, a working foreground and small harness stickers. Pass an object between characters, then open white space for the draft. | `garden.js`, `studio.js`, `story.js` |
| 23–30.5 s | Follow a line from draft to diff to landscape. Pan a rising sound with the moving pixel and leave a gap before the test. | `product.js`, `story.js`, `sound.mjs` |
| 32.5–37.5 s | Preserve the test image as the camera pulls back. Return to the human reaction and let the music recede. | `product.js`, `studio.js`, `dialogue.mjs` |

## Picture

- Draw original pixel art at a consistent logical resolution. The wide example uses 384×216 at 5× with rounded coordinates and smoothing off. Keep silhouettes readable at thumbnail size. Cache static layers, shift distant scenery more slowly and animate details such as a glance, moving light or rising steam.
- Use white space, dark ink (`#172436`), orange (`#ff691f`) and DM Sans as starting points for brand graphics. Keep product text and icons at display resolution with their native styles. For dialogue, compact dark captions with a subtle speaker color can keep the center clear.
- Mount components from `../web/src` with approved fixtures. The example uses the website demo, captures DOM and CSS, then animates them in an isolated Paper theme. Check avatar and mention, model, runtime and usage when framing a composer. Crop redundant chrome. Keep names, numbers and states consistent across shots. Studio North is a fictional example site.
- Drive the background canvas, UI and foreground from one seekable GSAP clock in HyperFrames. Wait for images and fonts. Capture the full composition so the DOM survives. When changing duration, update scene times, captions, poses, audio length and Bao’s closing cue together. Reframe portrait layouts around the action.

## Sound

- Start with the beats that change meaning. Place the audible attack on the visible press or landing, accounting for leading silence. Try a short pluck for a handoff, a softer lower reply for failure or a rising pair for completion. Keep ambience quiet and use effects selectively.
- Choose tempo and instrumentation by the action. The reference uses 120 BPM, warm bass, muted guitar, mallets and short synth accents. Its groove starts after “I’m the only human.” If using speech, give the speaker a reason to talk. Keep a conversational read close and clear. Cut to the chosen performance, then align captions and visible reactions.
- Reuse the D5–A5 glass signature in `components/bao-audio.mjs`. Pass the actual closing time to `bookends` and leave the second note room to decay. Use the bundled MP3 for listening only.
- For authorized new audio, prefer ElevenLabs MCP. Check available usage and estimate the batch. Select voices from `creative_list_voices`, use `creative_generate_speech` for VO and `creative_generate_in_flow` for instrumental music and individual effects. Cache takes locally. Resolve any pending generation before spending again. Keep credentials and signed URLs out of source, previews and logs.

## Run the right campaign

Use Node 24+, Bun, FFmpeg and ffprobe. If dependencies are missing, run `bun --no-env-file install --frozen-lockfile --ignore-scripts`. Install Chromium with `node_modules/.bin/playwright-core install chromium` if needed, or set `HYPERFRAMES_BROWSER_PATH`.

**Who’s We?** uses its own entry points. Even composition reads `friend1.audio` and `founder1.audio` from `audio/cache/whos-we/` for mouth poses. Mixing also needs `score`, `air`, `blocked` and `trail` there, plus shared effects in `audio/cache/` and `audio/cache/before-send/`. Check the cache before rebuilding. For a silent concept, keep the new timeline independent of paid audio.

| Task | Command |
| --- | --- |
| Compose using the saved UI when present | `node campaigns/whos-we/compose.mjs` |
| Intentionally refresh the demo snapshot from the current web and www workspaces | `node campaigns/whos-we/compose.mjs --refresh` |
| Render picture to `build/we-final/picture.mp4` | `node campaigns/whos-we/compose.mjs --render` |
| Audition the mix in `build/we-final/mix.wav` | `node campaigns/whos-we/sound.mjs --mix-only` |
| Replace the campaign master using the rendered picture | `node campaigns/whos-we/sound.mjs` |

**Earlier campaigns.** The shared format and verification scripts only know these campaigns.

- `bun --no-env-file run master` targets Morning Routine. Build the demo when stale with `(cd ../www && bun --no-env-file run build)`, then run `node scripts/capture.mjs`. For a quick check use `node scripts/render.mjs proof` or `node scripts/compose.mjs wide` followed by `node scripts/inspect.mjs wide`.
- For Morning Routine audio, `node scripts/audio.mjs` estimates missing assets and `--usage` reports cached receipts. Its `--generate` option uses the paid API directly. For cached revisions run `node scripts/mix.mjs wide` then `node scripts/verify.mjs wide`. The render, mix and verify scripts also accept `vertical`, `feed` and `teaser` for that campaign.
- `bun --no-env-file run send` targets Before I Hit Send.

## Check the encoded master

Watch a normal-speed pass. Scrub both sides of transitions, read the key UI at phone size, and listen for abrupt cuts or masked speech. Verify the actual file with ffprobe and FFmpeg’s `ebur128=peak=true`. The wide delivery defaults are 1920×1080, 60 fps, H.264 yuv420p, stereo AAC at 48 kHz and matching stream durations. `scripts/finish.mjs` targets −14 LUFS and −1.8 dBTP before encoding. Deliver only the requested versions.
