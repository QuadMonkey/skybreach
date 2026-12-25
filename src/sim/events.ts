import type { DroneClass } from './formation';
import type { ProjectileKind } from './types';

export type WeaponId = 'pulse' | 'scatter' | 'lance';
export type PickupKind = 'shield' | 'missile' | 'overdrive';
export type BossId = 'carrier' | 'eye' | 'scorcher' | 'stormbringer' | 'overlord';

/** Everything that happens in the simulation. Views, audio and scoring react to these; x/z are on the play plane. */
export type SimEvent =
  // Player
  | { type: 'playerShot'; x: number; z: number; weapon: WeaponId; charge: number }
  | { type: 'missileLaunch'; x: number; z: number }
  | { type: 'missileBlast'; x: number; z: number; radius: number }
  | { type: 'chargeStart' }
  | { type: 'chargeFull' }
  | { type: 'dash'; x: number; z: number; direction: number }
  | { type: 'overdriveStart' }
  | { type: 'overdriveEnd' }
  | { type: 'overdriveReady' }
  | { type: 'shieldBreak'; x: number; z: number }
  | { type: 'shieldReady' }
  | { type: 'playerDeath'; x: number; z: number }
  | { type: 'pickupSpawn'; x: number; z: number; kind: PickupKind }
  | { type: 'pickup'; x: number; z: number; kind: PickupKind }
  // Formation
  | { type: 'step'; alive: number; x: number }
  | { type: 'enemyShot'; x: number; z: number; kind: ProjectileKind }
  | { type: 'hit'; x: number; z: number; drone: DroneClass; remaining: number }
  | { type: 'wardHit'; x: number; z: number }
  | { type: 'kill'; x: number; z: number; drone: DroneClass; id: number }
  | { type: 'dive'; x: number; z: number }
  | { type: 'snipeWarning'; x: number; z: number; duration: number }
  | { type: 'heraldSpawn'; x: number; z: number }
  | { type: 'heraldKill'; x: number; z: number; score: number }
  | { type: 'heraldStop' }
  // World
  | { type: 'bunkerHit'; x: number; z: number; removed: number; owner: 'player' | 'enemy' }
  | { type: 'rockHit'; x: number; z: number }
  | { type: 'rockBreak'; x: number; z: number }
  | { type: 'towerHit'; x: number; z: number }
  // Bosses
  | { type: 'bossHit'; x: number; z: number; remaining: number }
  | { type: 'bossAbsorb'; x: number; z: number }
  | { type: 'bossPhase'; x: number; z: number; phase: number }
  | { type: 'beamWarning'; x: number; z: number; duration: number }
  | { type: 'beamStart'; x: number; z: number; duration: number }
  | { type: 'laneWarning'; x: number; z: number; duration: number; fire: boolean }
  | { type: 'laneStrike'; x: number; z: number; fire: boolean }
  | { type: 'bossDeath'; x: number; z: number; boss: BossId }
  | { type: 'bossExplosion'; x: number; z: number }
  | { type: 'bossFinished'; x: number; z: number };

export type Emit = (event: SimEvent) => void;
