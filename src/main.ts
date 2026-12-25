import './style.css';
import './ui/style.css';
import * as THREE from 'three';
import { AudioEngine } from './audio/audio';
import { ARENA_COUNT, COLORS, MAX_FRAME_DT, PERFORMANCE, TICK_DT, WAVES_PER_ARENA, WORLD, type GameMode, type ShipId } from './config';
import { catchupTickCount } from './frameClock';
import { Game } from './game';
import { InputManager } from './input';
import { Progress } from './progress';
import { ArenaBackdrop } from './render/arenas/arenas';
import { loadModels } from './render/assets';
import { BossView } from './render/bossView';
import { FleetView } from './render/fleet';
import { SceneView } from './render/scene';
import { ShipView } from './render/ship';
import { Vfx } from './render/vfx/vfx';
import { WorldView } from './render/world';
import type { SimEvent, WeaponId } from './sim/events';
import type { PlayerInput } from './sim/types';
import type { GameState } from './state';
import { Persistence } from './storage';
import { Ui, type UiAction } from './ui/ui';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing application root');

declare global {
  /** Development only: handles for tests and tools, and a hook that lets a bot play. */
  interface Window { dev?: { autopilot?: (game: Game) => PlayerInput; [handle: string]: unknown } }
}

/** Startup can fail on a machine without WebGL 2; say so instead of leaving a blank page. */
function showFailure(error: unknown): void {
  console.error(error);
  const message = document.createElement('p');
  message.className = 'boot-failure';
  message.setAttribute('role', 'alert');
  message.textContent = 'The game could not start. Turn on hardware acceleration in your browser settings, or try an up-to-date Chrome, Edge or Brave.';
  app!.replaceChildren(message);
}

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined; // blocked by the browser: progress lasts for this session
  }
}

