# Sarab

A desert planet to walk around on, in the browser. *Sarab* is Arabic for mirage. There are no goals. It has dunes, storms, two moons (Ivo and Sarn), a lot of quiet, and the Tinnin: something very large under the sand that listens.

Every walk begins somewhere else. The folder is still called `ondesh`, the first name.

The world, its names, places and look are original.

## Run it

Double-click **Play Sarab.cmd**. It opens the game in its own Chrome or Edge window on the fast graphics card. It uses a separate browser profile in `.browser/`, so your own browser is not touched. Close the window to stop. It needs [Node.js](https://nodejs.org).

For development:

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:5178, press **Step onto the sand**, and use headphones if you have them.
It needs a desktop browser with WebGL 2, a keyboard and a mouse.

| Command | What it does |
| --- | --- |
| `npm run play` | the same as Play Sarab.cmd |
| `npm run dev` | local server with live reload |
| `npm run build` | static site in `dist/` |
| `npm run preview` | serve the built site |
| `npm test` | checks on terrain, sky, starts, drumming, storms, footprints, the lines of text and the Tinnin |

## Controls

| Input | Action |
| --- | --- |
| W A S D or arrows | walk |
| Shift | run |
| Space | hop |
| Mouse | look (drag if the browser will not capture the pointer) |
| Left click or E | kneel and strike the sand; hold to keep drumming |
| Right click or Shift+E | strike harder |
| V | first or third person |
| Wheel | distance in third person; all the way in becomes first person |
| R | keep walking without holding a key |
| Q (hold) | read the sky: bearings, wind, sun and moons |
| M | mute |
| Tab | settings: sound, music, hour, length of day, length of storms, look speed, view, weather, words, detail, begin somewhere else |

Drumming only works kneeling on the ground, where the hands touch. About 30 soft blows on deep, open sand bring the Tinnin; harder blows need fewer, stone carries nothing. It circles once or so and leaves. It never harms you. After a visit it will not come again for 75 seconds.

The first storm comes 4 to 9 minutes into a walk. You can also call one in the settings. The wind rises, dust thickens until you see a few dozen metres, then it blows out and the air clears. It always ends: 3 minutes by default, 1 to 10 in the settings. Finer controls are in `STORM` at the top of `src/weather/wind.js`.

Footprints wear away with the wind: about four minutes in still air, one in a stiff wind, seconds in a storm.

The music starts with the first step and never stops or loops; it is composed as you go.

Now and then a line of text appears while you walk. The lines are in `src/ui/lines.js`: add or change them there, or turn them off under **Words**.

A full day takes 30 minutes unless you change it. Settings are remembered in the browser.

## Detail

The first visit picks a tier from the graphics card. Resolution then drops by itself if the graphics card needs too long for a frame.

| Tier | Meant for |
| --- | --- |
| light | integrated graphics |
| medium | older or mobile cards |
| high, ultra | recent dedicated cards |

If a laptop has two graphics chips, browsers usually use the slower one, and a web page cannot change that. **Play Sarab.cmd** does. To do it for your normal browser in Windows: Settings > System > Display > Graphics, add the browser, choose High performance. The settings sheet says which chip is drawing.

Measured on one laptop with a 165 Hz screen, walking, in a full storm and with the Tinnin near:

| Chip | Drawn at | Frames per second |
| --- | --- | --- |
| RTX 3070 Ti Laptop, high | 2560 x 1494 | 165, the screen's limit |
| Intel UHD, light | 1536 x 896 | 57 to 65 (storm, no Tinnin) |

## How it is put together

```
src/main.js          wires everything together; one step() and one draw() per frame
src/core/            input, quality tiers, noise
src/world/           field.js (ground height for physics), field.glsl.js (the same for the GPU),
                     clipmap.js (heights, normals, long shadows around the camera),
                     terrain.js (level of detail and the sand/stone shader), boulders, textures, spawn.js (where a walk begins)
src/sky/             clock (sun and moon orbits), atmosphere, dome (stars, moons), light
src/sand/            deform.js (prints, slides, hand prints, wakes and their erosion), particles, billows (big soft dust),
                     storm.js (the grains and dust of a storm, moved on the graphics card)
src/weather/wind.js  wind, gusts and dust storms
src/player/          movement, gait (planted feet), camera, drum, figure (shapes), the traveller
src/creature/        the Tinnin: body (shape), tinnin (attention, path, wake, shade)
src/audio/           soundscape (every sound, placed in space), score (music, composed live)
src/render/          shared lighting for solid things, bloom and grading
src/ui/              title, settings, the sky reading, lines.js (the text while walking)
scripts/play.mjs     opens the game on the fast graphics card
```

`field.js` and `field.glsl.js` describe the same ground twice. **Change both together**, then open `/?selftest`: it prints the difference between them. Levels 0 to 4 should agree within a few millimetres. Coarser levels differ by up to a few metres because they leave out small dunes on purpose.

`/?debug` adds console helpers: `sim(seconds, ['KeyW'])`, `at(day)`, `tier('low')`, and `window.sarab`. `/?at=-4327,-2187` begins at a fixed place.

## Licences

three.js (MIT), Vite (MIT), the Anybody typeface via Fontsource (SIL OFL 1.1).
All textures, models and sounds are generated by this project's code. The tone curve is a published AgX fit by Benjamin Wrensch, after Troy Sobotka.
