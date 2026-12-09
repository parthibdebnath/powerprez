# Powerprez

A fast, Keynote-styled presentation editor for the web, built around a true **Morph** transition. It runs smoothly on low-end computers with no GPU, works offline once loaded, and can publish a deck as a link anyone can open.

## Highlights

- **Morph.** Duplicate a slide, change it, and choose Morph.
  - Objects are matched by identity, by `!!name`, or by content.
  - Position, size, rotation, flips, fill colours and gradients, borders, shadows, opacity, corner radius, image crop and chart data all animate.
  - A shape can morph into a different shape type.
  - Text can morph by **Objects**, **Words** or **Letters**. **Simple** never splits text: the same objects move, everything unrelated fades.
- **Editor.**
  - 40 shapes, text boxes and lines or arrows.
  - Images: crop, masks, filters and replace.
  - Video and audio files, YouTube and Vimeo links, tables with merged cells, and 8 chart types.
  - Groups, with editing inside groups: double-click to enter, Esc to leave. It works with nested, rotated and flipped groups.
  - Align and distribute, smart guides, grid, lock and hide, an objects list, format painter and Find & Replace.
  - Undo and redo, and copy/paste between decks and slides.
- **Slides.** 10 layouts, 12 themes with editable theme colours and fonts, backgrounds (colour, gradient or image), skipped slides and speaker notes.
- **Motion.** 22 transitions plus Morph. Builds cover 35 entrance, 27 exit and 25 emphasis effects, plus motion paths that can glide, walk or swim.
  - Builds can run on click, with the previous build or after it, with delay, duration, repeat or loop, and easing.
  - Kinetic type: letters or words rise, drop, focus, assemble, fall or scatter.
  - VFX-style looks: glitch, neon flicker, 3D flips and unfolds, light speed and elastic.
  - Creature motion: walk in/out (stepping, rocking, hopping) and swim in/out (waves), also in place and along motion paths.
  - Sound clips on builds and transitions: play with the effect or once it finishes, with volume, a wait and looping until the next slide. Clips are stored with the deck, so they travel with saved files, the cloud and published links. The presenter view stays silent; sound comes from the slideshow or audience window.
- **Interactivity.** Objects react while you present. See [docs/INTERACTIVITY.md](docs/INTERACTIVITY.md).
  - **Hover effects** (lift, grow, move, tilt, 3D turn, glow, spotlight, reveal…) play forward on hover and reverse when the pointer leaves.
  - **Click effects** toggle a state or play a one-shot. Neither kind advances the slide.
  - Follow-the-pointer **3D Tilt** (with glare) and **Magnetic**.
  - Any object can be the target, so a button can reveal a caption or move another object.
- **Branching.** Click an object to jump to any slide, skipped ones included, optionally **zooming** out of that object.
  - **Go Back** returns along the link, and branch slides can **return** automatically when they're done.
  - Presenter view mirrors all of it to the audience window.
- **Audience answers and live values.** Ask the room, type in what they say, and let the slides do the maths. See [docs/LIVE-VALUES.md](docs/LIVE-VALUES.md).
  - Make any text box or shape an **answer field** (Format › Text › Audience Answer). During the show, click it, press Tab, or just start typing a number; Enter keeps it, Esc undoes it.
  - Or make it a **slider** with your own start, end and step, and drag it during the show.
  - Any text can show and calculate with answers and fixed values: `{{ pctoff(guess, price) | 0.0% }}`, `{{ if(guess > price, "Too high!", "Too low!") }}`. The inspector's formula builder writes these for you, and the editor previews them with sample values.
  - Everything updates as you type, including slides already built ahead and Morphs. The presenter view has an Answers panel and sends answers to the audience window keystroke by keystroke.
  - Answers survive an accidental Esc, a reload or a crash (kept 12 hours); starting from the first slide begins afresh.
