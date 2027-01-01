/** Where the game server answers: the site's own address too. Its own file, so a text page doesn't load the socket code and its checks. */
export const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? 'http://localhost:8787';
