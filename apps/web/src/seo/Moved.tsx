/** First thing on every page: www shows the same pages, so it sends people on to the real address. */
export function Moved() {
  return <script dangerouslySetInnerHTML={{ __html: `if(location.hostname==='www.unseriousgames.app')location.replace('https://unseriousgames.app'+location.pathname+location.search+location.hash)` }} />;
}
