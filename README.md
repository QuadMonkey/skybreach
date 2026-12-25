![Skybreach: an alien fleet above the Moon, with Earth behind it](src/assets/logo/banner.jpg)

# Skybreach

Aliens are invading Earth, and you are the last ship in their way. Shoot down the fleet before it lands: 25 waves, from high orbit to the last city, with a giant boss every fifth wave.

A 3D take on the classic arcade shooter, for the browser.

## Play

**[Play it in your browser](https://quadmonkey.github.io/skybreach/)**

## Change the game

The code is in `src/`. You need Node.js:

```sh
npm install
npm run dev     # play at http://localhost:5173 while you edit
npm run build   # make the finished game in dist/
```

It is written in TypeScript with Three.js and Vite. The skies are shaders, and all sound and music is made in the browser.

## Controls

### Gameplay

| Action | Keyboard | Gamepad (standard mapping) |
| --- | --- | --- |
| Move left/right | A / D or Left / Right arrows | Left stick X or D-pad |
| Shoot (Lance: hold to charge, let go to fire) | Space | A or right trigger |
| Dash: a quick dodge that nothing can hit | Shift | B or left bumper |
| Homing missile | E, W or Up | X or right bumper |
| Rapid fire | Q, S or Down | Y or left trigger |
| Pause/resume | Esc or P | Start |
| Fullscreen | F | |
| Skip an intro | Any key | Any button |

Your shield takes one hit, then recharges. Destroying aliens recharges rapid fire faster. Losing a life costs your newest upgrade; beating a boss earns an extra life. Leaving the window pauses the game.

### Menus

- **Keyboard:** Arrow keys move focus and adjust settings; Enter confirms. Esc goes back from Settings and Scores.
- **Mouse:** Click menu buttons and adjust settings directly.
- **Gamepad:** Left stick or D-pad navigates and adjusts settings; A confirms; B goes back from Settings and Scores.
- **Upgrades:** Press 1, 2, or 3 to choose a card directly, or use the normal menu controls.
- **Score entry:** Left/right changes the initial field, up/down cycles letters, and Enter advances or saves when the Save score button is focused. Letters can also be typed into the fields.

## Modes and unlocks

Easy, Normal and Hard play the 25-wave campaign, and **Continue** starts from the furthest place you have reached. Boss rush and Endless unlock as you play, and so do two more ships and two more weapons; the Hangar shows how. Settings, scores and progress are saved in the browser.

## Jump to a wave

While `npm run dev` is running, `http://localhost:5173/?wave=20` starts at wave 20. Add `&ship=kestrel|anvil`, `&weapon=scatter|lance`, `&mode=BossRush`, or `&intro` to keep the intro.

## Licence and credit

© 2026 [QuadMonkey](https://github.com/QuadMonkey). Skybreach is licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). You may share it and build on it if you credit QuadMonkey, link to the licence, say what you changed, and do not use it commercially.

Please credit it like this, where people will see it:

> [Skybreach](https://quadmonkey.github.io/skybreach/) by [QuadMonkey](https://github.com/QuadMonkey), licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)

Three.js and the B612 font keep their own licences, in `LICENSES.txt`.
