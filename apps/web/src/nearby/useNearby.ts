'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { usePrefs, useProfile } from '../profile';
import { NearbyClient } from './client';

let shared: NearbyClient | null = null;
/** One socket per tab, shared by the lobby list and the global invite toast. */
export const sharedNearby = () => (shared ??= new NearbyClient());

const EMPTY = new NearbyClient().state;

/**
 * Nearby (same network) presence and invites while the component is mounted. Listed only if `prefs.nearbyVisible`
 * isn't off; with it off you still see others. Nameless profiles are listed as "Guest".
 */
export function useNearby(client: NearbyClient = sharedNearby()) {
  const profile = useProfile();
  const prefs = usePrefs();
  useEffect(() => client.acquire(), [client]);
  const visible = prefs?.nearbyVisible !== false;
  useEffect(() => {
    if (profile) client.setMe({ id: profile.id, name: profile.name || 'Guest', visible });
  }, [client, profile?.id, profile?.name, visible]);
  const state = useSyncExternalStore(client.subscribe, client.get, () => EMPTY);
  return { ...state, visible, client };
}
