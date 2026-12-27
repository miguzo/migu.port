# migu.port — handoff

State of the project as of 2026-12-27, branch `hub-spaces`. Written so a fresh session can pick up
without re-deriving anything.

## What this is

The music player and the room of Igor Dubreucq (migu). Victor Clavelly is one
collaborator among others. A Next.js 15 (App Router) site built as an
interactive "machine": full-frame PNG artwork with **invisible hotzones** laid
over the painted buttons. There is no CMS and no database — all content is
hardcoded arrays.

## Routes

| Route | File | What it is |
|---|---|---|
| `/` | `src/app/page.tsx` | The music player. Splash → intro overlay → 4 albums, 6 painted buttons. |
| `/hub` | `src/app/hub/page.tsx` | The `carsnew.png` room. Hover zones with sound + Web Audio ambient bed. |
| `/hub?in=floor` | `src/components/spaces/Floor.tsx` | A space that opens from the hub picture. See "Hub spaces". |
| `/cv` | `src/app/cv/page.tsx` | `cars.png` page. **Orphaned** — nothing links here since the hub's CV zone was pointed at igordubreucq.com. |
| `/tv` | `src/app/tv/page.tsx` | `tv_frame.png` around a YouTube embed. |

Navigation between them: `i` (keyboard) or the invisible top-left button on the
player → `/hub`. Hub zones → `/`, `/tv`, igordubreucq.com. `/tv` → `/hub` via a
visible `← Menu` button.

## Architecture

```
src/
  app/
    page.tsx            player, composition only (~400 lines)
    hub/page.tsx        hub: zones, touch, exit fades
    cv/page.tsx  tv/page.tsx
    layout.tsx          metadata + viewport export, Cinzel via next/font
    globals.css         no-select rules, no focus rings, .back-to-menu
  components/
    player/             Splash, ImageOverlay, ButtonHotzone, HiddenPreload
    BackToMenu.tsx  DustOverlay.tsx
    hub/                what the hub needs to open spaces (see below)
    spaces/             types.ts (the contract), one file for each space
  hooks/
    usePlayer.ts        sole owner of the <audio> element
    useHubShortcut.ts   the "i" key, nothing else
  data/projects.ts      albums, playlists, hotzone coords, BTN name constants
  lib/player-config.ts  FRAME_SIZES, HUB_SIZES, Z layer map, preload lists
```

## Things that will bite you if you don't know them

**`usePlayer` owns `audio.src` exclusively.** The `<audio>` tag has **no `src`
prop**. Callers move `trackIdx`; one effect reacts. This replaced a version
where `src` was set both as a React prop and imperatively, which needed a 30ms
`setTimeout` to race React's commit. Don't reintroduce a `src` prop.

**`isPlaying` comes from real media events**, not from which button was last
clicked. That is why the Play button lights up correctly after an auto-advance.
`pressedIdx` is only momentary feedback for the non-play/pause buttons.

**Asset paths are case-sensitive in production.** Windows dev hides this.
`Button5On.png` vs `Button5ON.png` was a live 404 on Vercel for months.

**`sizes` must match everywhere an image is rendered**, including
`HiddenPreload`. A differing `sizes` produces a different srcset and therefore a
second download of the same picture. `FRAME_SIZES` for the player box,
`HUB_SIZES` for the hub, `TV_SIZES` for the 900px tv box.

**Hub hotzone percentages are of the container, not the image.** The container
is portrait (900×1260) but `carsnew.png` is landscape, so `object-fit: contain`
letterboxes it into the middle ~54% of the height. Vertical numbers look
compressed for this reason. `DustOverlay` recomputes the same rect to clip to.

**The hub's ENTER gate only exists to obtain a user gesture** for the
`AudioContext`. It is skipped when `navigator.userActivation.hasBeenActive` is
true (client-side nav) or `sessionStorage["hub:entered"]` is set. Don't "fix"
it by removing the gate outright — a cold load genuinely needs it.

**The hub `AudioContext` (now in `useHubAudio.ts`) is closed on unmount.** Without that, leaving via the
browser back button left the ambient loop audibly playing over the next page.

**Exit fade is 300ms but navigation waits 600ms.** Deliberate: the screen must
be solid black *before* the next page mounts, and 600ms matches the audio gain
ramp. `EXIT_FADE_MS` / `NAVIGATE_DELAY_MS` in `hub/page.tsx`.

## Deliberate design decisions (do not "improve" these)

- **No keyboard controls** beyond `i`. Space/arrows/Escape were removed at the
  owner's request; hotzones are `tabIndex={-1}`.
- **No focus rings, no text selection, no image drag.** Global rules in
  `globals.css`. This makes the player mouse/touch-only by choice.
- The hub button on the player sits at `Z.hubButton = 10006`, above every
  overlay, because the project page is open on load and a zone underneath it
  would be untappable on a phone.

## Hub spaces

`docs/hub-spaces.md` is the vision: four spaces that open from things already in
the hub picture. **Only the floor opens.** The other three (`under`,
`cafeteria`, `glass`) have their sounds in `public/sounds/spaces/`, their moving
openings in the hub (dormant), and the first files of their code. Their briefs are
in the README of the Blender folder (`hub-spaces/README.md`, outside this repository
because it is public).

### Where it stopped (27 December 2026)

The work moved to a bigger computer in the middle of the floor's last render.

