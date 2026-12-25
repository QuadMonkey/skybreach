export const TICK_RATE = 120;
export const TICK_DT = 1 / TICK_RATE;
export const MAX_CATCHUP_TICKS = 30;
export const MAX_FRAME_DT = MAX_CATCHUP_TICKS / TICK_RATE;
export const TOTAL_WAVES = 25;
export const WAVES_PER_ARENA = 5;
export const ARENA_COUNT = 5;

export const WORLD = {
  planeY: 1,
  playerZ: 0,
  playerMinX: -18,
  playerMaxX: 18,
  bunkerZ: -6,
  bunkerXs: [-13.5, -4.5, 4.5, 13.5] as const,
  formationFrontZ: -27,
  columns: 11,
  columnSpacing: 3,
  rankSpacing: 3.4,
  formationEdge: 19,
  bunkerCrushZ: -7,
  gameOverZ: -1.5,
  projectileMinZ: -50,
  projectileMaxZ: 5,
  projectileMaxX: 30,
} as const;

export const CAMERA = {
  // A long lens from further back keeps the far ranks large; the sky is tilted instead of the camera.
  fov: 36,
  position: { x: 0, y: 29.1, z: 23.5 },
  target: { x: 0, y: 0, z: -16.5 },
  near: 0.1,
  far: 3000,
  minimumAspect: 16 / 9,
  introDuration: 2.2,
  bossIntroDuration: 4.5,
} as const;

export const RENDER = {
  exposure: 1,
  environmentIntensity: 0.4,
  pixelRatioCap: 1.5,
  shadowMapHigh: 2048,
  shadowMapMedium: 1024,
  droneInstancesPerClass: 110,
  playerProjectilePool: 160,
  enemyProjectilePool: 96,
  rockPool: 4,
} as const;

export const COLORS = {
  bunker: '#6b6a64',
  text: '#e8edf2',
  defaultPlayerShot: '#bff6ff',
  defaultEnemyCore: '#ff3d7f',
  deuteranopiaEnemy: '#ffb000',
  tritanopiaEnemy: '#ff2a2a',
  mite: '#7dff9a',
  lancer: '#a98bff',
  bulwark: '#ffc46b',
  warder: '#9fd0ff',
  reaper: '#ff6a5a',
  splitter: '#c6ff3d',
  herald: '#e0e0ff',
  boss: '#ffd23d',
  beam: '#ff3333',
} as const;

export const PLAYER = {
  hitboxDepth: 1.8,
  acceleration: 300,
  deceleration: 250,
  overdriveFireInterval: 0.07,
  overdriveDuration: 2.5,
  overdriveCooldown: 20,
  overdriveKillCredit: 0.35, // seconds off the recharge per kill: aggression earns the next burst
  reentryOverdriveCooldown: 26,
  coolantCooldownMultiplier: 0.7,
  recoilDuration: 0.12,
  dashDuration: 0.16,
  dashSpeed: 62,
  dashGrace: 0.08,
  shieldGrace: 0.9,
  deathDuration: 1.7,
  invulnerabilityDuration: 2,
  standardLives: 3,
  extraLifeScore: 25000,
} as const;

export const SHIPS = {
  warden: { maxSpeed: 24, hitboxWidth: 2.2, dashCooldown: 1.4, shieldRecharge: 11, missiles: 3, fireInterval: 1 },
  kestrel: { maxSpeed: 31, hitboxWidth: 1.7, dashCooldown: 0.75, shieldRecharge: 15, missiles: 2, fireInterval: 0.95 },
  anvil: { maxSpeed: 18, hitboxWidth: 2.7, dashCooldown: 2, shieldRecharge: 6, missiles: 5, fireInterval: 1 },
} as const;
export type ShipId = keyof typeof SHIPS;

export const WEAPONS = {
  pulse: { interval: 0.165, damage: 1, speed: 82, radius: 0.18, length: 1.1, twinOffset: 0.38, twinDamage: 0.7 },
  scatter: { interval: 0.46, damage: 1, speed: 72, radius: 0.18, length: 0.7, count: 4, twinCount: 6, spread: 0.15, life: 0.5 },
  lance: { interval: 0.28, damage: 1, chargedDamage: 4.5, chargeTime: 0.95, twinChargeTime: 0.55, tapCharge: 0.2, speed: 160, radius: 0.16, chargedRadius: 0.5, length: 2.6 },
  missile: { damage: 3, speed: 40, turn: 7, radius: 0.35, length: 0.7, blast: 3.4, rackBlast: 4.3, rackBonus: 2 },
} as const;

