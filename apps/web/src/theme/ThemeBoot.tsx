import './theme.css';
import { MODE_BOOT } from './mode';
import { applyLook, homeFor, LOOK_KEY, WORK } from './theme';

const BOOT = `try{${MODE_BOOT}}catch(e){}try{var go=(${homeFor.toString()})(location.pathname,document.referrer,location.origin,location.search);if(go)location.replace(go);${WORK}.test(location.pathname)||(${applyLook.toString()})(document.documentElement,JSON.parse(sessionStorage.getItem(${JSON.stringify(LOOK_KEY)})))}catch(e){}`;

/** First thing in <body>: puts the remembered look on before anything is painted. */
export function ThemeBoot() {
  return <script dangerouslySetInnerHTML={{ __html: BOOT }} />;
}
