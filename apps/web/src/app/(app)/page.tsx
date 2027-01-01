import type { Metadata } from 'next';
import { Home } from '../../home/Home';
import { InstallPrompt } from '../../pwa/InstallPrompt';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default function Page() {
  return (
    <>
      <Home />
      <InstallPrompt />
    </>
  );
}
