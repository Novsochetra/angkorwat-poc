# Angkor Heritage — notes for Claude

- Checks: `npm run typecheck`, `npm run build`, `npm run playtest` (headless play test),
  `npm run perf` (the world map's frame cost per view and graphics level, on the
  GPU: `scripts/perf.mjs`; `only=`, `levels=low,medium,phone`, `ablate=<part>`, `out=`).
- `npm run mergecheck` checks the land's joined faces against its blocks (made-up blocks and the
  whole low-build land: `scripts/merge-check.mjs`).
- `npm run movecheck` plays fence joining and move mode in a headless browser on the CPU (≈ 10 min;
  `scripts/movecheck.mjs`, its pictures in `screenshots/`).
- `npm run shots -- name="@game.html?shot=1&…"` renders a page headlessly into
  `screenshots/<name>.png`; view the PNG to check visual changes.
- `npm run video` records the 15 s promo of the world map (`scripts/promo-cut.mjs`:
  its shots, cameras, title, sound) into `screenshots/promo.mp4`, on the GPU,
  frame by frame (`__videoFrame`, `video=1`). `npm run video -- preview` makes
  3 stills a shot; `only=<shot>,…` redoes those shots. Promo words say the
  game is playable now (never "coming soon").
- The village-life promo (90 s, what came from 7 October 2026: his house, the garden,
  the shoulder pole, building, cattle, his bicycle, offering fruit, the bodhi, his kite):
  `VIDEO_CUT=scripts/promo-village-cut.mjs npm run video -- jobs=2` →
  `screenshots/promo-village.mp4`. Its shots play the explorer with real keys
  (`input`), page code a frame (`each`: a garden time-lapse) and `speed`
  (a time-lapse); captions, per-shot transitions; its sound is a score
  (`src/map/video/score.ts`: roneat, khloy, chhing, skor) over the sounds each
  shot's map made, noted while drawn and played back offline
  (`src/map/video/soundtrack.ts`). With no GPU (a cloud machine) it draws on the
  CPU (SwiftShader): ≈ 11 s a frame close up, 25 s over the whole map; look first
  with `VIDEO_SCALE=0.5 VIDEO_GRAPHICS=low … -- preview`.
- `npm run wallpaper` draws the saved views and flights of the free camera
  (dev server only: see "Free camera and wallpapers" below) into `wallpapers/out/`.
- Scale: 1 unit = 1 m; shared sizes live in `src/world/scale.ts`.
- Reviewing a tracker ticket (project AWP): follow `REVIEW.md` (the checks, shots and
  what to write; its Lessons list grows with each ticket sent back).
- Talk docs (plans and idea lists we agree on) go in `docs/discussion/`, never
  beside the code or the build guides: `docs/discussion/README.md` lists them.

## World kit (component plan sections 18–20)

Voxel assets for the temple environment: one module per numbered component of
the reference sheets in `assets/angkor detail/`. The guide is `docs/world-kit.md`,
and the asset brief (conventions, API, real-world sizes) is `docs/kit-work/BRIEF.md`.

- Assets: `src/kit/assets/<section>/<slug>.ts`, default export
  `defineKitAsset({…})`. Files starting with `_` are helpers. Shared builders
  live in `src/kit/lib/`. Dioramas are in `src/kit/scenes/<slug>.ts`.
- Look at an asset beside its sheet crop with
  `npm run shots -- a="@studio.html?asset=18.1/large-tree&shot=1"`, and a whole
  section with `@studio.html?section=20&shot=1&refs=1` (add `&examples=1` for its
  scenes). Walk it at true scale with `game.html?level=kit`.
- Colours: sample the sheet (`python3 docs/kit-work/measure.py`) and wrap the
  colour in `fromSheet()`. Sizes are real-world; record the sheet's estimate in
  the asset's `size` field. Refresh the docs table with
  `node scripts/kit-sizes.mjs --write`.
- Checks: `npm run kitcheck` builds every variant and reports errors, block
  budgets and build times.
- Studio bug reports (**B**) name the asset line that made each block, the same
  way world blocks name their `WorldBuilder` caller.
- The block look panel (**K**, `src/voxel/LookPanel.ts`) tweaks block families
  live. A pasted "Block look changes" snippet lists new values per family:
  write them into `VOXEL_MATERIALS` in `src/voxel/materials.ts`. A "Lights"
  snippet names lights by their `name` (set in `src/game/main.ts` and
  `src/studio/Stage.ts`).

## Bug reports in `feedback/`

The user reports bugs and ideas from inside the game or viewer (**B** / 🐞 button).
Each report is a folder `feedback/<date>-<slug>/` with `report.md` and
`screenshot.jpg`. One inbox: a world map report (index.html) is also a ticket in
the tracker's AWP project, its key in the folder's `ticket.json`
(`src/feedback/tracker.ts`; `TRACKER_TOKEN` in `.env`; the dev server's terminal
says the key, or why no ticket was made). When asked to "check the feedback", or
when a report is pasted into the chat:

1. Read `report.md` and view `screenshot.jpg`; numbered pins mark the picks.
   Notes can be in any language.
2. Each pick lists the **Code** that created it, innermost call first. For world
   blocks that is `WorldBuilder.block` → the line that called it (e.g.
   `gateHall` in `AngkorScaleWorld.ts`). The report also lists the **Collider**
   boxes at the point and who added them. Start there. Explorer picks give the
   slot, joint and block position in body units (part space). A **box** / **loop**
   pick covers every block seen inside it, grouped by the code that made them,
   the group filling most of the area first.
3. Reproduce with the report's headless command
   (`npm run shots -- repro="@game.html?shot=1&at=…&cam=…"`), fix, and re-run it
   to compare. Then run the checks.
4. Delete the report's folder in the commit that fixes it, and name the report
   and its ticket (`ticket.json`, e.g. "(AWP-31)") in the commit message.

## World map screen (`index.html`)

The entry page: `/` opens it (the real-scale test level is `game.html`, not
linked from the map while `SCENES_OPEN` in `src/map/layout.ts` is off: every
place is "coming soon", no "Begin expedition", no "E  Enter …").

The expedition picker: a voxel diorama of the Angkor highlands (Angkor Wat,
Bayon, Preah Khan, Ta Prohm, Phnom Kulen, River Gate) with pin cards, sound
and day/night. Code in `src/map/`; the guide for its parts (API, budgets,
checks, which file does what) is `docs/map-work/BRIEF.md`. Target look:
`assets/world-map-selection-screen/` and `assets/2B06F1FD-531A-4ED7-9C2E-7044E141F122.PNG`.

- Search and share: the words are in `index.html`'s head; the address
  (`SITE_URL` in `.env`), share picture, JSON-LD, `robots.txt` and
  `sitemap.xml` come from `src/seo/vitePlugin.ts`. The share picture
  `public/og-night.jpg` is the map at night with its pin cards: a JPEG,
  1200×630, under 600 KB (WhatsApp shows no bigger picture), with no dev
  buttons. A new night shot without the cards: `SHOT_W=1200 SHOT_H=630 SHOT_OUT=public npm run shots -- og-night="@index.html?shot=1&night=1&ui=0&graphics=high"`,
  then `sips -s format jpeg -s formatOptions 82 public/og-night.png --out public/og-night.jpg`
  and delete the PNG. The tab icon `public/favicon.svg` is the loading screen's temple.
  The map's bug report (B) and block look panel (K) are on the dev server
  only: a build shows neither.
