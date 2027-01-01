import type { Metadata } from 'next';
import { SERVER_URL } from '../net/server';

/** Search engines may list the live site only: the test site shows the same pages. */
export const robots: Metadata['robots'] = SERVER_URL === 'https://unseriousgames.app' ? undefined : { index: false, follow: false };
