# Motion Studio
Turns still artwork into short films: camera moves, moving water and clouds, rain, lightning, torchlight, cut-outs, narration, sound and captions. Everything runs on this PC with Node, FFmpeg and Chrome; there is nothing to install with npm.

- **Open the editor:** double-click `Motion Studio.cmd`. The older editor is still at `http://localhost:4870/index.html`.
- **Command line:** `node engine/audio.mjs pilot`, then `node engine/render.mjs pilot` (`--draft` for half size, 15 fps), then `node engine/check.mjs pilot`.
- **Low memory:** add `--next` to render one missing shot at a time; repeat until none are left. Never run two exports at once on this PC.
- **One still:** `node engine/render.mjs pilot --at=2,5.5 --scale=.5 --out=some/folder`

## A new episode
Copy `episodes/pilot/scene.json` into `episodes/<name>/`, put the pictures in `art/`, and edit the scene.
- **Times** are seconds or tied to speech: `v2+0.4` is 0.4s after line 2 starts, `v2e` is its end, `end` is the end of the video. Lines count from 0. Retiming the voice moves everything tied to it.
- **voice.lines:** `|` breaks the caption. `say` overrides the pronunciation.
- **art.maps:** outlines, in the units given by `space`, that mark `depth` (parallax), `water` and `sky` (movement).
- **shots:** camera points use `x`,`y` (centre, 0-1) and `w` (width of the picture shown, 0-1). Options: water, sky, sway, rain, drift, focus, ambient, light, dust, inset (a picture placed in the scene that can be cut, rolled and dropped).
- More shot options: `candle` (warm flickering light), `night` (keyed 0-1), `open` (camera may leave the picture; shows black), and camera `sq` + `rot` (view from one side; see episodes/skull). Top-level `labels` are on-screen titles.
- **sfx:** storm, thunder, wave, creak, whoosh, boom, heart, room, click, step, slice, cloth, thud, sea, clock, lute (`p` = pitch in Hz), snap, match, breath, door, murmur. storm, room, sea, clock and murmur need `to`. All generated in `engine/audio.mjs`.
- Every picture needs `licence` and `source`, or the checker fails.

`cache/` holds finished shots and sounds. It is safe to delete; it only makes the next build slower.

## Video comics (`"format": "comic"`)
See `episodes/307` (`draw.mjs` draws the art, `build-scene.mjs` writes the scene). Page units: 100 wide, 177.8 tall for 1080x1920.
- **art:** sets of layers: `{ space: [w,h], layers: [{ id, src, depth, pivot, swing, spin }] }`. SVG or picture files.
- **shots** are pages with `panels`, `slashes`, `bubbles`, `words`, `shakes`.
  - panel: `set`, `at`, `to`, `enter` (left, right, top, bottom, pop, slam, cut), `exit`, `poly` (points, or `[{t, pts, ease}]` to reshape it), `camera` (x, y, w in art units, `rot`), `only`/`hide` (layer ids), `move` (per layer: x, y, s, r, o, buzz), `tilt`, `tint`, `rain`, `lines` (speed lines), `shake`.
  - slash: a white blade from `a` to `b` just before a split. bubble styles: speech, phone, caption, shout; `tail` points at the speaker. words: big sound lettering.
- **voice.cast:** speakers, e.g. `{ man: { engine: "kokoro", voice: "am_michael", speed: 0.95, fx: "close" } }`; `fx` is close or phone. Give each line a `who`.
- Extra sounds: rain, ring, slash, slam, pop, pickup, dial, engine, screech, crash, bass (`p` = Hz), brush. rain, dial and engine need `to`.

## Use it from an AI app (MCP)
`node engine/mcp.mjs` is an MCP server over stdio. It works only inside `episodes/` and cannot upload anything.
Claude Code: `claude mcp add motion-studio -- node C:/Users/Foinite/Desktop/pcMCP/motion-studio/engine/mcp.mjs`

## Licences
Kokoro voices (model and package): Apache 2.0. Fonts Bangers and Comic Neue: SIL Open Font License.
Voice "john": public domain. Piper (voice engine): MIT, github.com/rhasspy/piper. Do not use the Piper voices ryan or hfc_male (non-commercial) or alan (all rights reserved) on YouTube.
"# motion-stud" 