- The corner (top right) has three buttons: the coffee, the heart, the gear.
  The coffee asks "Support the game" (`ui/_support.ts`, `uistate=support`):
  its gold "Buy me a coffee" opens `SUPPORT_URL` (`src/map/ui/credits.ts`)
  in a new tab; the same button tops the About page. Credits: the heart
  opens the settings panel on its About tab; the names are `credits.ts`
  (`uistate=credits` in shots). Supporters give to the platform, not to one
  game: the About page shows **the arcade's list** (`fighting-games`'
  `api/supporters`, the one Steel & Dust reads; names are typed on
  khmerarcade.games/supporters, none are kept here), by tier, amounts never
  shown. The arcade's API refuses another site's page, so the build copies
  the list into `supporters.json` (`src/supporters/vitePlugin.ts`; live on
  the dev server) and the page reads that when the settings first open
  (`src/supporters/list.ts`, `ui/supporters.ts`): a new supporter shows after
  the next build (`VITE_SUPPORTERS_URL` reads an address live first). Shots
  read nothing: `supporters=demo|0|live`. Cards that ask ("Back to the map?", the
  coffee) are `ui/ask.ts`, their look `.mu-ask` in `ui/map.css`.
- Settings panel (the gear): five tabs, one page each, so it is only as tall
  as the page you are on and the map stays in view. **General** (language,
  time of day, weather, moon), **Sound**, **Graphics** (graphics level, resolution,
  fog: one slider, its thickness, battery saver, 120 frames a second (a computer only, not shown on a phone:
  graphics.ts `setFastFrames`, `fps120=1`; the watches that lower the level judge frames against a 60th all the
  same, `frameCap.judge`), Short view: on the ground while
  roaming the haze closes in and nothing past ≈ 260 m (200 m on a phone) is drawn, the still shadows only round him, `src/map/shortView.ts`,
  `shortview=1` in shots; Auto turns it on once for a phone that cannot keep 30 on low),
  **Play** (mini-map, key help, easy flying, reduce
  motion), **About** (support the game, our story, the credits). The bar is
  `ui/_tabs.ts` (a `tablist`: ← → Home End, one gold thumb that slides); the
  pages are `#mu-set-page-<id>` in `ui.ts` (`TABS`), and the body's height
  follows the page (`--mu-page-h`, eased in `map.css`). The gear opens the tab
  last used, the heart opens About. A choice with an automatic mode has it as
  a chip by its heading (`.mu-auto`: time's Cycle, weather's By season, Auto
  for graphics and resolution), the fixed choices under it. A new
  setting goes on the page it belongs to (markup in `ui.ts`, words in
  `lang.ts`). Shots: `uistate=settings,tab:<id>` (`general`, `sound`,
  `graphics`, `play`, `about`); `scroll:<group>` shows that group's tab;
  `fog:<0‥150>` puts the fog slider there (the map's own fog: `fogamount=0‥1.5`).
- The page never zooms, only the game's camera does (a pinch on the canvas):
  iOS Safari ignores `user-scalable=no`, so map.css gives every element
  `touch-action: pan-x pan-y` (a pinch on an overlay zoomed the page and the
  phone's tab reloaded). No scroll container sets its own `auto` or `manipulation`.
- Where things are (places, mesas, rivers, roads, cameras): `src/map/layout.ts`.
- Words: Khmer first, English on the language choice at the top of the
  settings (the story has its own ខ្មែរ / EN). The word list is
  `src/map/ui/lang.ts`; place texts are in `layout.ts` (`km`). Add `lang=en`
  to a shot for English.
- **Khmer, not Thai**: everything must read Khmer (the player checks). Stupas are
  Khmer chetdei (a stepped square base and an Angkor lotus-bud tower, or four Bayon
  faces: `sacred/stupa.ts` `form: 'tower'|'faces'`), never a round bell with a ring
  spire; Buddhas have a lotus-bud ushnisha, never a flame; naga are cobras with a
  smooth fan hood; the flag of Cambodia has three towers (five is the 1979–89
  flag); spirit houses are tiny Angkor towers; houses have no Thai gable horns;
  apsara wear the three-spiked mokot; signs in Khmer script (Koulen pixels).
- Esc while roaming asks first ("ត្រឡប់ទៅផែនទីវិញ?": `roam/_leave.ts`; Enter
  leaves, Esc again stays; `leave=1` in shots). The walker's walk-map rules
  (stairs, thin walls, no perching on sills) are in BRIEF.md "Roaming";
  `thinwalk=0` / `perch=0` turn the newer rules off to compare.
- Look at it: `npm run shots -- m="@index.html?shot=1"` (1672×941 with
  `SHOT_W=1672 SHOT_H=941`); add `night=1`, `focus=<place>`, `ui=0`,
  `parts=terrain,water` (only those parts), `uistate=hover:<place>`,
  `loading=0‥1` (hold the loading screen there: Angkor Wat `ui/_loadTemple.ts`,
  the explorer below the bar `ui/_loadHero.ts`; nothing is built; at 1 its
  gold button shows).
- Built, the loading screen stays until its button ("ចាប់ផ្ដើម" / "Start",
  `loadGo` in `lang.ts`) is pressed: that click turns the sound on (browsers
  play none before a click), then the story (first visit) or the map shows
  (`mapReady` / `enter` in `src/map/main.ts`).
- The frame rate panel (`src/map/ui/fpsPanel.ts`), shown by default to every player (Settings › Graphics ›
  "Show the frame rate" hides it; `stats=0|1` in the URL; never in a shot, the free camera or the story): frames a
  second, frame time and the worst, a graph, the page's JS time a frame, the loop's pace, level and size, draws and
  triangles, memory (the game's own share: the JS heap, what the GPU keeps, estimated every 10 s by `gpuMemory`,
  and the made sound buffers; the tab's whole number is more and a page cannot read it), the sound's rate; a drag
  moves it (kept), a tap folds it.
- The freeze catcher (`?hitch=1`, any page, the live site too; `hitch=<ms>` the limit, 150): a frame gap over the
  limit is reported with the slow frame's sections (each part's update, net, interface, sound, the draw), the rest as
  "outside" (browser, GC, GPU), new shader programs and what happened just before (voice, sound state, late parts,
  resolution or level, players coming): a box on the left, `[hitch]` in the console, `window.__hitches`
  (`src/map/hitch.ts`). Its "▶ GPU test" hides each part in turn on the device (a phone's frame waits on its GPU),
  then the sky's lights and shadows and the three costliest parts piece by piece, and lists what each saves a frame
  (`window.__gpuTest`). From it (an iPhone 14 Pro, December 2026: sun shadows and trees the costliest) a phone reads
  the sun's shadow once a pixel (`sky/phoneShadows.ts`, `shadowtaps=1|5`) and its leaves stand still (`veg/sway.ts`
  `SW_STILL`, `sway=0|1`). The shading pass (BRIEF.md "The shading pass", each a Dev panel row and an address value;
  on a phone by default, a computer keeps today's shaders): the haze skips what reads as nothing (`sky/haze.ts`,
  `hazelean=0|1`), plain boxes wear a lean program (`materials.ts` `voxelPlainMaterial`, `VOX_PLAIN`; graphics.ts
  `wearPlain`, `plainvox=0|1`), the voxel programs work out the sun's shadow point per pixel (`sky/shadowView.ts`,
  `shadowview=0|1`; the haze's point per pixel, `fogview=1`, is off everywhere: it cost with the shadow's), a phone on
  low has 2 point lamp slots and the spot (`sky/lampSlots.ts`, `lampslots=`) and a 1024² shadow map
  (`shadowmap=<px>`); every device's shadow maps hold only depth (graphics.ts `leanShadowMaps`, `shadowdepth=0|1`).
  What is drawn (December 2026, each a live Dev switch and `<name>=0` in the address; BRIEF.md "Small far things"):
  the overview's view camera draws copies holding only the blocks its frustum can see as the camera sways
  (`src/map/overviewSeen.ts`, `ovseen=0|hidden`; shadows, maps and picks keep the whole meshes); a voxel mesh is
  also tested on the box round its blocks (`shortView.ts` `BOX_CUT`, `boxcut`); people's things and animals under
  1.5 px or out of view are not drawn (`thingscull`, `animalpx`), the glider ramps spot by spot (`rampcull`), the
  jungle sites' built blocks leave the overview at rest (`canopyhide`); the floating village's still blocks are
  24 pieces, each culled on its box (`village/index.ts` `stillInPieces`, `villagepieces=0`). On the low build the
  land's grass and rock blocks draw as joined faces, a quad over many blocks with each block's colour and speckle
  worked out per pixel (`voxel/mergedFaces.ts`, `terrain/merged.ts`, materials.ts `VOX_MERGED`; while the shadows
  are still: low, medium), their blocks out of the picture but casting, walking, picked (`landmerge=0`).
- The Dev panel on the live site (`?dev=1` once: kept in this browser, localStorage `angkor-dev`; `?dev=0` off;
  `src/map/devFlag.ts`, `src/map/devPanel.ts`, loaded only when on): a "DEV" button on the left opens it. Now: each
  map part shown or hidden, "Only land + water", the sun's shadows, the freeze box. After a reload (kept): shadow
  reads a pixel, the leaves' sway, the freeze catcher, and the rows other modules add (`devChoice`: the shading
  pass's) (`devPick(name)`: the address first, then the panel's choice).
  Dev on also turns the freeze catcher on.
