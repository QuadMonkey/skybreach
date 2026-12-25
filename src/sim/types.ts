export interface PlayerInput {
  move: number;
  fire: boolean;
  overdrive: boolean;
  dash: boolean;
  missile: boolean;
}

export type ProjectileOwner = 'player' | 'enemy';
export type ProjectileKind = 'pulse' | 'scatter' | 'lance' | 'missile' | 'straight' | 'aimed' | 'fan' | 'snipe';

export interface Projectile {
  active: boolean;
  owner: ProjectileOwner;
  kind: ProjectileKind;
  x: number;
  z: number;
  previousX: number;
  previousZ: number;
  vx: number;
  vz: number;
  radius: number;
  length: number;
  damage: number;
  pierceRemaining: number;
  /** Missiles only: blast radius. */
  blast: number;
  /** Seconds left before it burns out. */
  life: number;
  /** Ids of everything this shot has struck, so a piercing shot hurts each target once. */
  readonly struck: number[];
  /** Which trigger pull it came from: accuracy counts pulls, not pellets. */
  volley: number;
}
