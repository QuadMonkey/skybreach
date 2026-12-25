import type * as THREE from 'three';
import { INPUT, SCORING, type GameMode, type ShipId } from '../config';
import type { Game } from '../game';
import type { InputManager } from '../input';
import { SHIP_UNLOCKS, WEAPON_UNLOCKS, type Progress } from '../progress';
import type { SimEvent, WeaponId } from '../sim/events';
import type { ScorePopup } from '../sim/scoring';
import type { GameState } from '../state';
import type { Persistence, Settings } from '../storage';
import { Hud, still } from './hud';
import {
  clearRows, clearScreen, endScreen, escapeHtml, hangarDetail, hangarScreen, introScreen, keycaps, modesScreen, num, pauseScreen,
  recordsScreen, settingsScreen, titleScreen, upgradeScreen, useGamepad, LOGO, type Key, type RecordsTab,
} from './screens';

export type UiAction = 'play' | 'continue' | 'resume' | 'title' | 'restart' | 'fullscreen' | 'save-score' | `upgrade-${number}`;

export interface UiHost {
  game: Game;
  progress: Progress;
  persistence: Persistence;
  input: InputManager;
  action(action: UiAction): void;
  setting(name: keyof Settings, value: string | number | boolean): void;
  sound(sound: 'move' | 'confirm' | 'back' | 'unlock' | 'waveIntro' | 'bossIntro' | 'waveClear' | 'upgrade' | 'tick'): void;
}

type View = 'main' | 'modes' | 'hangar' | 'records' | 'settings';

const CONFIRM_LOCK = 0.45; // Fire and confirm share a button: a shot must not pick the next screen's choice.
const TOAST_TIME = 3.4;

const element = (className: string, parent: HTMLElement) => {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
};

export class Ui {
  private readonly root = document.createElement('div');
  private readonly hud: Hud;
  private readonly overlay: HTMLElement;
  private readonly toasts: HTMLElement;
  private boot: HTMLElement | undefined;
  private state: GameState | undefined;
  private view: View = 'main';
  private tab: RecordsTab = 'scores';
  private table: GameMode;
  private lock = 0;
  private repeat = 0;
  private direction = '';
  private readonly queue: [string, string][] = [];
  private toastTime = 0;
  private clearTime = 0;
  private tickTime = 0;
  private earnedBefore: string[];