export const ENEMY = {
  mite: { radius: 0.95, hp: 1, speed: 13, score: 10 },
  lancer: { radius: 0.7, length: 2.2, hp: 2, speed: 17, score: 20 },
  bulwark: { radius: 1.2, hp: 4, speed: 11, score: 40 },
  splitter: { radius: 1, hp: 2, speed: 13, score: 30 },
  warder: { radius: 1.1, hp: 4, speed: 13, score: 60 },
  reaper: { radius: 1.1, hp: 3, speed: 46, score: 70 },
  herald: { width: 4.2, depth: 1.6, hp: 1, speed: 7, scores: [100, 150, 200, 300] as const },
  boltRadius: 0.24,
  boltLength: 1.1,
  fireBaseInterval: 0.95,
  fireWaveScale: 0.05,
  fireRateCap: 1.75,
  baseBoltCap: 3,
  boltCapWaves: 4,
  boltCapMaximum: 7,
  aimedPrediction: 0.35,
  aimedMaxAngle: Math.PI / 6,
  flashDuration: 0.07,
  spotterLead: 0.6,
  splitterChildOffset: 1.1,
  heraldMinAlive: 6,
  heraldMinDelay: 16,
  heraldMaxDelay: 26,
  heraldRearOffset: 4,
  heraldDespawnX: 29,
  bossMiteDescentSpeed: 4.5,
  diveSpeed: 15,
  diveAcceleration: 34,
  diveCommitZ: -12, // past this line a diver stops tracking, so a late move always dodges it
  diveFireZ: -21,
  returnSpeed: 24,
  flankX: 18.5,
  flankZ: -11.5,
  wardRadius: 4.3,
  wardStrength: 2,
  wardRegrow: 2.5,
  dodgeDistance: 1.5,
  dodgeSpeed: 15,
  dodgeCooldown: 1.7,
  snipeMinDelay: 4,
  snipeMaxDelay: 7,
  snipeWarning: 1,
  snipeLock: 0.35, // the aim stops following this long before the shot
  volleyWarning: 0.7,
  volleyGap: 3,
  pickupSpeed: 7,
  pickupRadius: 1,
  pickupChance: 0.03,
  arcRadius: 3.6,
  arcDamage: 0.5,
} as const;

export const FORMATION = {
  stepDistance: 0.7,
  dropDistance: 2.5,
  intervalMinimum: 0.1,
  intervalRange: 0.62,
  fullAlive: 55,
  visualEaseDuration: 0.06,
  visualEasePower: 3,
  idleBob: 0.05,
  closerStartWave: 6,
  closerPerArena: 1,
} as const;

export const BUNKER = {
  columns: 10,
  rows: 4,
  cellSize: 0.4,
  cellHp: 2,
  cornerDepth: 1,
  enemyImpactRadius: 0.42,
  rebuildDuration: 1.8,
  rebuildScaleDuration: 0.25,
  reactiveThreshold: 0.5,
  reactiveRegrow: 0.25,
} as const;

export const BOSS = {
  z: -28,
  baseHp: 38,
  hpPerArena: 4,
  score: 2500,
  deathDuration: 3.6,
  deathExplosions: 14,
  mitePool: 24,
  boltSpeed: 12,
  beamTelegraph: 1.1,
  beamDuration: 1.7,
  beamWidth: 1.7,
  beamReach: 19,
  laneWarning: 1.2,
  laneStrike: 0.4,
  laneBurn: 2.4,
  laneWidth: 3,
  lanePool: 8,
  ringRadius: 5.6,
  ringGap: 40 * Math.PI / 180,
} as const;

export const SCORING = {
  chainWindow: 1.7,
  killsPerChain: 4,
  chainMaximum: 8,
  accuracyMaximum: 1000,
  bunkerCellBonus: 5,
  towerBonus: 500,
  flawlessBonus: 1000,
  upgradeChoices: 3,
  maxUpgrades: 6,
} as const;

export const FLOW = {
  waveClearDuration: 2.6,
  maxInitials: 3,
  scoresPerMode: 10,
  defaultRunSeed: 0xdec0de,
} as const;

export const MODES = {
  Story: { lives: 5, stepMultiplier: 1.3, fireMultiplier: 0.7, upgrades: true },
  Standard: { lives: 3, stepMultiplier: 1, fireMultiplier: 1, upgrades: true },
  Ironclad: { lives: 1, stepMultiplier: 0.95, fireMultiplier: 1.15, upgrades: false },
  Endless: { lives: 3, stepMultiplier: 1, fireMultiplier: 1, upgrades: true },
  BossRush: { lives: 3, stepMultiplier: 1, fireMultiplier: 1, upgrades: true },
} as const;

export type GameMode = keyof typeof MODES;

export const ARENAS = [
  { name: 'High orbit' },
  { name: 'Lunar wreckage' },
  { name: 'Re-entry' },
  { name: 'Storm layer' },
  { name: 'Last city' },
] as const;

export const ARENA_RULES = {
  // The play field hangs ~110 units above a huge planet, so its curved horizon shows at the top of the view.
  rockInterval: 8,
  rockRadius: 1.2,
  rockSpeed: 2.2,
  rockHp: 5,
  rockScore: 50,
  rockMinZ: -24,
  rockMaxZ: -10,
  rockStartX: -30,
  rockEndX: 30,
  lightningMinDelay: 4,
  lightningMaxDelay: 8,
  lightningDuration: 0.12,
  splitterAfterglow: 1,
  towerZ: -3,
  towerWidth: 1,
  towerDepth: 1,
  towerXs: [-22, -18, -9, 9, 18, 22] as const,
} as const;

export const INPUT = {
  gamepadDeadzone: 0.2,
  gamepadRepeatDelay: 0.35,
  gamepadRepeatInterval: 0.12,
  triggerThreshold: 0.5,
} as const;

export const SETTINGS_DEFAULTS = {
  masterVolume: 80,
  musicVolume: 45,
  sfxVolume: 75,
  uiVolume: 70,
  quality: 'High',
  reduceMotion: false,
  colorPreset: 'Default',
  uiScale: 100,
} as const;

export const PERFORMANCE = {
  automaticDropWarmup: 2,
  automaticDropWindow: 3,
  automaticDropFrameMs: 20,
} as const;

export const STORAGE_KEYS = {
  settings: 'descent-protocol.settings.v1',
  scores: 'descent-protocol.scores.v1',
  endless: 'descent-protocol.endless.v1',
} as const;

