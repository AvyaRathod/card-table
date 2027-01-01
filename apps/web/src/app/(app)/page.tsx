import type { Metadata } from 'next';
import { gameOfTheWeek } from '../../home/catalog';
import { Home } from '../../home/Home';
import { SERVER_URL } from '../../net/server';
import { InstallPrompt } from '../../pwa/InstallPrompt';
import { JsonLd } from '../../seo/JsonLd';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default function Page() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            { '@type': 'WebSite', '@id': `${SERVER_URL}/#site`, name: 'Card Table', url: SERVER_URL, publisher: { '@id': `${SERVER_URL}/#org` } },
            { '@type': 'Organization', '@id': `${SERVER_URL}/#org`, name: 'Card Table', url: SERVER_URL, logo: `${SERVER_URL}/icon-512.png` },
          ],
        }}
      />
      <Home builtWeek={gameOfTheWeek([])} />
      <InstallPrompt />
    </>
  );
}