- The console line `[map] built in …` lists build times and blocks per part,
  and names any part that failed (the rest of the map still loads);
  `[map] shaders compiled in N ms` follows. `window.__frame` is the live
  frame. Parts spread over the map cull per place (`src/map/cull.ts`).
- Roaming (Jump in: pick parachute or hang glider, then walk, boat, hang
  glider from cliff-top ramps; Q / R or a drag orbits the camera, [ / ] tilt it up / down):
  `src/map/roam/`. Easy flying (glider and balloon hold their height, S climbs,
  W dives) is a setting (`roam/prefs.ts`); the Cambodian flag helper is `roam/_flag.ts`.
  A hot air balloon lies deflated on its field below Angkor Wat
  (`roam/balloon.ts`: E rides it, the fan fills it, then the burner stands
  it up; with easy flying it flies like the glider: cruises forward, A / D
  turn, S / Space climb (the burner), W descends (the vent), Shift fast,
  hands-off it holds its height; easy flying off: the real balloon, burner,
  vent and wind; E lands and steps out; `balloon=parked|inflate:<s>|up` in shots).
  Check it with `roam=leap|glide|walk|boat|hang|balloon&at=x,z&yaw=<deg>&sim=w:2,wr:3`
  (scripted keys run before the shot) and `rcam=yaw,pitch,dist`.
  On foot he has tools (1–5: lantern, torch, flashlight, camera, selfie with
  a selfie stick (T); `tool=`, `stick=` in shots; camera and selfie also in
  the boat and on the glider), emotes and photos (`roam/tools.ts`, `roam/photo.ts`),
  the Explorer menu (I, or the face button on the tool bar: tabs Moves, Look,
  Bag, Me for a mouse or a finger; `roam/_explorerMenu.ts`, `menu=1&menutab=<tab>`
  in shots, `touch=1` for the touch layout),
  sits (J) or lies down (L) to watch the sky (`roam/_rest.ts`, poses in
  `src/character/rest.ts`: he puts his pack down beside him; the camera comes
  down low and looks up; lying still 12 s he falls asleep, eyes closed and
  a "Z z z"; J / L again, the stick or Space gets him up; `act=sit|lie|sleep`
  in shots, viewer `anim=sit|lie|sleep`),
  kneels to pray at a shrine with E ("E  Pray" in front of one; a golden
  lotus glows on the floor where he kneels, `roam/_prayMark.ts`; he walks
  onto it, turns and kneels: `roam/_pray.ts`, spots in `roam/_worship.ts`;
  `act=pray`, `kneelat=x,z,fx,fz` in shots),
  and a mini-map (`src/map/ui/minimap.ts`, M for the big map, N the nearest
  glider ramp; the Mini-map setting: show, only its "Map" button, or hide,
  `minimap=show|button|hide` in shots). The key help bottom left has a
  setting too (Key help; `keyhelp=0` in shots; ? still lists every key).
- Sound: a Sound on switch and one volume per bus in the settings (`VOLUME_KEYS` in `src/map/types.ts`);
  the graph plays on the browser's audio thread at 32 kHz, 24 kHz on a phone, Low or the Battery saver
  (`audio.ts` `contextRate`, `soundrate=<Hz>` holds one: the audio thread's work follows the rate), and its
  buffers (noise, insects, the reverb, voices, New Year's shouts) are made on a worker (`audio/synth.worker.ts`,
  `audio/offThread.ts`; idle slices on the page without one; `audio.debug().offThread`);
  footsteps are the recordings in `assets/sound/` (`src/map/audio/footsteps.ts`), and so is
  the monks' chanting (សូត្រមន្ត: dawn, blessing, dak bat, Visak, Pchum Ben), two
  recordings from Cambodia, close by and far off (`src/map/audio/chants.ts`; synthesized
  while they load).
  Back on the page, a phone may hold the sound until a tap: a card in the
  middle asks for it (`onHeld` in `audio/audio.ts`; `uistate=held` in shots).
- Game pads (a PS5 DualSense, Xbox, most others) play the whole map:
  `src/map/pad/` (the core `pad.ts`, the button pictures `glyphs.ts`, focus
  moving `nav.ts`); the guide is BRIEF.md "Game pads". A menu that opens
  takes the pad with `pad.openLayer`; a key shown as `<kbd data-pad="west">E</kbd>`
  shows the pad's button while the pad is in use. `pad=ps|xbox` in a shot
  draws the pad's buttons; `npm run padtest` plays it with a fake DualSense.
- Graphics is a setting (auto, low, medium, high, max: what each draws is in
  `src/map/graphics.ts`; it changes live); add `graphics=<level>` to a shot
  (auto is medium in shots), `phone=1` to act as a phone (auto starts on
  low; 60 frames a second while the phone keeps up; when not, first 60 at
  0.8 of its resolution, then an even 30, each tried back later: graphics.ts
  `PhoneFrameRate`, `phonelean=<0.5‥0.95>|0`; the Battery saver
  holds 30; `fps=30|60` holds one in a check).
- Weather is a setting too (by season — dry December–April —, clear, rainy,
  stormy, and snow: a dream, only when picked; flakes and the white cover in
  `src/map/sky/snow.ts`, snowmen in both villages): the schedule is
  `src/map/sky/weather.ts`. Shots are calm; add
  `weather=season|rainy|stormy|snowy&t=<s>` (with `season=`) for a schedule, or
  `weather=rain|storm|rainbow|snow` to hold one (`snowtop=0`, `snowmen=0`).
- The moon's path is a setting too (General → Moon, under the weather):
  low over the northern hills (the default, the concept art's: hills can
  hide it) or high, across the sky (up in the east as night falls, high over
  the south at midnight, down in the west; its light comes from where it is,
  so no hill hides it for long). Paths and key light: `src/map/sky/palette.ts` `moonPath`;
  `moonpath=high|low` in shots, `uistate=settings,scroll:moon`.
- Animals: land (`src/map/fauna/land.ts`) and water / air
  (`src/map/fauna/waterAir.ts`, lake and paddy birds `_waterLake.ts`); their
  calls go through `MapFrame.calls` to `src/map/audio/animals.ts`. In rain
  birds stay perched and people open umbrellas and hurry (`src/map/events.ts`).
- Rice paddies by the great lake and by the sugar-palm village follow the year
  (`season=0‥1`, also their colour on the mini-map): the stages are in
  `src/map/paddies/stages.ts`, the part in `src/map/paddies.ts`; the rice is
  clumps of thin blades near, fans farther (`paddies/rice.ts`, two draws).
- Palms: real sugar palms (thnot) and coconut palms from one module,
  `src/map/veg/palms.ts` (`palms=near|far`, `palmstats`).
- Leaves, fruit and vines of any plant: the plant kit `src/map/veg/plantKit.ts`
  (leaf, teardrop, round, long, vine; never flat square leaves or box fruit;
  API and blocks in BRIEF.md "The plant kit"; `plantkit=lineup` shows them all).
  Banana plants: one, `src/map/veg/banana.ts` `bananaPlant` (the home garden's
  model, garden/models/banana.ts), in every hamlet, village and camp; papayas
  `veg/papaya.ts`; both cheaper on low (`veg/detail.ts`), never the garden's.
- The jungle: trails to 13 hidden sites (`JUNGLE_SITES` in `layout.ts`):
  ruins and shrines (`src/map/jungle/ruins.ts`), the monk's hut,
  woodcutters, swing, bridges, pool (`jungle/camps.ts`), undergrowth
  (`veg/undergrowth.ts`) and jungle animals (`fauna/jungle.ts`,
  `fauna=jungle` lines them up).
- The bamboo forest (ព្រៃឫស្សី) west of the Kulen foot trail, its trail and
  the woodcutter's rack: `veg/bambooForest.ts` (where: `veg/bambooForestPlan.ts`),
  drawn by the vegetation part, its clumps cut as the jungle's (gathering source
  `bambooForest`); `bambooforest=0` in shots.
