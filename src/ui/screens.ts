import logo from '../assets/logo/logo.svg';
import { ARENAS, ARENA_COUNT, FLOW, TOTAL_WAVES, WAVES_PER_ARENA, type GameMode, type ShipId } from '../config';
import type { Game } from '../game';
import { ACHIEVEMENTS, MODE_UNLOCKS, SHIP_UNLOCKS, WEAPON_UNLOCKS, type ProgressData } from '../progress';
import type { WeaponId } from '../sim/events';
import { UPGRADE_TEXT } from '../sim/upgrades';
import { campaignWave, waveDesign } from '../sim/waves';
import type { ScoreTable, Settings } from '../storage';
import { ICONS, SHIP_ICONS, UPGRADE_ICONS, WEAPON_ICONS } from './icons';
import { MODE_TEXT, SHIP_TEXT, WEAPON_TEXT, shipStats, weaponStats } from './text';

export const LOGO = `<h1><img src="${logo}" alt="Skybreach"></h1>`;

export type Key = 'move' | 'fire' | 'dash' | 'missile' | 'rapid' | 'pause' | 'ok' | 'back';
/** [keyboard, gamepad] */
const KEYS: Record<Key, [string[], string]> = {
  move: [['A', 'D'], 'Stick'],
  fire: [['Space'], 'A'],
  dash: [['Shift'], 'B'],
  missile: [['E'], 'X'],
  rapid: [['Q'], 'Y'],
  pause: [['Esc'], 'Start'],
  ok: [['Enter'], 'A'],
  back: [['Esc'], 'B'],
};

let gamepad = false;
export const keycaps = (name: Key) => (gamepad ? [KEYS[name][1]] : KEYS[name][0]).map((label) => `<kbd class="${gamepad ? 'pad' : ''}">${label}</kbd>`).join('');
export const keys = (name: Key) => `<span class="keys" data-keys="${name}">${keycaps(name)}</span>`;
export function useGamepad(value: boolean): boolean {
  if (value === gamepad) return false;
  gamepad = value;
  return true;
}

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
export const num = (value: number) => Math.round(value).toLocaleString('en-US');
export const placeOf = (wave: number) => ARENAS[Math.floor((campaignWave(wave) - 1) / WAVES_PER_ARENA)]!.name;

/** `go` moves between menu pages; `act` is sent to the game. */
const button = (label: string, data: string, className = '', detail = '') =>
  `<button class="item ${className}" ${data}><span>${label}</span>${detail ? `<small>${detail}</small>` : ''}</button>`;
const act = (label: string, action: string, className = '', detail = '') => button(label, `data-act="${action}"`, className, detail);
const go = (label: string, view: string, className = '', detail = '') => button(label, `data-go="${view}"`, className, detail);
const back = `<nav class="foot">${button('Back', 'data-back', 'back')}</nav>`;
const hintLine = (content: string) => `<p class="keyline">${content}</p>`;

const sheet = (title: string, body: string, className = '') => `<section class="sheet ${className}" aria-label="${title}"><h2>${title}</h2>${body}</section>`;

export function titleScreen(mode: GameMode, data: ProgressData): string {
  const campaign = mode !== 'Endless' && mode !== 'BossRush';
  const resume = campaign && data.arena > 0
    ? act('Continue', 'continue', '', `From ${ARENAS[data.arena]!.name}, wave ${data.arena * WAVES_PER_ARENA + 1}`)
    : '';
  return `<div class="column title">
    <header class="wordmark">${LOGO}<p>Stop the alien fleet before it lands.</p></header>
    <nav>
      ${act('Play', 'play', 'primary')}
      ${resume}
      ${go(`Mode: ${MODE_TEXT[mode].name}`, 'modes', '', MODE_TEXT[mode].detail)}
      ${go('Hangar', 'hangar', '', `${SHIP_UNLOCKS[data.ship].name} with ${WEAPON_TEXT[data.weapon].name}`)}
      ${go('Records', 'records')}
      ${go('Settings', 'settings')}
    </nav>
    <ul class="essentials"><li>${keys('move')}Move</li><li>${keys('fire')}Shoot</li><li>${keys('dash')}Dash</li></ul>
  </div>`;
}

