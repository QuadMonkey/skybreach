import type { Camera } from 'three';
import { Vector3 } from 'three';
import { PLAYER, TOTAL_WAVES, WAVES_PER_ARENA, WORLD } from '../config';
import type { Game } from '../game';
import type { SimEvent } from '../sim/events';
import type { ScorePopup } from '../sim/scoring';
import { UPGRADE_TEXT } from '../sim/upgrades';
import { campaignWave } from '../sim/waves';
import { ICONS, SHIP_ICONS, UPGRADE_ICONS } from './icons';
import { keys, num } from './screens';

const POPUPS = 24;
const POPUP_LIFE = 0.8;
const SHIP_HALF = 1.6; // metres either side of the ship's centre

const gauge = (id: string, icon: string, label: string, key: string) =>
  `<div class="gauge" data-el="${id}"><div class="head">${icon}<b>${label}</b>${key}</div><div class="meter"><i></i></div><div class="state"></div></div>`;

export const still = () => document.body.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Hud {
  readonly root = document.createElement('div');
  private readonly el: Record<string, HTMLElement> = {};
  private readonly cache = new Map<string, unknown>();
  private readonly popups: { node: HTMLElement; x: number; z: number; age: number }[] = [];
  private nextPopup = 0;
  private readonly point = new Vector3();
  private shownScore = 0;
  private noticeTime = 0;
  private lag: number[] = [];
  private lives = 0;

  constructor(private readonly game: Game) {
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="edge" data-el="edge"></div>
      <div class="plate top-left">
        <div class="score" data-el="score" aria-label="Score">0</div>
        <div class="combo" data-el="combo"><b data-el="chain">×1</b><span>combo</span><div class="meter"><i data-el="chainTime"></i></div></div>
      </div>
      <div class="plate top-right">
        <div class="wave" data-el="wave"></div><div class="place" data-el="place"></div>
        <div class="waves" data-el="waves" aria-hidden="true"></div>
      </div>
      <div class="top-centre">
        <div class="plate boss" data-el="boss" hidden><h2 data-el="bossName"></h2><div class="segments" data-el="segments"></div></div>
        <div class="notice" data-el="notice" role="status" aria-live="polite"></div>
      </div>
      <div class="plate bottom-left" data-el="vitalsPlate">
        <div class="vitals">
          <div class="lives" data-el="lives"></div>
          <b class="gained" data-el="gained" role="status"></b>
          ${gauge('shield', ICONS.shield, 'Shield', '')}
        </div>
        <ul class="upgrades" data-el="upgrades"></ul>
      </div>
      <div class="plate bottom-right" data-el="gaugesPlate">
        ${gauge('charge', ICONS.charge, 'Lance', keys('fire'))}
        ${gauge('dash', ICONS.dash, 'Dash', keys('dash'))}
        ${gauge('missile', ICONS.missile, 'Missiles', keys('missile'))}
        ${gauge('rapid', ICONS.rapid, 'Rapid fire', keys('rapid'))}
      </div>
      <div class="popups" aria-hidden="true" data-el="popups"></div>`;
    this.root.querySelectorAll<HTMLElement>('[data-el]').forEach((node) => { this.el[node.dataset.el!] = node; });
    for (let index = 0; index < POPUPS; index += 1) {
      const node = document.createElement('div');
      node.className = 'popup';
      this.el.popups!.append(node);
      this.popups.push({ node, x: 0, z: 0, age: POPUP_LIFE });
    }
  }

  /** True when the value differs from the last one, so the DOM is only touched on change. */
  private changed(key: string, value: unknown): boolean {
    if (this.cache.get(key) === value) return false;
    this.cache.set(key, value);
    return true;
  }

  private text(id: string, value: string): void {
    if (this.changed(id, value)) this.el[id]!.textContent = value;
  }

  private gauge(id: string, fill: number, state: string, ready: boolean): void {
    const node = this.el[id]!;
    const step = Math.round(Math.max(0, Math.min(1, fill)) * 100) / 100;
    if (this.changed(`${id}.fill`, step)) node.querySelector<HTMLElement>('.meter i')!.style.transform = `scaleX(${step})`;
    if (this.changed(`${id}.state`, state)) node.querySelector('.state')!.textContent = state;
    if (this.changed(`${id}.ready`, ready)) node.classList.toggle('ready', ready);
  }

  /** A new run or wave: forget the previous numbers. */
  reset(): void {
    this.shownScore = this.game.scoring.score;
    this.lag = [];
    this.lives = this.game.wave.player.lives;
    this.noticeTime = 0;
    for (const animation of this.el.gained!.getAnimations()) animation.cancel();
    this.el.notice!.className = 'notice';
    this.el.notice!.textContent = '';
    for (const popup of this.popups) {
      popup.age = POPUP_LIFE;
      popup.node.style.opacity = '0';
    }
  }

  update(dt: number): void {
    const { game } = this;
    const { player, boss, wave } = game.wave;
    const scoring = game.scoring;

    this.shownScore += (scoring.score - this.shownScore) * (dt ? Math.min(1, dt * 12) : 1);
    if (Math.abs(scoring.score - this.shownScore) < 1) this.shownScore = scoring.score;
    this.text('score', num(this.shownScore));

    if (this.changed('chain', scoring.chain)) {
      this.el.chain!.textContent = `×${scoring.chain}`;
      this.el.combo!.classList.toggle('live', scoring.chain > 1);
    }
    const chainTime = Math.round(scoring.chainTime * 100) / 100;
    if (this.changed('chainTime', chainTime)) {
      this.el.chainTime!.style.transform = `scaleX(${chainTime})`;
    }

    if (this.changed('waveKey', `${game.mode} ${wave}`)) this.drawProgress();

    if (player.lives > this.lives) {
      this.el.gained!.textContent = '+1 life';
      this.el.gained!.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], 3000);
    }
    this.lives = player.lives;
    if (this.changed('lives', `${game.ship} ${player.lives}`)) {
      this.el.lives!.innerHTML = `${SHIP_ICONS[game.ship]}<b>${Math.max(0, player.lives)}</b><span>${player.lives === 1 ? 'life' : 'lives'}</span>`;
      this.el.lives!.classList.toggle('last', player.lives <= 1);
    }

    this.gauge('shield', player.shield ? 1 : 1 - player.shieldTimer / player.shieldRecharge,
      player.shield ? 'Up' : `Down, back in ${Math.max(1, Math.ceil(player.shieldTimer))} s`, player.shield);
    this.gauge('dash', 1 - player.dashCooldown / player.dashCooldownDuration, player.dashCooldown > 0 ? 'Wait' : 'Ready', player.dashCooldown <= 0);

    const capacity = player.missileCapacity;
    if (this.changed('capacity', capacity)) this.el.missile!.style.setProperty('--notches', String(capacity));
    this.gauge('missile', player.missiles / capacity, player.missiles ? `${player.missiles} left` : 'Empty', player.missiles > 0);

    if (player.overdriveActive) this.gauge('rapid', 1 - player.overdriveElapsed / PLAYER.overdriveDuration, 'Firing', true);
    else {
      const cooling = player.overdriveCooldown > 0;
      this.gauge('rapid', cooling ? 1 - player.overdriveCooldown / player.overdriveCooldownDuration : 1,
        cooling ? `${Math.ceil(player.overdriveCooldown)} s` : 'Ready', !cooling);
    }

    const lance = game.weapon === 'lance';
    if (this.changed('lance', lance)) this.el.charge!.hidden = !lance;
    if (lance) this.gauge('charge', player.charge, player.charge >= 1 ? 'Full: let go' : player.charge > 0 ? 'Charging' : 'Hold', player.charge >= 1);

    if (this.changed('upgrades', game.upgrades.join())) {
      this.el.upgrades!.innerHTML = game.upgrades.map((id) => `<li title="${UPGRADE_TEXT[id].name}" aria-label="${UPGRADE_TEXT[id].name}">${UPGRADE_ICONS[id]}</li>`).join('');
    }

    if (this.changed('bossSim', boss)) {
      this.el.boss!.hidden = !boss;
      for (const key of this.cache.keys()) if (/^(hp|lag|now)\d/.test(key)) this.cache.delete(key); // the new bars are fresh elements
      this.lag = boss ? boss.hp.map((hp) => hp / boss.maxHp) : [];
      if (boss) {
        this.el.bossName!.textContent = boss.design.name;
        this.el.segments!.innerHTML = boss.hp.map(() => '<div><s></s><i></i></div>').join('');
      }
    }
    if (boss) {
      boss.hp.forEach((hp, index) => {
        const health = Math.round(hp / boss.maxHp * 200) / 200;
        // The pale bar behind drains slowly, so the size of each hit can be read.
        this.lag[index] = Math.max(health, (this.lag[index] ?? health) - dt * 0.35);
        const lag = Math.round(this.lag[index]! * 200) / 200;
        const segment = this.el.segments!.children[index] as HTMLElement;
        if (this.changed(`hp${index}`, health)) (segment.lastElementChild as HTMLElement).style.transform = `scaleX(${health})`;
        if (this.changed(`lag${index}`, lag)) (segment.firstElementChild as HTMLElement).style.transform = `scaleX(${lag})`;
        if (this.changed(`now${index}`, index === boss.phase)) segment.classList.toggle('now', index === boss.phase);
      });
    }

    if (this.noticeTime > 0) {
      this.noticeTime -= dt;
      if (this.noticeTime <= 0) {
        this.el.notice!.className = 'notice';
        this.el.notice!.textContent = '';
      }
    }
  }

  private drawProgress(): void {
    const { game } = this;
    const wave = game.wave.wave;
    const bossRush = game.mode === 'BossRush';
    const count = bossRush ? TOTAL_WAVES / WAVES_PER_ARENA : TOTAL_WAVES;
    const current = bossRush ? wave / WAVES_PER_ARENA : campaignWave(wave);
    this.el.wave!.textContent = bossRush ? `Boss ${current} of ${count}` : game.mode === 'Endless' ? `Wave ${wave}` : `Wave ${wave} of ${count}`;
    this.el.place!.textContent = game.arenaName;
    this.el.waves!.innerHTML = Array.from({ length: count }, (_, index) => {
      const boss = bossRush || (index + 1) % WAVES_PER_ARENA === 0;
      return `<i class="${index + 1 < current ? 'done' : index + 1 === current ? 'now' : ''}${boss ? ' bar' : ''}"></i>`;
    }).join('');
  }

  private notice(message: string, kind: 'danger' | 'good', seconds: number): void {
    const node = this.el.notice!;
    // A warning is never replaced by good news.
    if (kind === 'good' && this.noticeTime > 0 && node.classList.contains('danger')) return;
    node.className = `notice show ${kind}`;
    if (node.textContent !== message) node.innerHTML = `${kind === 'danger' ? ICONS.warning : ICONS.check}<span>${message}</span>`;
    this.noticeTime = seconds;
  }

  private flash(): void {
    const calm = still();
    this.el.edge!.animate([{ opacity: calm ? 0.45 : 1 }, { opacity: calm ? 0.45 : 0.8, offset: 0.3 }, { opacity: 0 }], { duration: calm ? 500 : 650, easing: 'ease-out' });
  }

  handle(event: SimEvent): void {
    switch (event.type) {
      case 'shieldBreak': this.flash(); this.notice('Shield down', 'danger', 1.6); break;
      case 'playerDeath': this.flash(); this.notice('Ship destroyed', 'danger', 1.7); break;
      case 'shieldReady': this.notice('Shield up', 'good', 1.2); break;
      case 'overdriveReady': this.notice('Rapid fire ready', 'good', 1.2); break;
      case 'pickup': this.notice({ shield: 'Picked up: shield', missile: 'Picked up: 2 missiles', overdrive: 'Picked up: rapid fire' }[event.kind], 'good', 1.8); break;
      case 'beamWarning': this.notice('Beam coming', 'danger', event.duration); break;
      case 'beamStart': this.notice('Beam: dash or take cover', 'danger', event.duration); break;
      case 'laneWarning': this.notice(event.fire ? 'Fire strike: leave the lane' : 'Lightning: leave the lane', 'danger', event.duration); break;
      case 'snipeWarning': this.notice('Sniper aiming at you', 'danger', event.duration); break;
      case 'bossPhase': this.notice('Weak point broken. It is changing attack', 'good', 2.2); break;
      default: break;
    }
  }

  popup({ x, z, amount, chain }: ScorePopup): void {
    const popup = this.popups[this.nextPopup = (this.nextPopup + 1) % POPUPS]!;
    popup.x = x;
    popup.z = z;
    popup.age = 0;
    popup.node.textContent = num(amount);
    popup.node.classList.toggle('big', chain >= 4 || amount >= 500);
  }

  /** A bottom cluster fades while the ship is underneath it. */
  private uncover(camera: Camera): void {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    const x = this.game.wave.player.x;
    const screen = (worldX: number) => (this.point.set(worldX, WORLD.planeY, WORLD.playerZ).project(camera).x + 1) / 2 * width;
    const left = screen(x - SHIP_HALF);
    const right = screen(x + SHIP_HALF);
    const top = (1 - this.point.y) / 2 * height - (right - left) / 2;
    for (const id of ['vitalsPlate', 'gaugesPlate']) {
      const node = this.el[id]!;
      const under = right > node.offsetLeft && left < node.offsetLeft + node.offsetWidth && top + right - left > node.offsetTop;
      if (this.changed(`${id}.under`, under)) node.classList.toggle('under', under);
    }
  }

  /** Everything that depends on where the camera puts things on screen. */
  project(dt: number, camera: Camera): void {
    this.uncover(camera);
    const rise = still() ? 0 : 36;
    for (const popup of this.popups) {
      if (popup.age >= POPUP_LIFE) continue;
      popup.age += dt;
      this.point.set(popup.x, WORLD.planeY, popup.z).project(camera);
      const x = (this.point.x + 1) / 2 * this.root.clientWidth;
      const y = (1 - this.point.y) / 2 * this.root.clientHeight - rise * popup.age / POPUP_LIFE;
      popup.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      popup.node.style.opacity = popup.age >= POPUP_LIFE ? '0' : String(Math.min(1, (POPUP_LIFE - popup.age) * 4).toFixed(2));
    }
  }
}