async function start(app: HTMLElement): Promise<void> {
  app.replaceChildren();
  const persistence = new Persistence();
  const progress = new Progress(storage());
  const game = new Game();
  const input = new InputManager();
  const audio = new AudioEngine();
  const view = new SceneView(app);
  const { settings } = persistence;
  const ui = new Ui(app, {
    game, progress, persistence, input, action,
    sound: (sound) => audio.ui(sound),
    setting: (name, value) => {
      Object.assign(settings, { [name]: value });
      persistence.saveSettings();
      applySettings();
    },
  });
  ui.setLoading(0);
  const backdrop = new ArenaBackdrop(view.scene, view.renderer, view.keyLight, view.rimLight);
  const models = await loadModels((fraction) => ui.setLoading(fraction * 0.8));
  const ship = new ShipView(models);
  const fleet = new FleetView(models);
  const bosses = new BossView(models);
  const world = new WorldView(models);
  const vfx = new Vfx();
  view.scene.add(ship.group, fleet.group, bosses.group, world.group, vfx.group);

  const HANGAR_SPOT = new THREE.Vector3(0, 0.75, 0);
  let previousState: GameState | undefined;
  let previousTime = performance.now();
  let accumulator = 0;
  let visualTime = 0;
  let fade = 1;
  /** Slow motion: scale now, and real seconds left. */
  let slowScale = 1;
  let slowTime = 0;
  const performanceWatch = { warmup: 0, time: 0, frames: 0 };

  function slow(scale: number, seconds: number): void {
    if (settings.reduceMotion || (slowTime > 0 && slowScale < scale)) return;
    slowScale = scale;
    slowTime = seconds;
  }

  function applySettings(): void {
    audio.setVolumes(settings.masterVolume, settings.musicVolume, settings.sfxVolume, settings.uiVolume);
    document.documentElement.style.setProperty('--ui-scale', String(settings.uiScale / 100));
    document.body.classList.toggle('reduce-motion', settings.reduceMotion);
    const preset = settings.colorPreset;
    vfx.setColors(preset === 'Default' ? COLORS.defaultPlayerShot : '#ffffff', preset === 'Default' ? COLORS.defaultEnemyCore : preset === 'Tritanopia' ? COLORS.tritanopiaEnemy : COLORS.deuteranopiaEnemy);
    view.reduceMotion = settings.reduceMotion;
    view.post.setReduceMotion(settings.reduceMotion);
    vfx.setReduceMotion(settings.reduceMotion);
    view.setQuality(settings.quality);
    backdrop.setQuality(settings.quality);
    vfx.setQuality(settings.quality);
    for (const crowd of [ship, fleet, bosses]) crowd.setLow(settings.quality === 'Low');
  }

  let firstArena = 0;
  function startRun(arena: number): void {
    firstArena = arena;
    game.ship = progress.data.ship;
    game.weapon = progress.data.weapon;
    progress.runStarted();
    game.startRun(arena, Math.floor(Math.random() * 0xffffffff));
  }

  function action(name: UiAction): void {
    audio.ensure();
    if (name === 'play') startRun(0);
    else if (name === 'continue') startRun(progress.data.arena);
    else if (name === 'restart') startRun(firstArena);
    else if (name === 'resume') game.resume();
    else if (name === 'title') game.toTitle();
    else if (name === 'fullscreen') {
      if (document.fullscreenElement) void document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {}); // refused: stay windowed
    } else if (name === 'save-score') {
      persistence.addScore(game.mode, ui.initials, game.scoring.score, game.wave.wave);
      game.toTitle();
    } else game.selectUpgrade(Number(name.slice('upgrade-'.length)));
  }

  function react(event: SimEvent): void {
    audio.handle(event);
    vfx.handle(event, game.wave);
    ui.handle(event);
    progress.handle(event, game);
    switch (event.type) {
      case 'shieldBreak':
        view.shake(0.4);
        view.post.pulse(0.35);
        break;
      case 'playerDeath':
        view.shake(0.9);
        view.post.pulse(1);
        slow(0.25, 0.7);
        break;
      case 'missileBlast': view.shake(0.22); break;
      case 'bossPhase':
        view.shake(0.6);
        slow(0.3, 0.45);
        break;
      case 'bossDeath':
        view.shake(0.8);
        slow(0.2, 0.9);
        break;
      case 'bossExplosion': view.shake(0.2); break;
      case 'bossFinished': view.shake(1); break;
      default: break;
    }
  }

  /** Everything that happens once when the game changes state. */
  let pauseSoon = false; // asked for while the game could not pause (an intro or a death)
  function syncState(): void {
    const { state } = game.machine;
    if (state === previousState) return;
    const from = previousState;
    previousState = state;
    const { wave } = game;
    if (state === 'PLAYING' && pauseSoon) {
      pauseSoon = false;
      game.pause();
    }
    if (state === 'TITLE') {
      pauseSoon = false;
      backdrop.setArena(0);
      world.setArena(0);
      backdrop.prewarm(progress.data.arena); // where Continue would start
      view.post.setHeat(false);
      audio.setScene({ kind: 'title' });
    } else if (state === 'WAVE_INTRO') {
      vfx.clear();
      backdrop.setArena(game.arenaIndex);
      world.setArena(game.arenaIndex);
      view.post.setHeat(game.arenaIndex === 2 && settings.quality !== 'Low');
      progress.waveStarted(game);
      // The next sky is baked in small steps well before it is needed.
      if (wave.boss || wave.wave % WAVES_PER_ARENA >= 3) backdrop.prewarm((game.arenaIndex + 1) % ARENA_COUNT);
      if (wave.boss) audio.setScene({ kind: 'boss', arena: game.arenaIndex, boss: wave.boss.design.id });
      else audio.setScene({ kind: 'arena', arena: game.arenaIndex });
    } else if (state === 'WAVE_CLEAR') {
      progress.waveCleared(game);
    } else if (state === 'GAME_OVER') {
      progress.save();
      audio.setScene({ kind: 'defeat' });
    } else if (state === 'VICTORY') {
      progress.victory(game);
      audio.setScene({ kind: 'victory' });
    }
    if (from === 'TITLE' || state === 'TITLE') fade = 1;
    view.post.setGrade(backdrop.grade);
    audio.setPaused(state === 'PAUSED');
    ui.setState(state);
  }

  const advancing = (state: GameState): boolean => state === 'WAVE_INTRO' || state === 'PLAYING' || state === 'PLAYER_DEATH' || state === 'WAVE_CLEAR';

  /** Steps quality down if the game stays slow. Ignores unfocused windows and one-off hitches. */
  function watchPerformance(dt: number): void {
    if (game.machine.state !== 'PLAYING' || settings.quality === 'Low' || !document.hasFocus() || dt >= MAX_FRAME_DT) return;
    const watch = performanceWatch;
    watch.warmup += dt;
    if (watch.warmup < PERFORMANCE.automaticDropWarmup) return;
    watch.time += dt;
    watch.frames += 1;
    if (watch.time < PERFORMANCE.automaticDropWindow) return;
    if (watch.time / watch.frames * 1000 > PERFORMANCE.automaticDropFrameMs) {
      settings.quality = settings.quality === 'High' ? 'Medium' : 'Low';
      persistence.saveSettings();
      applySettings();
      ui.toast('Graphics turned down', `Now on ${settings.quality} to keep the game smooth`);
      watch.warmup = 0;
    }
    watch.time = watch.frames = 0;
  }

  function handleKeys(): void {
    const { state } = game.machine;
    const pause = input.wasPressed('Escape') || input.wasPressed('KeyP') || input.gamepadPause;
    if (state === 'PLAYING' && pause) game.pause();
    else if (state === 'PLAYER_DEATH' && pause) pauseSoon = true;
    else if (state === 'PAUSED' && pause && !ui.capturesEscape) game.resume();
    else if (state === 'WAVE_INTRO' && input.anyPressed && game.machine.time > 0.4) {
      pauseSoon ||= pause; // Esc still means pause
      game.skipIntro();
    }
    if (input.wasPressed('KeyF') && !(document.activeElement instanceof HTMLInputElement)) action('fullscreen');
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);
    const rawDt = Math.max(0, (now - previousTime) / 1000);
    const realDt = Math.min(rawDt, MAX_FRAME_DT);
    previousTime = now;
    watchPerformance(rawDt);
    slowTime = Math.max(0, slowTime - realDt);
    input.sample();
    handleKeys();
    ui.handleInput(realDt);
    syncState();
    const dt = game.machine.state === 'PAUSED' ? 0 : realDt * (slowTime > 0 ? slowScale : 1);
    visualTime += dt;

    if (advancing(game.machine.state)) {
      accumulator += dt;
      const limit = catchupTickCount(accumulator);
      for (let ticks = 0; ticks < limit && accumulator >= TICK_DT && advancing(game.machine.state); ticks += 1) {
        game.tick((import.meta.env.DEV && window.dev?.autopilot?.(game)) || input.player);
        accumulator -= TICK_DT;
        syncState();
      }
    } else if (game.machine.state !== 'PAUSED') accumulator = 0;

    const { state, time: stateTime } = game.machine;
    const { wave } = game;
    const { player, boss, formation } = wave;
    const title = state === 'TITLE';
    const alpha = Math.min(1, accumulator / TICK_DT);
    const arrival = state === 'WAVE_INTRO' ? Math.min(1, stateTime / (boss ? 3.2 : game.introDuration * 0.9)) : 1;
    if (title) ship.pose(progress.data.ship, HANGAR_SPOT, 2.55 + Math.sin(visualTime * 0.25) * 0.4);
    else {
      ship.update(player, alpha, visualTime, dt, state === 'PLAYING' && !settings.reduceMotion);
      if (state === 'PLAYER_DEATH' || state === 'GAME_OVER') ship.group.visible = false;
      vfx.shipOffset.z = state === 'WAVE_INTRO' && (wave.wave - 1) % WAVES_PER_ARENA === 0 ? (1 - arrival) ** 3 * 16 : 0;
      ship.group.position.z += vfx.shipOffset.z;
    }
    fleet.group.visible = bosses.group.visible = vfx.group.visible = !title;
    fleet.update(wave, alpha, visualTime, arrival);
    bosses.update(boss, visualTime, arrival);
    world.update(wave, alpha, visualTime, dt, title);
    view.update(game, realDt, visualTime);
    vfx.update(dt, alpha, wave, view.camera, advancing(state));
    backdrop.update(dt, visualTime, wave.arena, view.camera.position.x);
    ui.update(realDt, view.camera);
    const advance = (formation.frontmostZ() - WORLD.formationFrontZ) / (WORLD.bunkerCrushZ - WORLD.formationFrontZ);
    audio.update({
      pressure: boss ? boss.progress : state === 'PLAYING' ? Math.max(0, Math.min(1, advance)) : 0,
      alive: formation.alive,
      playerSpeed: title || state === 'GAME_OVER' ? 0 : Math.min(1, Math.abs(player.vx) / player.stats.maxSpeed),
      charging: player.charging && (state === 'PLAYING' || state === 'PAUSED'),
      heraldX: formation.herald.active && (state === 'PAUSED' || advancing(state)) ? formation.herald.x : undefined,
      lives: player.lives,
      beamX: boss?.beamActive ? boss.beamX : undefined,
    });
    fade = Math.max(0, fade - realDt * 1.6);
    view.post.setFade(fade);
    view.render(dt);
    input.endTick();
  }

  game.on(react);
  game.scoring.onPopup((popup) => ui.popup(popup));
  progress.onUnlock = (heading, detail) => {
    ui.toast(heading, detail);
  };
  vfx.onShock = (x, z, strength) => view.post.shock(x, z, strength);
  if (persistence.endlessUnlocked && progress.data.stats.victories === 0) progress.data.stats.victories = 1; // earned in an earlier version
  applySettings();
  window.addEventListener('resize', () => view.resize());
  window.addEventListener('blur', () => {
    if (game.machine.state === 'PLAYING') game.pause();
    else pauseSoon = true;
  });
  window.addEventListener('focus', () => { pauseSoon = false; });
  window.addEventListener('pagehide', () => progress.save());
  document.addEventListener('visibilitychange', () => {
    previousTime = performance.now();
    accumulator = 0;
  });

  view.warmUp();
  // Finish the first sky too; a slow machine gives up after a few seconds and sharpens it on the title screen.
  for (const limit = performance.now() + 4000; !backdrop.ready && performance.now() < limit;) {
    backdrop.update(0, 0, game.wave.arena, 0);
    await new Promise((resolve) => setTimeout(resolve));
  }
  ui.setLoading(1);

  if (import.meta.env.DEV) {
    window.dev = { game, input, view, progress, audio, vfx, slow };
    const query = new URLSearchParams(location.search);
    if (query.has('wave')) {
      game.mode = (query.get('mode') ?? 'Standard') as GameMode;
      game.ship = (query.get('ship') ?? 'warden') as ShipId;
      game.weapon = (query.get('weapon') ?? 'pulse') as WeaponId;
      game.startRun(0, Number(query.get('seed') ?? 1));
      game.startWave(Number(query.get('wave')));
      syncState();
      if (!query.has('intro')) game.skipIntro();
    }
  }
  previousTime = performance.now();
  requestAnimationFrame(frame);
}

start(app).catch(showFailure);