  constructor(container: HTMLElement, private readonly host: UiHost) {
    this.root.id = 'ui';
    this.hud = new Hud(host.game);
    this.root.append(this.hud.root);
    this.overlay = element('overlay', this.root);
    this.toasts = element('toasts', this.root);
    this.toasts.setAttribute('role', 'status');
    this.toasts.setAttribute('aria-live', 'polite');
    container.append(this.root);
    this.table = host.game.mode;
    this.earnedBefore = [...host.progress.data.achievements];
    host.game.ship = host.progress.data.ship;
    host.game.weapon = host.progress.data.weapon;

    // Enter and Space are handled from InputManager; the browser's own button activation would fire them twice.
    this.root.addEventListener('keydown', (event) => { if (event.code === 'Enter' || event.code === 'Space') event.preventDefault(); });
    this.overlay.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (button) this.press(button);
    });
    this.overlay.addEventListener('mousemove', (event) => {
      // A menu opening under a resting pointer must not take the focus: Space could then press the wrong button.
      if (event.movementX === 0 && event.movementY === 0) return;
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (button && button !== document.activeElement && !(document.activeElement as HTMLElement | null)?.matches('select, [data-initial]')) {
        button.focus({ preventScroll: true });
        host.sound('move');
      }
    });
    this.overlay.addEventListener('focusin', (event) => this.preview(event.target as HTMLElement));
    // A selected letter is replaced by typing; without this, maxlength swallows the key.
    for (const type of ['focusin', 'click']) {
      this.overlay.addEventListener(type, (event) => {
        const target = event.target as HTMLInputElement;
        if (target.matches('[data-initial]')) target.select();
      });
    }
    this.overlay.addEventListener('input', (event) => this.edited(event.target as HTMLInputElement));
    this.overlay.addEventListener('change', (event) => {
      if ((event.target as HTMLElement).tagName === 'SELECT') this.edited(event.target as HTMLInputElement);
    });
  }

  get initials(): string {
    return [...this.overlay.querySelectorAll<HTMLInputElement>('[data-initial]')].map((input) => input.value).join('').padEnd(3, 'A');
  }

  get capturesEscape(): boolean { return this.view !== 'main'; }

  setState(state: GameState): void {
    // Only screens that arrive on their own, mid-fire, need it; a pause menu should answer at once.
    this.lock = state === 'UPGRADE' || state === 'GAME_OVER' || state === 'VICTORY' ? CONFIRM_LOCK : 0;
    const previous = this.state;
    this.state = state;
    this.view = 'main';
    if (state === 'WAVE_INTRO') {
      this.hud.reset();
      this.host.sound(this.host.game.wave.boss ? 'bossIntro' : 'waveIntro');
    } else if (state === 'WAVE_CLEAR') {
      this.clearTime = 0;
      this.host.sound('waveClear');
    }
    // Losing a life goes back and forth between these two: the screen is already right.
    if (state === 'PLAYER_DEATH' || (state === 'PLAYING' && previous === 'PLAYER_DEATH')) return;
    this.render();
  }

  update(dt: number, camera: THREE.Camera): void {
    if (useGamepad(this.host.input.usingGamepad)) {
      this.root.querySelectorAll<HTMLElement>('[data-keys]').forEach((node) => { node.innerHTML = keycaps(node.dataset.keys as Key); });
    }
    const playing = this.state === 'PLAYING' || this.state === 'PLAYER_DEATH';
    const shown = playing || this.state === 'PAUSED';
    if (this.hud.root.classList.contains('visible') !== shown) this.hud.root.classList.toggle('visible', shown);
    if (shown) {
      this.hud.update(playing ? dt : 0);
      this.hud.project(playing ? dt : 0, camera);
    }
    if (this.state === 'WAVE_CLEAR') this.countUp(dt);
    this.tickToasts(dt);
  }

  handle(event: SimEvent): void { this.hud.handle(event); }

  popup(popup: ScorePopup): void { this.hud.popup(popup); }

  toast(title: string, detail: string): void { this.queue.push([title, detail]); }

  setLoading(progress: number): void {
    if (progress < 1) {
      if (!this.boot) {
        this.boot = element('boot', this.root);
        this.boot.innerHTML = `<div class="wordmark">${LOGO}</div><div class="loading" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100"><i></i></div><p>Loading</p>`;
      }
      const bar = this.boot.querySelector<HTMLElement>('.loading')!;
      bar.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
      (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${Math.max(0, progress)})`;
    } else if (this.boot) {
      const boot = this.boot;
      this.boot = undefined;
      boot.classList.add('done');
      setTimeout(() => boot.remove(), 500);
    }
  }

  handleInput(dt: number): void {
    const { input } = this.host;
    this.lock = Math.max(0, this.lock - dt);
    if (this.boot) return;
    if (this.state === 'UPGRADE' && this.lock === 0) {
      for (let index = 0; index < SCORING.upgradeChoices; index += 1) {
        if (input.wasPressed(`Digit${index + 1}`)) this.overlay.querySelector<HTMLButtonElement>(`[data-act="upgrade-${index}"]`)?.click();
      }
    }
    const active = document.activeElement as HTMLElement | null;
    const typing = active?.matches('[data-initial]') ?? false;
    const down = (code: string, letter: string) => input.wasPressed(code) || (!typing && input.wasPressed(letter));
    let x = Number(down('ArrowRight', 'KeyD')) - Number(down('ArrowLeft', 'KeyA'));
    let y = Number(down('ArrowDown', 'KeyS')) - Number(down('ArrowUp', 'KeyW'));
    const horizontal = Math.abs(input.gamepadX) > Math.abs(input.gamepadY);
    const stick = Math.max(Math.abs(input.gamepadX), Math.abs(input.gamepadY)) > 0.5
      ? (horizontal ? `x${Math.sign(input.gamepadX)}` : `y${Math.sign(input.gamepadY)}`) : '';
    this.repeat -= dt;
    if (stick && (stick !== this.direction || this.repeat <= 0)) {
      this.repeat = stick !== this.direction ? INPUT.gamepadRepeatDelay : INPUT.gamepadRepeatInterval;
      if (horizontal) x = Math.sign(input.gamepadX);
      else y = Math.sign(input.gamepadY);
    }
    this.direction = stick;

    if (!this.overlay.querySelector('button')) return;
    if (typing) {
      if (y) this.cycleInitial(active as HTMLInputElement, -y);
      if (x) this.move(x);
    } else if (x && active instanceof HTMLInputElement && active.type === 'range') {
      active.value = String(Number(active.value) + x * Number(active.step));
      this.edited(active);
      this.host.sound('move');
    } else if (x && active instanceof HTMLSelectElement) {
      this.cycle(active, x);
    } else if (x) this.move(x);
    else if (y) this.moveRow(y);

    const confirm = input.wasPressed('Enter') || input.wasPressed('NumpadEnter') || input.gamepadConfirm || (!typing && input.wasPressed('Space'));
    if (confirm && this.lock === 0) {
      if (typing) this.move(1);
      else if (active instanceof HTMLSelectElement) this.cycle(active, 1);
      else if (active && this.overlay.contains(active)) active.click();
      else this.move(1);
    }
    if (input.wasPressed('Escape') || input.wasPressed('Backspace') || input.gamepadBack) this.back();
  }

  // ---- Screens

  private render(focus?: string): void {
    const { game, progress, persistence } = this.host;
    const state = this.state;
    let html = '';
    let screen = '';
    if (this.view === 'modes') [screen, html] = ['side', modesScreen(game.mode, progress.data)];
    else if (this.view === 'hangar') [screen, html] = ['side', hangarScreen(progress.data)];
    else if (this.view === 'records') [screen, html] = ['side', recordsScreen(this.tab, this.table, persistence.scores, progress.data)];
    else if (this.view === 'settings') [screen, html] = [state === 'PAUSED' ? 'pause' : 'side', settingsScreen(persistence.settings)];
    else if (state === 'TITLE') [screen, html] = ['side', titleScreen(game.mode, progress.data)];
    else if (state === 'PAUSED') [screen, html] = ['pause', pauseScreen(game)];
    else if (state === 'WAVE_INTRO') [screen, html] = ['intro', introScreen(game)];
    else if (state === 'WAVE_CLEAR') [screen, html] = ['clear', clearScreen(game)];
    else if (state === 'UPGRADE') [screen, html] = ['dim', upgradeScreen(game)];
    else if (state === 'GAME_OVER' || state === 'VICTORY') {
      const earned = progress.data.achievements.filter((id) => !this.earnedBefore.includes(id));
      [screen, html] = ['dim', endScreen(game, state === 'VICTORY', persistence.qualifies(game.mode, game.scoring.score), earned)];
    }
    this.overlay.dataset.screen = screen;
    this.overlay.innerHTML = html;
    // In order of preference; one combined selector would just take whichever comes first in the page.
    const target = [focus, '[data-initial]', '.primary', '[aria-pressed="true"]', '.card', 'button, input, select']
      .map((selector) => selector && this.overlay.querySelector<HTMLElement>(selector))
      .find(Boolean) as HTMLElement | undefined;
    target?.focus();
  }

  private open(view: View): void {
    this.view = view;
    if (view === 'records') [this.tab, this.table] = ['scores', this.host.game.mode];
    this.render();
  }

  private back(): void {
    if (this.view === 'main') return;
    const from = this.view;
    this.view = 'main';
    this.host.sound('back');
    this.render(`[data-go="${from}"]`);
  }

  private press(button: HTMLButtonElement): void {
    const { game, progress } = this.host;
    const { act, go, mode, ship, weapon, tab, table, id } = button.dataset;
    const locked = button.getAttribute('aria-disabled') === 'true';
    if (locked) {
      this.host.sound('back');
      return;
    }
    if (button.dataset.back !== undefined) {
      this.back();
      return;
    }
    this.host.sound(act?.startsWith('upgrade-') ? 'upgrade' : 'confirm');
    if (act) {
      if (act === 'play' || act === 'continue' || act === 'restart') this.earnedBefore = [...progress.data.achievements];
      this.host.action(act as UiAction);
    } else if (go) this.open(go as View);
    else if (mode) {
      game.mode = mode as GameMode;
      this.view = 'main';
      this.render('[data-go="modes"]');
    } else {
      if (ship) progress.data.ship = game.ship = ship as ShipId;
      if (weapon) progress.data.weapon = game.weapon = weapon as WeaponId;
      if (ship || weapon) progress.save();
      if (tab) this.tab = tab as RecordsTab;
      if (table) this.table = table as GameMode;
      this.render(`[data-id="${id}"]`);
    }
  }

  /** In the hangar the description follows the cursor, so ships can be compared before choosing. */
  private preview(target: HTMLElement): void {
    for (const panel of this.overlay.querySelectorAll<HTMLElement>('[data-detail]')) {
      const kind = panel.dataset.detail as 'ship' | 'weapon';
      const id = target.dataset[kind] ?? this.host.progress.data[kind];
      if (panel.dataset.shown === id) continue;
      panel.dataset.shown = id;
      const unlocks: Record<string, unknown> = kind === 'ship' ? SHIP_UNLOCKS : WEAPON_UNLOCKS;
      if (id in unlocks) panel.innerHTML = hangarDetail(kind, id, this.host.progress.data);
    }
  }

  private edited(control: HTMLInputElement): void {
    if (control.dataset.initial !== undefined) {
      const letter = control.value.toUpperCase().replace(/[^A-Z]/g, '').slice(-1);
      control.value = letter || 'A';
      if (letter) this.move(1);
      return;
    }
    const name = control.dataset.setting as keyof Settings | undefined;
    if (!name) return;
    const value = control.type === 'checkbox' ? control.checked : control.type === 'range' ? Number(control.value) : control.value;
    const output = control.parentElement!.querySelector('output');
    if (output) output.textContent = `${value}${name === 'uiScale' ? '%' : ''}`;
    this.host.setting(name, value);
  }

  // ---- Focus

  private controls(): HTMLElement[] {
    return [...this.overlay.querySelectorAll<HTMLElement>('button, input, select')];
  }

  private focus(target: HTMLElement | undefined): void {
    if (!target) return;
    target.focus();
    this.host.sound('move');
  }

  private move(step: number): void {
    const controls = this.controls();
    const at = controls.indexOf(document.activeElement as HTMLElement);
    this.focus(controls[at < 0 ? 0 : (at + step + controls.length) % controls.length]);
  }

  /** Up and down jump between rows (tiles and tabs sit side by side), keeping the closest column. */
  private moveRow(step: number): void {
    const controls = this.controls();
    const current = document.activeElement as HTMLElement;
    if (!controls.includes(current)) return this.move(step);
    const from = current.getBoundingClientRect();
    const rects = controls.map((node) => ({ node, rect: node.getBoundingClientRect() }));
    let candidates = rects.filter(({ rect }) => (step > 0 ? rect.top >= from.bottom - 2 : rect.bottom <= from.top + 2));
    if (!candidates.length) candidates = rects.filter(({ rect }) => (step > 0 ? rect.bottom <= from.top + 2 : rect.top >= from.bottom - 2)); // wrap
    if (!candidates.length) return this.move(step);
    const wrapped = step > 0 ? candidates[0]!.rect.top < from.top : candidates[0]!.rect.top > from.top;
    const downwards = step > 0;
    const edge = (downwards ? Math.min : Math.max)(...candidates.map(({ rect }) => rect.top));
    const row = candidates.filter(({ rect }) => Math.abs(rect.top - edge) < 4);
    const distance = (rect: DOMRect) => Math.abs(rect.left - from.left);
    row.sort((a, b) => distance(a.rect) - distance(b.rect));
    this.focus(((wrapped && row.find(({ node }) => node.matches('[aria-pressed="true"]'))) || row[0])!.node);
  }

  private cycle(select: HTMLSelectElement, step: number): void {
    select.selectedIndex = (select.selectedIndex + step + select.options.length) % select.options.length;
    this.edited(select as unknown as HTMLInputElement);
    this.host.sound('move');
  }

  private cycleInitial(input: HTMLInputElement, step: number): void {
    const code = (input.value.toUpperCase().charCodeAt(0) || 65) - 65;
    input.value = String.fromCharCode(65 + (code + step + 26) % 26);
    input.select();
    this.host.sound('move');
  }

  // ---- Animated bits

  private countUp(dt: number): void {
    const values = this.overlay.querySelectorAll<HTMLElement>('[data-count]');
    if (!values.length) return;
    this.clearTime += dt;
    this.tickTime -= dt;
    const amounts = clearRows(this.host.game).map(([, amount]) => amount);
    let total = 0;
    let changed = false;
    values.forEach((node, index) => {
      const share = still() ? 1 : Math.max(0, Math.min(1, (this.clearTime - 0.2 - index * 0.25) / 0.45));
      const shown = index < amounts.length ? Math.round(amounts[index]! * share) : total;
      total += index < amounts.length ? shown : 0;
      const text = `+${num(shown)}`;
      if (node.textContent !== text) {
        node.textContent = text;
        changed = true;
      }
    });
    if (changed && this.tickTime <= 0) {
      this.host.sound('tick');
      this.tickTime = 0.07;
    }
  }

  private tickToasts(dt: number): void {
    if (this.toastTime > 0) {
      this.toastTime -= dt;
      if (this.toastTime <= 0.3) this.toasts.firstElementChild?.classList.add('leaving');
      return;
    }
    if (this.toasts.firstChild) this.toasts.replaceChildren();
    const next = this.queue.shift();
    if (!next) return;
    this.toasts.innerHTML = `<div class="toast"><b>${escapeHtml(next[0])}</b><span>${escapeHtml(next[1])}</span></div>`;
    this.toastTime = TOAST_TIME;
    this.host.sound('unlock');
  }
}