- Festivals (`src/map/festival/`, when `festival/_schedule.ts` says, or
  `fest=water|newyear|pchumben|visak`): the Water Festival with Khmer ngo racing
  boats (never dragon boats), Khmer New Year, and Pchum Ben and Visak Bochea at the
  village pagoda. A shot with none of `fest=`, `season=`, `day=` shows no festival.
- New Year's Eve online, phase 1 (AWP-35, the plan `docs/discussion/new-year-online.md`;
  the guide BRIEF.md "New Year's Eve"): the festival square at Phnom Kulen's foot
  (`src/map/nye/`, part `nye`: floor, lotus ring, Bayon-face gate, lantern walk, the seven stalls, seats and
  fire bowls `_sq*.ts`; the stage, naga and the Khmer countdown board `stage.ts`, `_st*.ts`, `board.ts`; its look
  after the owner's reference `assets/new-year-online/square-wow-reference.jpg`, BRIEF.md "The square's look": the
  light lying on it `_sqLight*.ts` (its pools also light the people, `people/_groundLight.ts`), its life (fireflies,
  embers, petals, butterflies, dragonflies, moths, bats, swaying strings) `_sqLife*.ts`, gardens, paths and the
  stream's footbridge `_sqPath*.ts`, `_sqRiver.ts`),
  its people (`people/_sceneNye.ts`), the fireworks (part `fireworks`, built only when the
  show is near: the script `nye/show.ts`, `fireworks.ts`, `_fw*.ts`; a second show over the great lake for the
  lake stage's crowd, same clock and acts, `Rocket.site`, fired from barges `LAKE_BARGES`), the night-time hold
  22:30‥00:45 (main.ts `nightHeld`), the overlay, toasts and calendar entry (`nye/overlay.ts`,
  `nye/event.ts`), the sound (`audio/fireworks.ts`, its own Fireworks volume; the launch thump, whistles, booms and
  crackles are recordings picked by the owner, `assets/sound/fireworks/`, cut into `assets/sound/fireworks-kit.mp3` by
  `node scripts/fireworks-kit.mjs`, the sizzles and the crowd synthesized). **Only
  `nye/clock.ts` knows the date** (1 Jan 2027 00:00 ICT); where things stand is `nye/plan.ts`.
  **Hidden until launch**: `NYE_PUBLIC` in clock.ts is false, so the whole event shows only when the address asks
  (`nye=1` the real date, `nye=+2m`, `countdown=`, `fireworks=`, or a test link's `event=<code>`); flip it to open it to all.
  Shots: `nye=+2m` (midnight 2 min after opening; `-30s`, an ISO time; `nye=1` the real date; `nye=0` no event),
  `countdown=<s>` (s before midnight), `fireworks=<s>` (s into the show),
  `nyeboard=days|hms|last10|midnight|after`, `boardplayers=<n>`, `boardtest=1`,
  `nyetoast=night|over`; the crowd's view `cam=384,11,-248,410,40,-335,55`.
  A second stage by the great lake, north of the floating village (the owner, November 2026): a floating stage with
  its own board, the shore terrace and ghat, lotus candles and boats (`nye/lake.ts`, `_lk*.ts`; spots `LAKE_*` in
  `plan.ts`), its people (`people/_sceneNyeLake.ts`) and its own show over the water in step with Kulen's (`show.ts`
  `site`); the terrace's view `cam=-352,10.5,-54,-372,13,-25,55`.
  The craft pass (21 November 2026; the target `assets/new-year-online/lake-reference.png`, the fixed views and
  everything it added in BRIEF.md "The craft pass"): bulbs kept small (`_sqGlow.ts` `clampBulbs`), the board as the
  owner's sheet (`board.ts`), live flames (`festival/_kit.ts` `ANIM.flame`, `_sqKit.ts` `kitFire`), lantern pillars; the
  lake's round plaza (`nye/_lkPlaza*.ts`: mandala, ring wall with fire pillars, Bayon gate and naga avenue, salas, stalls
  `nye-lake-*`, lily pond; layout plan.ts `LAKE_SHORE` … `lakePlazaAt`), the stage a three-tower prasat, the night's
  lantern flotilla (`_lkBoats.ts`), reflections and the deep-blue lake (`_lkReflect.ts`), the mist darker on the night
  (atmosphere.ts `NYE_MIST`); the fireworks filling the sky (`fwstats=1`); the crowds' life `people/_nyeGroups.ts`
  (groups, roam vong `POSE.vong`, runners, the countdown's gathering, hugs) and `nye/_life.ts` (piece `life`: fireflies,
  petals, motes, sparks). `SHOT_GPU=1 npm run shots -- …` draws a shot on the GPU in ≈ 10 s.
  While the show plays, on foot anywhere: E "Watch the fireworks" (`roam/_nyeWatch.ts`: he faces the show, the
  camera low behind him looking up at it; a drag looks round, E or a move key lets go; `nyewatch=1` in shots).
  Live: `node scripts/nye-live.mjs` plays the night in real time (frames and a WAV of the page's sound in
  `screenshots/nye-live/`); `node scripts/nye-sound.mjs` renders the fireworks' sound offline from the square
  (`screenshots/nye-sound/midnight.wav`, `finale.wav`); `npm run perf -- only=nye,nyecrowd,nyeover`.
- New Year's Eve online, phase 2 (live player rooms, AWP-35; the plan's "Phase 2", "Names", "Safety", "Testing"):
  the messages and limits shared by the game and the server `src/net/protocol.ts` (version 2: compact `pp` peers,
  the nearest 15 at 5 Hz, the rest of the 50 at ≈ 1.7 Hz); the game's connection `src/net/client.ts` `NET` (the
  server's clock into nye/clock.ts, the test room's midnight every quarter hour `setTestMidnight`, others eased by
  `net/_peers.ts`, blocks `net/_blocked.ts`; the server from `VITE_NYE_SERVER` or `?nyeserver=ws://…`); names checked
  on both sides `src/net/names.ts` (`node scripts/names-check.mjs`); the join card, code box, setting and the players
  near you with Mute / Block / Report `ui/_join.ts`, `ui/_joinPlayers.ts`, `roam/_nyePlayers.ts` (shots: `nyejoin=card|
  connecting|online|retrying|offline|refused:<why>|code|list|player`, `nyename=`, `nyecode=`, `nyepeers=<n>`,
  `nyeask=block|report`, `nyetest=1`); other players drawn `people/_scenePlayers.ts` (`ghosts=<n>&ghostsat=square|lake|
  map|lineup`, no server). The server `server/` (its own package.json, `ws`; `npm run server`, `npm run server:test`,
  deploy notes and Railway config in `server/README.md`, `server/railway.json`; `EVENT_CODE` the test room's and `ROOM_CODE` the event room's (e.g. NYE2027), only on the server; the join card asks a name, then the room code under it, filled from the link `?event=`; the corner's people button opens it, its number the players online; in a room it has Leave and the players list: Mute hides a player's name tag and emotes, Block, Report; the gold button under the mini-map and the party row are not shown for now; the room's voice: the mic button bottom right while online, a LiveKit ticket from the live server (`ClientVoice` / `ServerVoice`, `LIVEKIT_*` on the service, identity the sid, a room per crowd), each player hears the nearest 12 within 100 m by distance, Mute silences: `ui/_joinVoice.ts`); their name tags are a layer of their own over the map
  (`people/_playersNames.ts`), so the camera's viewfinder and the selfie phone keep them, and a photo has them
  painted in (`src/map/photoLayers.ts`);
  `npm run nyetest` (two pages see each other and agree on the time), `npm run nyeload -- bots=300` (robot players);
  perf views `nyeplayers`, `nyeplayersview`.
- Parties and party voice (AWP-35 Phase 3, the plan `docs/discussion/new-year-voice.md`):
  `src/map/party/` (the live service `api.ts`, the arcade repo's `apps/live` on Railway; the card
  `panel.ts`; the mic switch `mic.ts`, the one voice control: a tap or Left Alt / Option joins voice and turns the mic on or off; LiveKit
  `voice.ts`, loaded only when voice turns on). One system with Phase 2 (`party/link.ts`): the arcade
  party is THE party: its code goes to the live server (`NET.setParty`: in the hello and as `ClientParty.code`;
  the server takes any code of `PARTY_LETTERS`, groups its players in one crowd, even a full one, and marks
  them `party`); 5 times a second each friend (voice identity = arcade player id) is found among the map's
  party-marked players by name (`matchFriends`; one left on each side paired; NET never shows device ids)
  and heard by distance (`voiceFade`: full to 20 m, silent from 100 m; `voicenear=`, `voicefar=` in the
  address), anyone not found at full volume; a friend talking gets the speaking mark (sound bars over the
  name tag, the gold diamond bobbing: `partyLink.talking`, `people/_scenePlayers.ts`). The party list: Mute,
  Block (for good on this device, `party/_blocked.ts` `angkor-party-blocked`; `NET.block` when found on the
  map), Report (`NET.report` when found, else the card says it couldn't be sent), the maker's Remove; the
  friend's distance. (Not offered for now, November 2026: the corner's people button opens the join card instead; the code stays.) The corner's party button showed while the New Year event is on offer (the join card's
  conditions: a server set, the square shown) and behind the test switches (`party/gate.ts`: `party=1`,
  `event=`, a party kept); the join card links to it ("Play with friends: a party", gate.ts `openParty`).
  A pad: the card is a pad layer (□ the mic), the DualSense touchpad is the mic in a party. Shots:
  `partydemo=start|in|voice|talk` (made-up friends, no server; with `ghosts=` they are found among the
  ghosts: `partydemo=talk&ghosts=6&ghostsat=square&roam=walk&at=384,-252&cam=387,12.5,-254,393,9,-271,55`
  shows the speaking mark), `partyask=block|report`. `VITE_LIVE_URL` points at another live service.
