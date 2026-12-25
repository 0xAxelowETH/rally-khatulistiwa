# Rally Khatulistiwa

A 3D rally game that runs in the browser. Six stages through Borneo take you past oil palm estates, tea hills
and a stone quarry, over muddy logging roads and flooded villages, with a co-driver calling every corner.

**[Play it in your browser](https://0xaxeloweth.github.io/rally-khatulistiwa/)** on a phone or a computer.

No installation, no account, no build step: plain JavaScript modules, WebGL 2 and
[three.js](https://threejs.org).

![Rally car at the start line](docs/screenshots/cover.jpg)

|                                                        |                                                       |
| ------------------------------------------------------ | ----------------------------------------------------- |
| ![Start of Palm Trail](docs/screenshots/start.jpg)     | ![Cockpit view](docs/screenshots/cockpit.jpg)         |
| ![Jump on Palm Trail](docs/screenshots/jump.jpg)       | ![Driving past a wildfire](docs/screenshots/fire.jpg) |
| ![Crossing a flooded road](docs/screenshots/flood.jpg) | ![Misty Jungle at night](docs/screenshots/night.jpg)  |
| ![Coconut Coast](docs/screenshots/coast.jpg)           | ![Stone Quarry](docs/screenshots/quarry.jpg)          |

## Features

- **Six stages, both directions.** Every stage has its own terrain, plants, dangers and weather.
- **Five rally cars** with four liveries each, modelled cockpits and different handling.
- **Real driving model.** Tyre grip on every surface, suspension, all-wheel drive with a different balance per
  car, engine and gearbox, water resistance and mud.
- **Damage you can see and feel.** Dents, cracked glass, loose bumpers, flat tyres and a crooked steering wheel.
- **Changing conditions.** Sun, rain, storm, fog, smoke, four times of day and three kinds of tyres.
- **Co-driver** with spoken pace notes, plus brake hints timed to your speed.
- **Three modes:** time trial against your own ghost, duel, and a championship with a service park.
- **Replay and photo mode** with roadside cameras, a helicopter and adjustable focus.
- **Any device.** Keyboard, gamepad and touch controls; the graphics adapt to what the device can handle.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer, only for the small web server:

```sh
git clone https://github.com/0xAxelowETH/rally-khatulistiwa.git
cd rally-khatulistiwa
npm start
```

Then open <http://localhost:8080>. Any other static web server works as well, for example
`python3 -m http.server 8080`. Opening `index.html` directly from the disk does not work, because browsers
only load modules over HTTP.

## Controls

| Action            | Keyboard           | Gamepad       | Touch               |
| ----------------- | ------------------ | ------------- | ------------------- |
| Steer             | `←` `→` or `A` `D` | Left stick    | Arrows or slider    |
| Throttle          | `↑` or `W`         | Right trigger | Pedal, or automatic |
| Brake and reverse | `↓` or `S`         | Left trigger  | Pedal               |
| Handbrake         | `Space`            | A             | Handbrake button    |
| Change camera     | `C`                |               | Camera button       |
| Reset to track    | `R`                |               | Reset button        |
| Pause             | `Esc` or `P`       |               | Pause button        |

The brake hint above the road tells you what a corner needs: lift off, brake or use the handbrake.

## Stages

| Stage         | Length | What to expect                                              |
| ------------- | ------ | ----------------------------------------------------------- |
| Palm Trail    | 2.7 km | Palm estate, illegal logging, wildfire, then a flooded road |
| Red Earth     | 2.7 km | Slick laterite, deep mud holes, a timber bridge             |
| Tea Hills     | 2.4 km | Hairpin climbs, fog and steep drops                         |
| Coconut Coast | 2.7 km | Fast sand, long corners, sea wind                           |
| Misty Jungle  | 2.9 km | Narrow hillside road, bamboo, a waterfall bridge            |
| Stone Quarry  | 2.9 km | White dust, stepped rock walls, jumps through the cut       |

## Cars

| Car       | Type                      | Character                                 |
| --------- | ------------------------- | ----------------------------------------- |
| Rimba R4  | AWD hatchback             | Balanced, good for learning the stages    |
| Elang RS  | Turbo AWD coupe           | The most power, best on dry roads         |
| Badak V8  | Mid-engine AWD            | Naturally aspirated V8, strong in the mud |
| Kancil RX | Lightweight AWD hatchback | Least power, but quick to turn            |
| Ajag T4   | Turbo AWD saloon          | Flat-four turbo with a balanced drive     |

Elang RS and Badak V8 are unlocked with medal stars, or straight away with one tap in the menu.

## Project structure

```
index.html          Page with the menu, race display and dialogs
css/                Styles
src/
  main.js           Entry point
  core/             Math, noise, textures and translation
  game/             Game loop, race rules, menu, display, cameras and settings
  physics/          Car dynamics, computer driver, brake hints and damage
  track/            Stage definitions, terrain, road and placement of the scenery
  world/            Plants, buildings, people, machines and water
  vehicle/          Car models, cockpits, damage and helicopter
  effects/          Dust, mud, rain and tyre tracks
  render/           Shaders, sky, shadows, reflections and post-processing
  audio/            Engine, tyre, weather and co-driver sound
  replay/           Recording, television cameras and photo camera
assets/             Models, textures, sounds and fonts
vendor/             three.js
tests/              Tests for the stages, the physics and the texts
scripts/            Development server
docs/               Pictures for this page
```

Some starting points for reading the code:

- [`src/game/loop.js`](src/game/loop.js) runs one frame, [`src/game/simulation.js`](src/game/simulation.js)
  the rules of a race.
- [`src/physics/car-physics.js`](src/physics/car-physics.js) contains the driving model: 120 steps per second,
  independent of the frame rate.
- [`src/track/stages.js`](src/track/stages.js) describes the stages as lists of corners, zones and hazards; the
  terrain, the pace notes and the scenery are generated from them.

## Development

```sh
npm install      # ESLint and Prettier; the game itself has no dependencies to install
npm test         # drives every stage and checks roads, pace notes and texts
npm run lint
npm run format
```

The game needs no build step. To host it, copy the repository to any static web server; for GitHub Pages,
choose the `main` branch under _Settings → Pages_.

## Credits

Third-party models, textures, sounds and fonts are listed with their licences in [CREDITS.md](CREDITS.md).
All brands and teams in the game are fictional.

## Licence

No licence has been chosen for the code and the original artwork yet, so all rights are reserved for now. The
third-party material keeps the licences named in [CREDITS.md](CREDITS.md).
