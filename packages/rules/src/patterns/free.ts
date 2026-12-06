import type { CardPattern } from './contract';

/** Free play: no turn limits; whatever the zone permissions allow. */
export const free: CardPattern<'free'> = {
  name: 'free',
  zones: () => [],
  playZones: () => null,
  turnPhase: 'idle',
  unrestricted: true,
  allowed: () => [{ type: 'any' }],
};