- The album (V) also holds the nature book and the temple passport
  (`roam/_book*.ts`; `album=book|passport`, `book=all`, `stamps=all`);
  hidden gold figures are in `src/map/treasure/` (their list of clues: a tap on the gold
  counter or the explorer menu; "Show on map" puts a search circle on both maps;
  `goldlist=1`, `goldtrack=<id>` in shots).
- The floating village on the great lake (stilt houses, floating houses, the
  jetty, the pagoda): `src/map/village/`; where everything stands (and
  `VILLAGE_SPOTS` for people and festivals) is `src/map/village/_spots.ts`.
- Sacred things (Buddhas, stupas, offerings, the pagoda's gables) are
  sculpted smooth meshes, not blocks: `src/map/sacred/` (distance shapes
  `sdf.ts` → mesh `sculpt.ts`; Buddhas `buddha.ts` from `_buddhaHead/Body/Throne.ts`,
  sculpted in a worker; gold, stone and cloth `finish.ts`; Khmer ornament
  painted on canvas `kbach.ts`). Look at one alone:
  `npm run shots -- b="@sacred.html?piece=buddha-pagoda"` (names in `*.pieces.ts`).
  Worship spots are `roam/_worship.ts`; kneeling brings the camera down
  behind him (`roam/_pray.ts`). Walk shots need `foreground` in `parts=`,
  and `at=x,y,z` indoors (two values stand him on the roof).
- People (`src/map/people/`): monks, a tour group, fishermen, an ox cart,
  kites (children, and families flying khleng ek that hum over the east
  fields: `_sceneKites.ts`, `_kite.ts`; `people=kites&season=0.9`), farmers by
  the season, village life, apsara dancers at night, and the new places'
  people (below); `people=lineup|0|<scene>,…`, `fish=`, `cart=` in shots. Hats are
  the Khmer palm-leaf hat or a krama (never a conical hat). One crowd for all,
  posed by a bone pass once a frame (`_personModel.ts`; `pbones=0` the old way).
- The map is x −600‥760, z −800‥120 (`MAP_BOUNDS`); the roaming area is two boxes
  (`terrain/views.ts` `inRoam`). The Kulen stream falls in three falls into a
  pool by the picnic place.
- New places (`src/map/hamlet/`, one piece each, spots in `layout.ts`): the
  sugar-palm village on the east (`_ev*`), its morning market (`_mk*`), the palm
  sugar family's yard with the tapper on his bamboo ladder (`_ps*`, `tap=<s>`),
  the Kulen falls picnic place (`_kn*`), the hamlet behind Angkor Wat with its
  market (`_bh*`), and the floating village's heart and Tonle Sap market
  (`village/_fv*`). The reclining Buddha on Kulen is `landmarks/_kulenBuddha.ts`
  (`sacred.html?piece=buddha-reclining`). Their people are `people/_scene*.ts`.
- F greets: a sampeah (to a monk or an elder, palms to the face), or a wave to
  visitors and children; people who see him greet back, monks nod
  (`roam/_greet.ts`, `people/_greetBack.ts`; `act=greet`, `sim=f:0.1,_:1`).
- F in a calm boat fishes (`roam/_fishing.ts`; five Khmer fish fill book pages;
  `fishing=wait|bite|catch:<kind>` in shots).
- Buying: E at a stall opens the buy menu (riel; a purse topped up each dawn):
  shops register in `src/map/shop.ts`; the flow is `roam/_shop*.ts`, the seller
  hands it over (`people/_saleBack.ts`), he eats or drinks it
  (`src/character/meals.ts`, key 6 for what he keeps). Shots: `shop=<id>`,
  `shopbuy=<item>`, `bought=<item>`, `kept=<items>`, `purse=<riel>`,
  `act=eat|bite|drink&food=<kind>`.
- The player's blocks (what he builds with, apart from the baked world): the part
  `blocks`, `src/map/blocks/` (the store `store.ts` `BLOCKS`: 0.5 m cells, 16 m
  chunks on the walk map's grid, change events, `forEach` / `rawOf` for saving;
  materials and shapes `kinds.ts`; a mesh per chunk and family drawing only what
  can be seen, `view.ts`; saved as a run-length list in progress.ts `blocks.plot`,
  `save.ts`; solid in the walk map, a chunk built again where they change: a slab is a
  stair's rise, a full block a wall to his feet, `walk.ts`); BRIEF.md "The player's
  blocks". Shots: `pblocks=demo|full|walk` (`walk`: the walk map's test course).
  Shapes cube, slab, stair, slabTop and corner stairs (`kinds.ts`, turned by `turn`); a
  stepped roof made smooth with one call, `roof.ts` `smoothRoof` (AWP-24; `pblocks=gable`,
  `gable-stepped`, `hip`, `hip-stepped`, `fullmix`).

## Things to do while roaming (add-ons)

The ideas picked from `docs/discussion/ideas.md` (October 2026) are roaming add-ons: the
contract is `src/map/roam/_addons.ts`, one loader line each in
`roam/_addonList.ts` (chunks of their own, downloaded while the map builds;
roaming waits for them, so their shaders compile before Start; nothing else may
import an add-on's module). The
guide, with every add-on's keys and URL values for shots, is
`docs/map-work/addons.md`: read its section before changing one.

- Shared with them: saved progress `src/map/progress.ts` (`angkor-map-progress-v1`;
  shots and `progress=0` save nothing), riel (`purse.earn` / `pay`), the map's
  time `src/map/time.ts` (`TIME.skipTo`: "Wait for it", sleeping), the calendar
  of events `src/map/calendar.ts` (whatever happens at a time registers there
  with the rule it plays by), their sounds `audio/addonSfx.ts`, keys 7
  binoculars, 8 umbrella, 9 calendar, 0 call the dog, − fly his kite (its slot on
  the tool bar, the explorer menu's Bag).
- The E row shows every E choice at his spot (`roam/_eChoices.ts`, AWP-33): one
  alone as the prompt, two or more as a short list over him ("▸" the pick, in the
  old order so the top line is what E did before; Tab / Shift+Tab, the pad's R3
  (the nearest ramp is the big map's R3 then) or a tap pick, E does it; a line
  with no key shows alone when it comes first, as before, else not). An add-on in
  a mode or busy state of its own ends the row (`endsRow`). Shots: `echoices=1` (the list even
  with one choice, and a log), `echoice=<n>` (the pick on choice n).
- The calendar (9, the button under the mini-map): now, today, festivals ahead
  with their real-life dates (the Khmer lunar calendar: `roam/_calendarKhmer.ts`),
  "Wait for it", a toast as each begins, gold marks on the maps (`calendar=1`).
- Ways to move: bicycles (`bike=ride`; up kerbs, stairs and land steps as he
  walks them, Space hops, F rings the bell), the ox cart (`cartride=1`), the water
  buffaloes (`buffalo=ride`), the jungle zip line (`zip=<n>:<0‥1>`), the sugar
  palm ladder (`palm=top`).
- Village life: hammocks (`hammock=1`), dak bat at dawn (`dakbat=1`), a monk's
  blessing and the red string in the village pagoda and by Kulen's reclining Buddha
  (`BLESS_SEATS`; `bless=1`, `redstring=1`),
  kneeling to listen to the monks' chanting there and at Phnom Kulen's reclining
  Buddha (the dawn chant's rows of monks, `people/_sceneChant.ts`, their places
  `CHANT_SITES` in `roam/_listenHooks.ts`, or the blessing monk with J: `listen=1`,
  `chantrow=1`),
  a lotus picked from the boat and offered at a shrine (`lotus=pick|offer`),
  monkeys stealing his snack (`monkey=steal`).
- Fun: his own kite (`kite=fly`), helping the farmers (`farm=plant|reap`), the
  Water Festival boat race (`fest=water&race=join`), kick the sey (`sey=1`).
- A friend and a home: the dog (`dog=follow`; E pets it, also at his house and
  in his garden; 0 by it: Follow me, Stay here, Go home, `dog=orders`,
  `dogorder=stay|home`, kept as `dog.order`), his stilt house at the
  sugar-palm village's north-east edge (`home=1|sleep`; E before its doors,
  turned to them, opens and closes them: `roam/_homeDoor.ts`, kept as
  `home.door`, `homedoor=open|closed|<0‥1>`), his name in Khmer
  letters (`name=<latin>`; `src/map/khmerName.ts`).
- His home garden (`docs/map-work/addons.md` "His home garden"): the core in
  `src/map/garden/` (plants `kinds.ts`, the saved garden `state.ts`, the work's
  timing `actions.ts`, models `garden/models/`, the view), the add-on
  `roam/_garden*.ts`, the nursery on the Kulen foot trail (`hamlet/_nursery*.ts`),
  Grandma's seed gift, the bodhi at the village pagoda (`roam/_bodhi*.ts`), and the
  shoulder pole ដងរែក carrying water to his jar and plants (`roam/_carryPole*.ts`).
  Planting is a mode (E Plant… → a ghost at his feet → E Dig here); the work's
  effects go through `garden/fx.ts` `GARDEN_FX`. It walks straight, and Rows (G, the
  pad's ↑, the touch button; on at first) snaps the ghost into evenly spaced rows
  (`garden/rows.ts`, AWP-32; `gardenrows=0` places freely).
  Agreed with the player: growth by game days, young plants can die, planting
  anywhere near his house. Shots: `garden=lineup|demo|<kind>:<stage>[:ripe…]`,
  `seeds=all`, `gardenact=<action>:<t>`, `gardenring=<kind>`, `gardenthirst=1`,
  `carry=full|up:<t>|fill:<t>`, `jar=<n>`, `bodhi=0‥4`.
  Fallen fruit (durian, coconut, sugar palm) falls and lies as smooth shapes
  (`garden/_viewFruit.ts`) with a pixel-art marker over it like the thirst drop
  (`garden/_viewFallen.ts`; `gardenfallen=1`, `gardenfall=<kind>:<t>`).
- Farm life (October 2026, the plan `docs/discussion/farm-life.md`; each has its
  section in addons.md):
  - A bicycle of his own: the bicycle seller ជាងកង់ at the morning market
    (`roam/_bikeShop*.ts`, `people/_sceneBikeShop.ts`; `bikeshop=1`,
    `bikeown=<kind>`, `bikeownat=x:z:yaw`), kept where he leaves it
    (`bike.own`, `bike.ownAt`); the neighbours' bicycles are theirs (no riding);
    Angkor Wat's are hired (`bikehire=1`).
  - Riding the white cattle: the village herd's and his own grown cows
    (`roam/_cowRide.ts`, the shared list `src/map/cattle/ride.ts` `COW_RIDE`,
    drawn with `people/_oxRide.ts`; `cow=ride|lie|near|trot`).
  - His own cattle: the cattle trader ឈ្មួញគោ on the meadow north of the village
    (buy, sell, straw), cows tethered by his house, fed once a map day (straw or
    grass he cuts), growing by map days, never dying, sleeping in his pen
    (`src/map/cattle/`, `roam/_cattle*.ts`, `people/_sceneCattle.ts`;
    `cattle=calf,young,grown…`, `cattleshop=`, `cattlenight=1`).
  - Building at home: E Build… near his house → the card of nine pieces → a ghost
    (red with its reason) → E Build here → he hammers it up; take down for half
    its materials. A piece costs materials (`pieces.ts` `cost`): gathered ones are
    free, missing ones bought with riel, what can never be gathered (cloth, straw)
    always bought; the totals are the old prices (AWP-9). Pieces, sizes, prices and spots: `src/map/build/pieces.ts`; models
    `build/models/`; the add-on `roam/_build*.ts` (`build=<id>@x/z/yaw[:done]`,
    `build=all`, `buildcard=1`, `buildghost=`, `buildwork=`, `buildsit=`).
    Fence runs join: a run fills the gap between two fence ends 0.3‥3 m apart, and stops on another
    run's line at a corner (`snapFence` in `roam/_build.ts`; a run's own length `Built.len`). Near his
    land's edge and along it, a run lies just inside the edge, its face on the cord (`snapEdge`;
    `_buildSpots.ts` `FENCE_EDGE`: a fence's middle may lie on the edge, by a path, 0.15 m from water;
    only the ground along its middle must be level). His land is one map (`roam/_buildLand.ts`, made by
    `_buildSpots.ts` `landMapOf`): 0.25 m squares with what stops a piece or a fence for good (water,
    trail, past the land, the house, the bank stones); `canBuild` asks it, the cord is its outline
    (build/plotEdge.ts with `runs`), and blocked squares show faint red while he builds
    (`_buildLandView.ts`). Any change to the rules must keep every spot the old rules allowed.
  - Moving what he built: the card's "Move your things" row → move mode (`roam/_buildMove.ts`):
    aim at a piece (gold), E picks it up, its ghost goes with him, E puts it down free, Esc puts it
    back (`BUILD.move`, the `moved` event; `buildmove=1|<uid>`; addons.md "Moving what he built").
    Footprint buildings (stilt house, shed, fence line) move too: carried in footprint mode
    (`FootMode.carry`, `,` / `.` a quarter turn), put down with `FOOTS.move` (blocks rewritten,
    paint kept: `paint.ts` `paintTake` / `paintGive`); `buildmove=foot:<uid>[@x/z[/door]]`.
    Press and drag (the quick way): on his land the mouse over a thing he built glows gold; a press held
    still 0.22 s (a finger 0.35 s) grabs it, the drag moves it, letting go puts it down; a press that moves
    first turns the camera (`roam/dragGrab.ts`, shared by input.ts and touch.ts; `_build.ts` `dragGrab`).
  - Footprint buildings (AWP-20): on the build card, a stilt house, a shed or a fence
    line drawn as a rectangle (E a corner, E again "Build here"; the mouse points, a tap
    puts the cursor): posts, floor, walls, roof and stair fit by themselves, written into
    the player's block layer (`build/footPlan.ts` the plans, `build/footState.ts` the
    saved list, `roam/_buildFoot*.ts` the mode and ghost; `foot=`, `footdraw=`,
    `footwork=`, `foottake=`; addons.md "Footprint buildings").
  - Things work where he builds them (AWP-25): one shared check, `build/shelterRules.ts`
    (`underRoof(x, z, y)`, `fenced(x, z)`, `roofedPens`): a bed under any roof of his sleeps
    him as his mat (`build/beds.ts`, `bedsleep=<uid>`), his cows go into a fenced and roofed
    area at night as into the pen piece (addons.md "Things that work where he builds them").
  - Furniture and lanterns (AWP-23, addons.md "Furniture and lanterns"): the build card's
    Furniture tab, nine pieces from the map's own models (`build/furniture.ts`, `build/models/furniture.ts`),
    on his land, his blocks' floors and in his stilt house (`roam/_buildFurnSpots.ts`); the hanging
    lantern's cord up to the roof (`roam/_buildFurniture.ts`); `furn=<id>@x/z/yaw[/y]`.
  - Paint (AWP-22, addons.md "Paint"): six Khmer colours and "its own colour" on his blocks,
    free (`build/paint.ts`, `roam/_paint*.ts`); the build card's Buildings tab; E one block, E held
    the whole part; `paint=<uid[.stage[.material]]|all>:<colour>`, `paintmode=<colour>`, `painthold=`.
  - Giving his garden's fruit (the shared rules `roam/_giveFruit.ts`; `,` / `.`
    change the fruit; `basket=<kind>:<n>`): offering at shrines (ថ្វាយ) and to
    monks (ប្រគេន: the alms round, the blessing monk, a monk met;
    `roam/_offerFruit*.ts`, `offer=shrine|monk|dakbat|bless`), sharing with
    neighbours, elders and children (ចែក: `roam/_shareFruit*.ts`,
    `people/_shareBack.ts`; `share=near|give|thanks|child|again`). Once a
    person a day.
- Gathering materials (AWP-9, addons.md "Gathering materials"): bamboo, logs,
  thatch, clay (`build/materials.ts`: the bag with its carry limit, the home store),
  the sources' registry `build/gather.ts` (`registerGatherSource`: spots, hits,
  regrowing), the add-on `roam/_gather*.ts` (one press, one swing; the load under
  the purse and on his back; unloaded at home). Shots: `bag=`, `store=`, `gather=<m>:<blows>:<s>`.
  The sources (AWP-10…13): the jungle's bamboo clumps, cut by sides, stubs and young
  shoots growing back (`veg/bambooCut.ts`), logs off two felled trunks at the
  woodcutters' camp with the axe, fans off young sugar palms at the sugar-palm
  village, clay dug on the lake and river banks (`roam/_gather{Bamboo,Logs,Thatch,Clay}.ts`);
  `gatherleft=<n>&gatherdays=<d>&gatherwork=0` shows a spot cut and growing back.
