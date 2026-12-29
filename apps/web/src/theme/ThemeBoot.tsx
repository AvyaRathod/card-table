import './theme.css';
import { applyLook, LOOK_KEY } from './theme';

const BOOT = `try{(${applyLook.toString()})(document.documentElement,JSON.parse(localStorage.getItem(${JSON.stringify(LOOK_KEY)})))}catch(e){}`;

/** First thing in <body>: puts the remembered look on before anything is painted. */
export function ThemeBoot() {
  return <script dangerouslySetInnerHTML={{ __html: BOOT }} />;
}