export function modesScreen(current: GameMode, data: ProgressData): string {
  const items = (Object.keys(MODE_TEXT) as GameMode[]).map((mode) => {
    const unlock = MODE_UNLOCKS[mode];
    const locked = unlock && !unlock.open(data);
    const { name, detail } = MODE_TEXT[mode];
    return button(
      `${name}${locked ? ICONS.lock : mode === current ? ICONS.check : ''}`,
      `data-mode="${mode}" data-id="${mode}" aria-pressed="${mode === current}" ${locked ? 'aria-disabled="true"' : ''}`,
      'choice', locked ? `Locked. ${unlock.how}` : detail,
    );
  }).join('');
  return `<div class="column">${sheet('Mode', `<nav>${items}</nav>${back}`)}</div>`;
}

const bars = (stats: [string, number][]) =>
  `<dl class="bars">${stats.map(([label, value]) => `<dt>${label}</dt><dd role="img" aria-label="${Math.round(value * 10)} out of 10"><i style="transform:scaleX(${value.toFixed(3)})"></i></dd>`).join('')}</dl>`;

export function hangarDetail(kind: 'ship' | 'weapon', id: string, data: ProgressData): string {
  const unlock = kind === 'ship' ? SHIP_UNLOCKS[id as ShipId] : WEAPON_UNLOCKS[id as WeaponId];
  const detail = kind === 'ship' ? SHIP_TEXT[id as ShipId] : WEAPON_TEXT[id as WeaponId].detail;
  const lock = unlock.open(data) ? '' : `<p class="locked">${ICONS.lock}Locked. ${unlock.how}</p>`;
  return `<p>${detail}</p>${lock}${bars(kind === 'ship' ? shipStats(id as ShipId) : weaponStats(id as WeaponId))}`;
}

export function hangarScreen(data: ProgressData): string {
  const group = (kind: 'ship' | 'weapon', title: string) => {
    const unlocks = kind === 'ship' ? SHIP_UNLOCKS : WEAPON_UNLOCKS;
    const icons: Record<string, string> = kind === 'ship' ? SHIP_ICONS : WEAPON_ICONS;
    const chosen = data[kind];
    const tiles = Object.entries(unlocks).map(([id, unlock]) => {
      const open = unlock.open(data);
      return `<button class="tile" data-${kind}="${id}" data-id="${id}" aria-pressed="${id === chosen}" ${open ? '' : 'aria-disabled="true"'} aria-label="${unlock.name}${open ? '' : `, locked: ${unlock.how}`}">${open ? icons[id] : ICONS.lock}<span>${unlock.name}</span></button>`;
    }).join('');
    return `<h3>${title}</h3><div class="tiles">${tiles}</div><div class="detail" data-detail="${kind}">${hangarDetail(kind, chosen, data)}</div>`;
  };
  return `<div class="column">${sheet('Hangar', `${group('ship', 'Ship')}${group('weapon', 'Weapon')}${back}`, 'hangar')}</div>`;
}

export type RecordsTab = 'scores' | 'stats' | 'awards';

export function recordsScreen(tab: RecordsTab, mode: GameMode, scores: ScoreTable, data: ProgressData): string {
  const tabs = ([['scores', 'High scores'], ['stats', 'Lifetime'], ['awards', 'Achievements']] as const)
    .map(([id, label]) => `<button class="tab" data-tab="${id}" data-id="${id}" aria-pressed="${id === tab}">${label}</button>`).join('');
  let body = '';
  if (tab === 'scores') {
    const modes = (Object.keys(MODE_TEXT) as GameMode[])
      .map((id) => `<button class="tab small" data-table="${id}" data-id="${id}" aria-pressed="${id === mode}">${MODE_TEXT[id].name}</button>`).join('');
    const rows = Array.from({ length: FLOW.scoresPerMode }, (_, index) => {
      const entry = scores[mode][index];
      return `<tr class="${entry ? '' : 'empty'}"><td>${index + 1}</td><th scope="row">${entry ? escapeHtml(entry.initials) : '---'}</th><td class="points">${entry ? num(entry.score) : ''}</td><td>${entry ? `wave ${entry.wave}` : ''}</td></tr>`;
    }).join('');
    body = `<div class="tabs">${modes}</div><table class="scores"><tbody>${rows}</tbody></table>`;
  } else if (tab === 'stats') {
    const s = data.stats;
    const rows: [string, string][] = [
      ['Games played', num(s.runs)], ['Campaigns finished', num(s.victories)], ['Furthest wave', num(s.bestWave)], ['Best combo', `×${s.bestChain}`],
      ['Aliens destroyed', num(s.kills)], ['Shots fired', num(s.shots)], ['Accuracy', s.shots ? `${Math.min(100, Math.round(s.hits / s.shots * 100))}%` : '—'],
      ['Dashes', num(s.dashes)], ['Ships lost', num(s.deaths)], ['Time in battle', `${Math.floor(s.seconds / 3600)} h ${Math.floor(s.seconds / 60) % 60} min`],
    ];
    body = `<dl class="stats">${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl>`;
  } else {
    const got = ACHIEVEMENTS.filter((a) => data.achievements.includes(a.id)).length;
    body = `<p class="muted">${got} of ${ACHIEVEMENTS.length} earned</p><ul class="awards">${ACHIEVEMENTS.map((a) => {
      const earned = data.achievements.includes(a.id);
      return `<li class="${earned ? 'earned' : ''}">${earned ? ICONS.check : ICONS.lock}<b>${a.name}</b><span>${a.how}</span></li>`;
    }).join('')}</ul>`;
  }
  return `<div class="column wide">${sheet('Records', `<div class="tabs">${tabs}</div><div class="scroll">${body}</div>${back}`)}</div>`;
}