- **Liquid glass.** Turn any shape into a glass lens that magnifies and bends what's behind it, with magnify, refraction, frost, tint, rim light and depth sliders, plus Magnifier, Clear, Frosted and Bubble presets. Insert › Liquid Glass Magnifier adds one ready to use. It stays live while presenting: builds and Morphs under it play inside it, and on a Move path it sweeps across the slide. See [docs/LIQUID-GLASS.md](docs/LIQUID-GLASS.md).
- **Off-slide objects.** Objects parked partly or fully outside the slide stay visible in the editor, dimmed on the canvas around it, so you can place entrances and motion paths precisely. They're hidden while presenting. Toggle with View › Show Objects Off the Slide.
- **Presenting.** Play or Present fills the screen with the slide and nothing else; controls appear only when the mouse goes to the bottom middle. Also:
  - optional presenter view, showing current and next slide, notes, a timer and a separate audience window
  - laser pointer, black or white screen, and a slide grid
  - auto-advance and loop
  - built to keep going: if one object fails to draw it's left out; if the show itself fails it picks up again on the same slide, skipping a slide that keeps failing, and as a last resort carries on in a plain safe mode (finished slides, no animation)
  - shared links download every picture, sound and video before the show starts (retrying failures), so a flaky network can't leave a slide incomplete; the whole app is stored for offline use when first visited
- **Screen & Stress Test.** A built-in deck at `/p/screen-test` (also on the home page, no sign-in) for trying out a computer and projector: the screen's shape, how close to the edges is safe, what the back row can see, then heavy glass, Morph, builds and video, with a report of how smoothly they ran. See [docs/SCREEN-TEST.md](docs/SCREEN-TEST.md).
- **Cloud library.** Sign in with a library name and password, and every change autosaves online a moment after you make it. Sign in on another computer to pick up where you left off. See [docs/CLOUD.md](docs/CLOUD.md).
  - End-to-end encrypted: presentations and media are encrypted in the browser with your password, so the server only stores ciphertext.
  - Works offline: changes wait on this computer and upload when you reconnect. Edits made at the same time on two computers ask which version to keep, or keep both.
- **Files.** Autosave in the browser (IndexedDB), save and open `.pprez` files, export to PDF, and publish a share link through Vercel Blob.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173 (cloud library runs locally in .cloud-dev/, site password "dev")
npm test           # unit tests (vitest)
npm run build      # typecheck + production build in dist/
```

Node 18 or newer works locally. Vercel builds with Node 24.

## Deploy to Vercel

1. Import the repository in Vercel, or run `npm i -g vercel` and then `vercel` in this folder. The framework is detected as Vite.
2. To enable **publishing**, go to Storage → Create → **Blob** and connect the store to the project. This sets `BLOB_READ_WRITE_TOKEN`. Then redeploy.
3. Set `PUBLISH_PASSWORD` (Settings → Environment Variables, Production) and redeploy. It's required: publishing stays off until it is set, so nobody else can write to your storage. It's checked only on the server and is never included in the site's code. Use a long random value, e.g. from `openssl rand -base64 24`.

The **cloud library** uses the same Blob store. Creating a library asks for `PUBLISH_PASSWORD` once, as the "site password", so strangers can't fill your storage. Signing in afterwards needs only the library's own name and password.

Shared links have the form `https://<your-app>/p/<id>`. Only the browser that first published a deck holds its private edit key, so only that browser can republish over the same link.

## GitHub Pages mirror

`.github/workflows/pages.yml` deploys the same app to GitHub Pages on every push to `master`. The two sites back each other up:

- Either site can publish. The Pages copy calls the Vercel functions (`VITE_API_ORIGIN`), which accept cross-origin calls only from the origins in `CORS_ORIGINS` (default: the GitHub Pages origin). The password is still required.
- Every published deck gets a link on each site (`VITE_SITES`, primary first), and either link plays it.
- If the functions can't be reached, viewers load the deck straight from the public Blob store (`VITE_BLOB_BASE`).

Both sites read from one Blob store, so a Blob outage affects both. Each site keeps its own browser storage, but a cloud library works from either site: sign in to the same library on both and your presentations follow you.

## Architecture

