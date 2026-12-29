import './theme.css';
import { applyLook, LOOK_KEY, WORK } from './theme';

const BOOT = `try{${WORK}.test(location.pathname)||(${applyLook.toString()})(document.documentElement,JSON.parse(localStorage.getItem(${JSON.stringify(LOOK_KEY)})))}catch(e){}`;

/** First thing in <body>: puts the remembered look on before anything is painted. */
export function ThemeBoot() {
  return <script dangerouslySetInnerHTML={{ __html: BOOT }} />;
}