- His ox cart (AWP-14, addons.md "His ox cart"): the family's cart and two oxen by
  his house hauls past the carry limit (60 in weight, `build/haul.ts`: the load and
  its place, saved): E before the oxen leads it (it follows his way, only where a
  cart can go), E at its tail loads his bag, at home unloads into his store; the load
  drawn on it (`roam/_haul*.ts`). Shots: `cartload=`, `cartat=x,z,yaw°`,
  `cartlead=1`, `cartwork=load|unload:<u>`.
- Small things: the umbrella (`umbrella=1`), binoculars (`bino=1`), people
  posing for his camera (`smile=1`), selling his fish (`fishbasket=`,
  `sellfish=1`), clothes from the market (`wear=`, `clothes=1`).
- Rare moments: the equinox sunrise over Angkor Wat's central tower
  (`equinox=1`); the dawn sun's rising point swings with the season
  (`sky/_equinox.ts`).
- Shaders of people and animals stay quick to compile on slow drivers: tables
  and one call site, never chains of `if` (commit b250279).
- The explorer on low is drawn from a few batches, a draw per block family, roaming and on his
  ledge in the overview (`src/map/heroBatch.ts`; `herobatch=0` mesh by mesh, `herobatchover=0` only roaming): his meshes are kept out of
  the frame's picture by the part hook `beforeRender` / `afterRender`; a new mesh of
  his that is transparent, unlit or drawn its own way stays out of the batch.