- **The floor works but is not final.** The images in
  `public/next/image/spaces/floor/` are a complete set from the render before the
  last: the door on the left looks shut and the cut-out face is upside down. The
  scene is corrected. Two passes of thirteen (`door`, `mean`) are still to render.
  The exact command is at the top of the Blender README.
- **Code of the other three: never compiled.** `src/components/spaces/under/`,
  `cafeteria/` and `glass/` have no component yet and nothing imports them. But
  `next build` type checks and lints every file, so **they can break the build**.
  First thing to do, before any merge or deploy:
  `npx tsc --noEmit && npm run lint && npx next build`.
- **Tested on the floor**: production build, Chrome, 1440 x 900 by mouse and 390 x 844
  by touch: open by the brass edge, cord, swing, look around, way out by the box, no
  console error.
- **Not tested on the floor**: the browser back button, the direct address
  `/hub?in=floor`, reduced motion, no WebGL, 1920 x 1080, Safari, Firefox, a real
  phone. The full test run (old pages and spaces) has not been done on the new code.
- **Nobody has listened to the sounds.** They were judged by measurement only.
- **Known weak points**: the pool's ripple is too faint at 1440 px wide, the room is a
  small band on phones, and the torn strip is only about 15 px wide there.

**To add a space**: write `src/components/spaces/<Name>.tsx` against `types.ts`,
then uncomment its line in `src/components/hub/registry.ts`. A space that is not in
the registry cannot be reached at all: its opening is still and its address is
ignored.

```
src/components/hub/
  registry.ts           which spaces exist, how their code is loaded
  useSpaces.ts          which one is open, and its place in the browser history
  useHubAudio.ts        the only AudioContext; what a space may do with it
  SpaceHost.tsx         mounts a space; if it breaks, the visitor gets the hub back
  geometry.ts           outlines of the pool, the glass, the torn strip, in picture px
  Openings.tsx, openings-engine.ts, openings-shaders.ts
                        the canvas over the picture that makes the openings move
src/components/spaces/
  types.ts              the contract
  Floor.tsx             the floor: behaviour (move back, cord, swing, look around)
  floor/renderer.ts     adds the light passes together in a shader
  floor/sound.ts        night, next door, cord, creaks
```

Things that will bite you:

- **Openings move, objects light up.** Do not give an opening a lit picture.
- **The hub frame keeps its 900:1260 ratio at every size.** The zones are
  percentages of it. Its width is in `hub.module.css` and must say the same as
  `HUB_SIZES` in `player-config.ts`.
- **A space never makes an AudioContext** and plays everything into `audio.out`.
- **The floor's renders use the hub picture's own camera.** If `carsnew.png` is ever
  rendered again from another angle, the floor must be rendered again too.
- **The passes are added in linear light.** The webp files are plain sRGB; the GPU
  decodes them (`SRGB8_ALPHA8`). `swing.webp` is a ratio, not a colour, and is not
  decoded. With the lamp off the hub picture must come out of the shader unchanged.
- **Loops** have silence-free loop points: `loopStart` 0.5 and the period given in
  `public/sounds/spaces/loops.json`.
- Playwright's `evaluate()` counts as a user gesture and can skip the ENTER gate.

## Verifying changes

There is no test suite in the repository. The scripts used for the hub spaces are in
`hub-spaces/tests`, in the Blender folder. Verification has been done by driving a real Chrome
with Playwright (installed ad-hoc in the scratchpad, using `channel: 'chrome'`
so no browser download). Pattern that works:

```js
await page.goto('http://localhost:PORT/');
await page.waitForFunction(() => document.querySelector('[role="progressbar"]')
  ?.getAttribute('aria-valuenow') === '100');
await page.getByRole('button', { name: 'Enter the player' }).click();
```

Always `npx next build` before trusting anything. The unfinished spaces have not been
through `next lint` or `tsc --noEmit` yet.

## Media pipeline

All audio was re-encoded from 320 kb/s CBR to LAME VBR: **V4** for music,
**V6** for `Ambient.mp3`. 150 MB → 67 MB. Any new track should get the same
treatment. ffmpeg is not installed system-wide; it was pulled in as the
`ffmpeg-static` npm package inside the scratchpad.

`carsnew.png` was colour-graded once and **reverted** — the owner wants real
set dressing (dust, cracked plinth, broken glass), not a grade. Cracks and
broken glass are not achievable in post here and belong in the source 3D scene.
Dust was solved instead as `DustOverlay` (canvas particles), which is tunable
via its `count` prop and the `r` / `a` / `vx` / `vy` values in `spawn()`.

## Open items

- **Page title** is "The migu Player" (`layout.tsx`). A dead `next/head` in the
  old player said "Victor Clavelly". Owner has not chosen.
- **Unreferenced assets**: `CV.png`, `rahg.png` (6 MB). `home2.png` is used
  only by the orphaned `/cv`.
- **`/cv` is orphaned** — keep as a hidden page, or delete?
- **Dependency advisories**: 12 from `npm audit`, one critical (`tar`), plus a
  Next security advisory for 15.3.6. Not actioned; the Next bump wants its own
  test pass.
- `src/lib/utils.ts` + `clsx` + `tailwind-merge` are unused, kept only so a
  future `npx shadcn add` still works.

## Owner working style

Commits frequently and directly to `master` (often mid-session, with short
messages like "ag", "bup"). Check `git log` before assuming your changes are
uncommitted. Prefers being shown a verified result over being asked to confirm
plans, but wants to choose anything subjective or visual.