| Path | Purpose |
|---|---|
| `src/model` | Document types, themes, layouts, shape geometry, the showcase deck |
| `src/render` | One DOM/SVG renderer shared by the editor, thumbnails, player, PDF export and Morph |
| `src/engine` | Morph matching and interpolation (`MorphStage`), transitions, builds, easing |
| `src/present` | Player (persistent layers, pre-armed Morph), slideshow and presenter view |
| `src/editor` | Canvas tools, text and table editing, commands, menus, shortcuts |
| `src/inspector` | Format, Animate and Document panels |
| `src/io` | IndexedDB (incremental per-slide autosave), `.pprez` zip files, image import, publishing |
| `src/io/cloud*.ts`, `src/ui/Cloud.tsx` | Cloud library: key derivation and encryption, sync queue, conflicts, sign-in sheet |
| `api/` | Vercel functions: client-upload tokens, published-deck fetch, status, and the cloud library (`cloud.ts`, logic in `_cloud.ts`) |

### Performance choices

- Morph frames update the DOM directly from a single `requestAnimationFrame` clock. React does no per-frame work, apart from charts and lines.
- Timing comes from the clock, so a slow machine drops frames rather than slowing the animation down.
- The next slide is always pre-rendered, and the Morph stage is pre-built while idle, so the click itself does almost nothing.
- The navigator is virtualized, so only nearby slides render. Thumbnails mount at most two per frame, as low-priority React transitions.
- Routes are code-split, so a shared link downloads the player but none of the editor.
- Autosave writes only the slides that changed.
- Imported photos are downscaled to a maximum edge of 3200 px.
- Blur effects are switched off on low-memory devices.

## Quality checks (`scripts/`)

These scripts use the system Chrome through `puppeteer-core`. Run `npm run dev` (port 5173) and/or `npx vite preview` (port 4173) first.

