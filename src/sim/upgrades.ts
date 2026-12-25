export const UPGRADE_IDS = [
  'Twin feed', 'Piercing round', 'Chain arc', 'Coolant loop', 'Missile rack', 'Quick shield', 'Phase dash', 'Salvage', 'Reactive plating', 'Spotter',
] as const;
export type UpgradeId = (typeof UPGRADE_IDS)[number];

// What players see. The ids above are internal keys used by game logic, tests and saved state.
export const UPGRADE_TEXT: Record<UpgradeId, { name: string; description: string }> = {
  'Twin feed': { name: 'Double shot', description: 'Pulse and Scatter fire extra shots. Lance charges a third faster.' },
  'Piercing round': { name: 'Piercing shot', description: 'When a shot destroys an alien, it keeps going into the next one.' },
  'Chain arc': { name: 'Chain lightning', description: 'Every alien you destroy sends a spark into its nearest neighbour.' },
  'Coolant loop': { name: 'Faster rapid fire', description: 'Rapid fire recharges 30% faster.' },
  'Missile rack': { name: 'Bigger missiles', description: 'Carry two more missiles, and each one has a wider blast.' },
  'Quick shield': { name: 'Quick shield', description: 'Your shield comes back in half the time.' },
  'Phase dash': { name: 'Phase dash', description: 'Dash twice as often, and destroy any shot you dash through.' },
  Salvage: { name: 'Salvage', description: 'Aliens drop pickups three times as often.' },
  'Reactive plating': { name: 'Bunker repair', description: 'Once per wave, a bunker that drops below half strength rebuilds part of itself.' },
  Spotter: { name: 'Early warning', description: 'Aliens light up just before they shoot, so you can dodge in time.' },
};
