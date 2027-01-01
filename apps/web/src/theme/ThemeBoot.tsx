import { CAFE_DOMAIN, SITE_URL } from '../net/server';
import './theme.css';
import { MODE_BOOT } from './mode';
import { applyLook, homeFor, LOOK_KEY, WORK } from './theme';

/** cafeOfHost (net/server.ts), as text: that one reads the build's settings from outside itself. */
const OWN = CAFE_DOMAIN ? `location.host!==${JSON.stringify(new URL(SITE_URL).host)}&&location.host.endsWith(${JSON.stringify(`.${CAFE_DOMAIN}`)})?location.host.slice(0,-${CAFE_DOMAIN.length + 1}):null` : 'null';
export const BOOT = `try{${MODE_BOOT}}catch(e){}try{var go=(${homeFor.toString()})(location.pathname,document.referrer,location.origin,location.search,${OWN});if(go)location.replace(go);${WORK}.test(location.pathname)||(${applyLook.toString()})(document.documentElement,JSON.parse(sessionStorage.getItem(${JSON.stringify(LOOK_KEY)})))}catch(e){}`;

/** First thing in <body>: puts the remembered look on before anything is painted. */
export function ThemeBoot() {
  return <script dangerouslySetInnerHTML={{ __html: BOOT }} />;
}