| Script | What it checks |
|---|---|
| `screen-test.mjs [outdir] [baseURL] [throttle] [WxH]` | The Screen & Stress Test from the home page on five screen shapes: every click, charts fill the screen and name its shape, the report covers every test, no errors |
| `offslide.mjs` | Objects off the slide stay visible (dimmed) and selectable in the editor, the canvas scrolls to them, no seam at the slide edge, long text can't scroll the slide, the slideshow still clips |
| `glass.mjs [outdir] [throttle]` | Liquid glass lens: shows what's beneath, selection, presets, frame times dragging it and presenting it |
| `glass-live.mjs [outdir] [throttle]` | Liquid glass while presenting: builds and loops under the lens, a lens sweeping on a Move path, a Morph under a growing lens; frame times |
| `torture-deck.mjs <mediaDir> <out.pprez>` | Builds the torture deck: every transition and direction, every build effect, Morph chains through in-between slides, glass, sounds, video, GIF, groups, auto-advance, hidden slides and both sample decks |
| `marathon.mjs <deck.pprez> <outdir> [base] [phases]` | Presentation-day run on the production build (`vite preview`): forward, again, backward, 4x CPU, key mashing, mid-transition freezes / resizes / network loss / hidden tab, five screen sizes, memory over repeated runs. Every finished slide must look identical every time |
| `plain-present.mjs [outdir] [baseURL]` | Play and Present go straight to full screen in one click: no presenter view, second window or controls over the slide until the mouse goes to the bottom middle |
| `presenter-sync.mjs <deck.pprez>` | Presenter view drives the audience window through a whole deck: same slide and build step after every click, after a burst of fast clicks and after reloading the audience window |
| `firefox-run.mjs <deck.pprez> <chromeShots>` | The torture deck in Firefox: every click, no errors, and each finished slide compared with Chrome's |
| `fullscreen.mjs` | Only Esc ends the show: switching tabs or full screen ending by itself keeps it running, and the next key or click returns to full screen |
| `recover.mjs` | The show recovers from failures (resumes the slide, skips a slide that keeps failing, safe mode) and keeps the screen awake |
| `offline-cold.mjs` | The whole app is stored on the first visit: editor, slideshow and shared-link viewer open offline |
| `flaky-share.mjs <deck.pprez>` | A shared link on a failing network: every download fails at first, then the network drops; every picture and video must still show on every slide |
| `live-values.mjs` | Answer fields and live values end to end: typing straight away, Enter, Esc, a bad number, clicking away, later slides and Morphs updating, restarts keeping or clearing answers, presenter view → audience window |
| `slider.mjs [outdir] [baseURL]` | Answer fields with a slider: inspector settings, dragging by mouse and touch, typing, Esc, turned / flipped / grouped / oval / glass boxes, self-sizing boxes, Morph, presenter view → audience window, slow CPU, safe mode |
| `glass-shift.mjs` | A liquid-glass lens shows what lies beneath it in the same place at different screen sizes and pixel densities (editor and slideshow) |
| `glass-perf.mjs [throttle]` | Production build: glass vs. plain shape for dragging, typing, slide switching, builds, sweeps and Morph, CPU-throttled |
| `text-format.mjs [outdir] [baseURL]` | The Text panel shows what the text really looks like and changes exactly that: boxes, carets, selections, mixed sizes, several boxes, shrunk text, shortcuts, undo while editing |
| `autofit.mjs` | Resize Box to Fit Text and Fit Box Tightly Around Text: text boxes, placeholders, shapes (glass ones too), typing, font changes, anchoring |
| `passthrough-gap.mjs` | In-between slides hand off without a pause: frame-by-frame stillness at each join (fade, push, Morph, builds, chains, busy slides) |
| `sounds.mjs [outdir]` | Sounds on builds and transitions: picks an audio file in the inspector, presents, and checks each clip starts on time, plays, loops and stops |
| `gaits.mjs [outdir] [throttle]` | Walk / swim builds, in place and on a motion path: filmstrips and frame times |
| `genie-builds.mjs` | Genie build in/out really animates for shapes, text and images |
| `morph-glyph-pixels.mjs` | Every theme: Morph's floating letters land on exactly the real text's pixel rows (`AT=4600` checks the end frame) |
| `audit.mjs` | Bugs that lost or changed work: text leaking into a duplicated slide, Undo while typing, leaving right after a change, grouping, quick drags, copies of interactive objects, find & replace, auto-advance behind a black screen |
| `spotlight.mjs [outdir] [baseURL]` | Spotlight effect: fast moves between spotlighted objects, clicks, tooltips and builds always end with every object back at its own opacity |
| `morph-simple.mjs [outdir] [baseURL]` | Morph by Simple: text is never split, unrelated text fades, the same text moves and grows as one |
| `morph-dash.mjs [outdir] [baseURL]` | A dash in the same place on both slides stays put through a Morph in every mode, including shrunk text, mixed sizes, theme fonts and line shapes |
| `video-fullscreen.mjs [outdir] [baseURL]` | A video going full screen and back keeps the show going full screen; online videos show no hover tooltip |
| `built-in-deck.mjs [outdir] [baseURL] [id] [thumb]` | A presentation shipped with the site (public/decks/<id>) has a home screen card, plays view-only at /p/<id> with every picture, and has no download; `thumb` saves a new card picture |
| `morph-text-perf.mjs [throttle]` | Frame times of a letter-by-letter Morph on a long paragraph |
| `cloud-sync.mjs` | Cloud library with two simulated devices: create, autosave, encryption at rest, sign-in elsewhere, media, live updates, offline edits, conflicts, deletions |
| `interactive.mjs`, `presenter-interactive.mjs` | Hover/click effects, zoom links into skipped slides, Back and return-at-end, new builds, presenter → audience mirroring |
| `perf.mjs [throttle]` | Live slideshow frame times under CPU throttling with the GPU disabled |
| `stress.mjs 300x40 [throttle]` | Editor on a 300-slide deck with 40 objects per slide: load, switching, drag, typing, autosave, memory |
| `stress-play.mjs` | Morph with 40 objects per slide at 6× CPU throttle |
| `fuzz.mjs [ops] [seed]` | Thousands of random editor operations, checking document invariants |
| `fuzz-ui.mjs` / `fuzz-play.mjs` | Random real clicks across the UI, and random slideshow key presses mid-transition |
| `e2e.mjs`, `qa.mjs`, `groups.mjs`, `reorder.mjs`, `media.mjs`, `offline.mjs`, `showcase.mjs` | Scripted user flows with screenshots |
