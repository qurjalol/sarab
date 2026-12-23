# Sarab

![A traveller watches the Tinnin rise out of the dunes](docs/images/tinnin.jpg)

**A desert planet to walk across, in the browser.** Dunes to every horizon, sandstorms, two moons, music composed as you walk, and something very large under the sand that listens.

### [Enter the desert: qurjalol.github.io/sarab](https://qurjalol.github.io/sarab/)

Nothing to install. It needs a computer with a keyboard and a mouse.

*Sarab* is Arabic for mirage. There are no goals, no score and nothing to win. Every walk begins somewhere else. The world, its names, places and look are original, and everything you see and hear is made by the code in this repository: there are no image, model or sound files in the game.

**Contents:** [The world](#the-world) · [Run it](#run-it) · [Controls](#controls) · [Detail and speed](#detail) · [How it works](#how-it-works) · [Code map](#how-it-is-put-together) · [Changing things](#changing-things) · [Licences](#licences)

## The world

### Dunes and light

| Dawn | Afternoon |
| --- | --- |
| ![Low sun over rippled sand](docs/images/dawn.jpg) | ![Banded cliffs beyond a dune field](docs/images/afternoon.jpg) |

A full day takes 30 minutes. The sun moves, long shadows cross the sand, and the ripples creep with the wind.

### Night

![Two moons and the galaxy over the dunes](docs/images/moons.jpg)

Two moons, Ivo and Sarn, keep their own orbits. Hold **Q** to read the sky: bearings, wind, sun and moons.

### Sandstorms

| The wind rises | At its height |
| --- | --- |
| ![Dust thickens around the traveller](docs/images/storm-rising.jpg) | ![The traveller shields their face in blowing sand](docs/images/storm-peak.jpg) |

A storm is made of tens of thousands of grains and drifting banks of dust, all carried by the same wind that moves the traveller's clothes. The first comes 4 to 9 minutes into a walk, or when you call one in the settings. Visibility drops to a few dozen metres, then the storm blows out and the air clears. It always ends: after about 3 minutes by default, 1 to 10 in the settings.

### Footprints

![The same tracks when fresh, after 45 seconds, after two minutes, and after a storm](docs/images/footprints.jpg)

Every step presses into the sand, and the wind takes it back. Above, left to right and top to bottom: fresh, after 45 seconds, after two minutes, and after a storm. Prints last about four minutes in still air, one in a stiff wind and seconds in a storm.

### The Tinnin

| Drumming | What answers |
| --- | --- |
| ![The traveller kneels and strikes the sand](docs/images/drumming.jpg) | ![The Tinnin dives back into the sand](docs/images/tinnin-dive.jpg) |

Kneel and drum on the ground. Deep sand answers low and soft, stone rings. About 30 soft blows on deep, open sand bring the Tinnin; harder blows need fewer, and stone carries nothing. It circles, then leaves. It never harms you, and will not come again for 75 seconds.

### Sound and words

The music starts with the first step and never stops or loops. Wind, footsteps, sand and the Tinnin are placed around you, so headphones help. Now and then a short line of text appears while you walk; turn it off under **Words**.

## Run it

![The title page](docs/images/title.jpg)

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

### Settings

![The settings sheet over the desert](docs/images/settings.jpg)

Press **Tab**. Settings are remembered in the browser.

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

## How it works

- **Ground.** One height function describes the whole planet's surface. It exists twice: in JavaScript for walking, and on the graphics card for drawing. The card computes heights, normals and long shadows in nested squares around the camera, so there is no edge to reach.
- **Footprints** are pressed into a second height map near the walker, and worn down by the wind each frame. Worn-out prints are forgotten, so they never pile up in memory.
- **Storms** are stateless: each grain's place is computed on the graphics card from the distance the air has travelled. A change of wind bends every path at once, and in calm weather none of it is drawn.
- **Walking** plants each foot where it lands and keeps it there until it lifts. Prints, sound and the visible leg share that one point. Legs are solved from the feet up; coat, cape and head cloth follow with their own weight.
- **Music** is composed live: a ney, a duduk, voices and a frame drum over long overlapping chords, built from oscillators and noise. It follows the hour, the weather and the Tinnin.
- **Speed.** The game times the graphics card itself and lowers the drawing resolution only when a frame takes too long.

## The website

Every push to `main` runs the tests, builds the game and publishes it to https://qurjalol.github.io/sarab/ (see `.github/workflows/pages.yml`). If a test fails, the site stays as it was.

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

## Changing things

| To change | Look in |
| --- | --- |
| the lines of text | `src/ui/lines.js` |
| how storms build, rage and end | `STORM` in `src/weather/wind.js` |
| how many grains a storm has | `STORM_PARTS` in `src/sand/storm.js` |
| walking and running pace | `WALK` and `RUN` in `src/player/player.js` |
| the detail tiers | `TIERS` in `src/core/quality.js` |

## Licences

three.js (MIT), Vite (MIT), the Anybody typeface via Fontsource (SIL OFL 1.1).
All textures, models and sounds are generated by this project's code. The tone curve is a published AgX fit by Benjamin Wrensch, after Troy Sobotka.
