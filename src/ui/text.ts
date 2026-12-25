import { SHIPS, WEAPONS, type GameMode, type ShipId } from '../config';
import type { WeaponId } from '../sim/events';

// Internal ids stay inside the game; players only see these.
export const MODE_TEXT: Record<GameMode, { name: string; detail: string }> = {
  Story: { name: 'Easy', detail: '5 lives, slower aliens' },
  Standard: { name: 'Normal', detail: '3 lives' },
  Ironclad: { name: 'Hard', detail: '1 life, no upgrades' },
  Endless: { name: 'Endless', detail: 'The waves never stop' },
  BossRush: { name: 'Boss rush', detail: 'Five bosses, back to back' },
};

export const SHIP_TEXT: Record<ShipId, string> = {
  warden: 'Balanced. A good first ship.',
  kestrel: 'Fast and small, but its shield comes back slowly.',
  anvil: 'Slow and wide, with a quick shield and many missiles.',
};

export const WEAPON_TEXT: Record<WeaponId, { name: string; detail: string }> = {
  pulse: { name: 'Pulse', detail: 'Steady single shots. Hold to keep firing.' },
  scatter: { name: 'Scatter', detail: 'A fan of shots with a shorter reach. Best up close.' },
  lance: { name: 'Lance', detail: 'Hold to charge, let go to pierce a whole column.' },
};

type Stat = [label: string, value: number];
const ships = Object.values(SHIPS);
const most = (pick: (ship: (typeof ships)[number]) => number) => Math.max(...ships.map(pick));
const least = (pick: (ship: (typeof ships)[number]) => number) => Math.min(...ships.map(pick));

/** Bars are ratios taken straight from the config, so they stay true when it is tuned. Longer is always better. */
export function shipStats(id: ShipId): Stat[] {
  const ship = SHIPS[id];
  return [
    ['Speed', ship.maxSpeed / most((s) => s.maxSpeed)],
    ['Small target', least((s) => s.hitboxWidth) / ship.hitboxWidth],
    ['Dash recharge', least((s) => s.dashCooldown) / ship.dashCooldown],
    ['Shield recharge', least((s) => s.shieldRecharge) / ship.shieldRecharge],
    ['Missiles', ship.missiles / most((s) => s.missiles)],
  ];
}

export function weaponStats(id: WeaponId): Stat[] {
  const { pulse, scatter, lance } = WEAPONS;
  const reach = 50;
  const stats = {
    pulse: { time: pulse.interval, power: pulse.damage, reach },
    scatter: { time: scatter.interval, power: scatter.damage * scatter.count, reach: scatter.speed * scatter.life },
    lance: { time: lance.interval + lance.chargeTime, power: lance.chargedDamage, reach },
  }[id];
  return [
    ['Rate of fire', pulse.interval / stats.time],
    ['Power per shot', stats.power / lance.chargedDamage],
    ['Reach', Math.min(1, stats.reach / reach)],
  ];
}