- Matrices: each frame only what moved gets new matrices (`src/map/matrices.ts`),
  and the parts in main.ts `FROZEN` (the land, trees, floating village, road,
  Kulen, the terrace, the river gate, the hamlets, the jungle, the sanctuary, the overlook, the shrine;
  `freezemore=0` the old list) are left out of the pass unless their root
  moves or something is added under them. Code that moves an object inside one of
  those parts calls `thawMatrices(obj)` (or the part leaves `FROZEN`);
  `matrixcheck=1` names any object whose matrix is behind three's.

## Free camera and wallpapers (dev server only)

`` ` `` (or the 📷 button beside 🐞 Report) opens a camera that depends on
nothing (`src/map/dev/freecam.ts`): the interface goes, the explorer's keys stop,
and it flies anywhere over the map, from the overview or while roaming (the
explorer stays where he is, posing if his camera or selfie phone is up: its
button stays then, the phone's frame goes, Esc brings it back). Drag looks, W A S D fly along the view, Q / E (or
Space) go down / up, Shift is fast, the wheel sets the speed, a trackpad pinch
zooms, F freezes the scene's time, H hides the panel, ? shows the keys (they show for
the first 15 s), Esc leaves.

The panel is at the right; the frame (the picture's shape: a desktop, 5K, 8K, an
ultrawide, a phone, an iPad, custom; a thirds grid) fills the room left of it, so
the panel never covers the picture (the camera's centre is the frame's: a view
offset, `placed()` after roaming, which clears one). From the top: **📸 Take
picture (V)**, **● Record video (R)**, **🔁 Loop video**, the name (empty: made
from the place in the frame and the time, "angkor-wat-night"; a typed name that is
saved already is replaced: the button says so), the status with a progress bar;
Frame (size, zoom, speed); Moment (a weather chip changes the weather bit by bit, snow settling over about 100 s, at once with time frozen; time chips Game / Afternoon / Sunset / Moonrise /
Night / Moonset / Dawn and a slider, the moon's phase, the moon's path chips Game /
Low / High, fog chips Game / None / Light / Normal / Thick
and a slider, weather chips, freeze, explorer: shown while roaming unless unticked); Video settings (folded); the gallery: every picture and
video with its thumbnail (ffmpeg, `wallpapers/out/.thumbs/`), newest first; a
click picks one (Go there, Draw again, Open, Finder, Forget), a double-click goes
there. Go there puts back the camera, the moment, the frame and the explorer
where the picture has him (roam.ts `placeFrom`: his mode, at `at=`, posed), and a
picture's time stands still. Checks: a Playwright script in GPU Chromium (headless) with the saving
endpoints stubbed (the user's `wallpapers/` is theirs), controls by role and name
(`getByRole('button', { name: 'Night' })`, `.fc-tile`).

- **V** saves the view into `wallpapers/views.json` and draws it at once; **R** records a
  flight (`wallpapers/paths/<name>.json`), drawn when it stops. One draw at a time, the
  next waits its turn. `npm run wallpaper` (`-- flights` adds the videos, `-- only=a,b`,
  `-- list`; `scripts/wallpaper.mjs`) draws them headless on the GPU: a picture
  `wallpapers/out/<name>.png` (4K in about 11 s, 8K in about 15 s), a flight `<name>.mp4` (frame by frame
  into ffmpeg, as `npm run video`). What is drawn is not kept in git.
- The picture looks like the frame did: `screenH` (the frame's height in drawn pixels,
  saved with it) gives `pxscale=` (the picture's height over it: the glow and the
  fireflies are drawn as big for it), and the explorer is where he was: a shot that
  starts him roaming without `sim=` lets his mode settle first (on the hang glider, the
  wing over him), ending at `at=`; a video's warm-up frames move him on, so it passes
  `lead=1.5` (roam.ts).
- **Video for a live wallpaper.** By default **R** flies a recorded flight back to its start, so it is a
  loop; the panel's "Video" folder also makes a loop from the view (orbit round what you look at, sway, push
  in and out, day and night) and picks the format (HEVC, 10-bit `hvc1`: about 40 MB for 20 s at 4K; H.264 plays
  everywhere) and whether it is drawn as soon as it is saved. A loop (`loop: true` in its path file) repeats
  with no jump: the camera comes round to where it began, but the world (clouds, mist, water) moves on, so
  `scripts/wallpaper.mjs` draws it 1.2 s longer and cross-fades the same view at two times over the seam
  (`seam=0` shows it without). Frames are JPEG (`frames=png` keeps every pixel: about nine times slower at 4K),
  the colours are tagged BT.709, `codec=hevc|h264` and `crf=` are its options. 4K at 30 fps draws about five
  frames a second (20 s in 2 minutes). Any video-wallpaper app plays the MP4 on repeat.
- A saved view is `index.html?shot=1&cam=x,y,z,tx,ty,tz,fov&…` at its size, with the moment
  (`t`, `clock`, `day`, `season`, weather, `moon` when the panel holds the moon's age
  (0 new, 0.5 full; only the sky reads it, `moon=` in any shot), `moonpath` (the moon's path:
  a view saved without one has the low moon), `fogamount` when the fog is
  not the game's own (0 clear air … 1 … 1.5 thick, `fogamount=` in any shot); the explorer's spot when he
  is in it): what the free camera showed is what `cam=` draws. `cam=` takes a seventh value (the vertical
  field of view, degrees) and `explorer=0` leaves him out of any shot. `?freecam=1` opens
  the camera on the first frames (with `cam=`, at that camera).
- The free camera is the overview's, wherever it is: main.ts `step` puts the camera
  (`freeCam`, `videoCam`, `fixedCam`) after the roaming and gives the parts
  `frame.roam = 'overview'`, so the rain, shadows and detail are those of a shot.
- The land is built with big blocks past the roaming area (terrain/views.ts, where no
  camera of the map goes): the notes under the camera say so when it is out there.
- Dev server only: `import.meta.env.DEV && !shot`, the module loaded by `import()`; its
  plugin (`src/map/dev/wallpaperPlugin.ts`, `apply: 'serve'`, this computer's own pages
  only) keeps the views and runs the render jobs. A build has none of it.

## Native app (`native/`)

Swift + SwiftUI (+ a Metal sky shader) for iPhone, iPad and Mac: only the
loading screen so far, ported cell for cell from `ui/_loadTemple.ts` and
`ui/_loadHero.ts`. Guide: `native/README.md`. Make the project with
`cd native && xcodegen`; build with `xcodebuild -project native/AngkorHeritage.xcodeproj
-scheme AngkorHeritage -destination 'platform=macOS' -derivedDataPath native/build build`.
