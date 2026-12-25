import type { ShipId } from '../config';
import type { WeaponId } from '../sim/events';
import type { UpgradeId } from '../sim/upgrades';

// One drawing rule for the whole set: 24 px grid, 1.8 stroke, square ends, mitred corners (the human side is hard-edged).
const line = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter">${paths}</svg>`;
const solid = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${paths}</svg>`;

export const SHIP_ICONS: Record<ShipId, string> = {
  warden: solid('<path d="M10.5 2h3l1 8 6.5 4v5h-4v3h-3l-1-3h-2l-1 3H7v-3H3v-5l6.500-4z"/>'),
  kestrel: solid('<path d="M11 1h2l1.500 10 5 8v3l-5-3-1 4h-3l-1-4-5 3v-3l5-8z"/>'),
  anvil: solid('<path d="M8 4h8v5h6v10h-5v3h-3v-3h-4v3H7v-3H2V9h6z"/>'),
};

export const WEAPON_ICONS: Record<WeaponId, string> = {
  pulse: line('<path d="M12 3v5M12 11v4M12 18v3"/>'),
  scatter: line('<path d="M12 21 4 5M12 21 9 4M12 21l3-17M12 21l8-16"/>'),
  lance: line('<path d="M12 22V3M8 7l4-4 4 4M8 22h8M9 18h6"/>'),
};

export const ICONS = {
  shield: line('<path d="M12 3 4 6v6c0 4.500 3.500 7.500 8 9 4.500-1.500 8-4.500 8-9V6z"/>'),
  dash: line('<path d="m6 6 6 6-6 6M13 6l6 6-6 6M2 12h3"/>'),
  missile: line('<path d="M12 2c2 2 3 4 3 7v8H9V9c0-3 1-5 3-7zM9 13l-4 4v4l4-3M15 13l4 4v4l-4-3M12 20v2"/>'),
  rapid: line('<path d="M6 21V11M12 21V3M18 21V11M6 7V4M18 7V4"/>'),
  charge: line('<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="3.500"/>'),
  lock: line('<path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v2"/>'),
  warning: line('<path d="M12 3 2 20h20zM12 10v4M12 17v.500"/>'),
  check: line('<path d="m4 12 5 5L20 6"/>'),
};

export const UPGRADE_ICONS: Record<UpgradeId, string> = {
  'Twin feed': line('<path d="M8 21V8l1.500-3L11 8v13M13 17V4l1.500-2L16 4v13"/>'),
  'Piercing round': line('<path d="M2 12h19M16 7l5 5-5 5M7 6v3M7 15v3M12 6v3M12 15v3"/>'),
  'Chain arc': line('<circle cx="5" cy="6" r="2.500"/><circle cx="19" cy="18" r="2.500"/><path d="m7 8 7 1-4 5 7 2"/>'),
  'Coolant loop': line('<path d="M20 12a8 8 0 1 1-3-6.200M17 2v4h-4M12 8v8M8.500 10l7 4M15.500 10l-7 4"/>'),
  'Missile rack': line('<path d="M5 17V7l2-4 2 4v10zM15 17V7l2-4 2 4v10zM3 21h18M7 17v4M17 17v4"/>'),
  'Quick shield': line('<path d="M12 3 4 6v6c0 4.500 3.500 7.500 8 9 4.500-1.500 8-4.500 8-9V6zM13 7l-4 6h3l-1 4 4-6h-3z"/>'),
  'Phase dash': line('<path d="m12 6 6 6-6 6M17 6l5 6-5 6M2 8h6M4 12h7M2 16h6"/>'),
  Salvage: line('<path d="M4 9h16v11H4zM2 5h20v4H2zM12 12v5M9.500 14.500h5"/>'),
  'Reactive plating': line('<path d="M3 20V9l5-4h8l5 4v11h-6v-5H9v5zM12 8v5M9.500 10.500h5"/>'),
  Spotter: line('<path d="M2 12q5-7 10-7t10 7q-5 7-10 7T2 12z"/><circle cx="12" cy="12" r="3"/><path d="M12 1v2"/>'),
};