export function settingsScreen(settings: Settings): string {
  const range = (label: string, name: keyof Settings, min = 0, max = 100, step = 5, unit = '') =>
    `<label class="row"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${settings[name]}" data-setting="${name}"><output>${settings[name]}${unit}</output></label>`;
  const select = (label: string, name: keyof Settings, options: [string, string][]) =>
    `<label class="row"><span>${label}</span><select data-setting="${name}">${options.map(([value, text]) => `<option value="${value}" ${value === settings[name] ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
  return `<div class="column">${sheet('Settings', `<div class="scroll">
    <h3>Sound</h3>
    ${range('Everything', 'masterVolume')}${range('Music', 'musicVolume')}${range('Sound effects', 'sfxVolume')}${range('Menu sounds', 'uiVolume')}
    <h3>Picture</h3>
    ${select('Graphics', 'quality', [['High', 'High'], ['Medium', 'Medium (faster)'], ['Low', 'Low (fastest)']])}
    ${select('Colour-blind mode', 'colorPreset', [['Default', 'Off'], ['Deuteranopia', 'Red-green (deutan)'], ['Protanopia', 'Red-green (protan)'], ['Tritanopia', 'Blue-yellow']])}
    ${range('Text size', 'uiScale', 80, 150, 10, '%')}
    <label class="row"><span>Less shake and motion</span><input type="checkbox" data-setting="reduceMotion" ${settings.reduceMotion ? 'checked' : ''}></label>
    <nav>${act('Full screen', 'fullscreen', '', 'F also works')}</nav>
  </div>${back}`, 'settings')}</div>`;
}

const controlList = () => `<ul class="controls">
  <li>${keys('move')}Move</li><li>${keys('fire')}Shoot (Lance: hold, then let go)</li><li>${keys('dash')}Dash</li>
  <li>${keys('missile')}Missile</li><li>${keys('rapid')}Rapid fire</li><li>${keys('pause')}Pause</li></ul>`;

export function pauseScreen(game: Game): string {
  const upgrades = game.upgrades.map((id) => `<li>${UPGRADE_ICONS[id]}<b>${UPGRADE_TEXT[id].name}</b></li>`).join('');
  return `<div class="column">${sheet('Paused', `
    <p class="muted">Wave ${game.wave.wave}, ${game.arenaName}</p>
    <nav>${act('Resume', 'resume', 'primary')}${go('Settings', 'settings')}${act('Start again', 'restart')}${act('Quit to main menu', 'title')}</nav>
    ${upgrades ? `<h3>Your upgrades</h3><ul class="owned">${upgrades}</ul>` : ''}
    <h3>Controls</h3>${controlList()}`)}</div>`;
}

export function introScreen(game: Game): string {
  const wave = game.wave.wave;
  const boss = game.wave.boss?.design;
  const skip = hintLine('Press any key to skip');
  if (boss) {
    return `<div class="boss-intro"><p class="over">Wave ${wave} · ${game.arenaName}</p><h2>${boss.name}</h2><p class="help">${boss.hint}</p>${skip}</div>`;
  }
  const hint = waveDesign(wave).hint;
  const help = hint ? `<p class="help">${hint}</p>`
    : wave === 1 ? `<p class="help">Aliens are invading Earth. You are the last ship in their way.</p><ul class="essentials">${(['move', 'fire', 'dash', 'missile', 'rapid'] as const).map((key, i) => `<li>${keys(key)}${['Move', 'Shoot', 'Dash', 'Missile', 'Rapid fire'][i]}</li>`).join('')}</ul>` : '';
  return `<div class="wave-intro"><h2>Wave ${wave}</h2><p class="place">${game.arenaName}</p>${help}${skip}</div>`;
}

export function clearRows(game: Game): [string, number][] {
  const s = game.scoring;
  const accuracy = s.waveShots ? Math.min(100, Math.round(s.waveHits / s.waveShots * 100)) : 0;
  const rows: [string, number][] = [[`Accuracy ${accuracy}%`, s.lastAccuracyBonus], ['Bunkers standing', s.lastBunkerBonus]];
  if (s.lastTowerBonus) rows.push(['Buildings saved', s.lastTowerBonus]);
  if (s.lastFlawlessBonus) rows.push(['No damage taken', s.lastFlawlessBonus]);
  return rows;
}

export function clearScreen(game: Game): string {
  const rows = clearRows(game);
  return `<div class="center">${sheet(`Wave ${game.wave.wave} clear`, `<dl class="tally">${rows.map(([label]) => `<dt>${label}</dt><dd data-count>+0</dd>`).join('')}<dt class="total">Bonus</dt><dd class="total" data-count>+0</dd></dl>`, 'narrow')}</div>`;
}

export function upgradeScreen(game: Game): string {
  const cards = game.upgradeChoices.map((id, index) => `<button class="card" data-act="upgrade-${index}"><kbd>${index + 1}</kbd>${UPGRADE_ICONS[id]}<strong>${UPGRADE_TEXT[id].name}</strong><span>${UPGRADE_TEXT[id].description}</span></button>`).join('');
  return `<div class="center upgrade"><h2>Choose an upgrade</h2><p class="muted">Losing a life takes away your newest upgrade.</p><nav class="cards">${cards}</nav></div>`;
}

export function endScreen(game: Game, victory: boolean, entry: boolean, earned: string[]): string {
  const campaign = game.mode !== 'BossRush';
  const title = victory ? (campaign ? 'Earth is saved' : 'Every boss beaten') : 'Game over';
  const reason = victory ? (campaign ? 'The invasion is over. Endless mode is open.' : 'Nothing left to fight.') : game.overrun ? 'The aliens got through.' : 'You ran out of ships.';
  const names = ACHIEVEMENTS.filter((a) => earned.includes(a.id)).map((a) => `<li class="earned">${ICONS.check}<b>${a.name}</b><span>${a.how}</span></li>`).join('');
  const fields = Array.from({ length: FLOW.maxInitials }, (_, index) => `<input class="initial" data-initial maxlength="1" value="A" aria-label="Initial ${index + 1} of ${FLOW.maxInitials}" autocomplete="off" spellcheck="false">`).join('');
  const actions = entry
    ? `<p class="best">New high score! Type your initials.</p><div class="initials">${fields}</div><nav>${act('Save score', 'save-score', 'primary')}</nav>`
    : `<nav>${act('Play again', 'restart', 'primary')}${act('Main menu', 'title')}</nav>`;
  return `<div class="center">${sheet(title, `<p class="reason">${reason}</p>
    <p class="final">${num(game.scoring.score)}</p>
    <dl class="summary"><div><dt>${campaign ? 'Wave' : 'Boss'}</dt><dd>${campaign ? game.wave.wave : game.wave.wave / WAVES_PER_ARENA}${game.mode === 'Endless' ? '' : ` <small>of ${campaign ? TOTAL_WAVES : ARENA_COUNT}</small>`}</dd></div><div><dt>Best combo</dt><dd>×${game.scoring.bestChain}</dd></div><div><dt>Mode</dt><dd>${MODE_TEXT[game.mode].name}</dd></div></dl>
    ${names ? `<h3>New achievements</h3><ul class="awards">${names}</ul>` : ''}${actions}`, 'narrow end')}</div>`;
}
