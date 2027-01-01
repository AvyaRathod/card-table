/** The page for an address that leads nowhere. In the Worker, as it is the one that finds out; plain HTML in the website's colours. */
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found | Banter</title>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #d5f25b; color: #17302b; font: 18px/1.5 system-ui, sans-serif; }
main { padding: 24px; max-width: 30em; }
h1 { margin: 0 0 12px; font-size: clamp(32px, 7vw, 52px); line-height: 1.05; letter-spacing: -0.02em; }
p { margin: 0 0 24px; }
a { display: inline-block; margin: 0 12px 12px 0; padding: 14px 22px; border-radius: 14px; border: 2px solid #17302b; color: inherit; font-weight: 700; text-decoration: none; }
a:first-of-type { background: #17302b; color: #fff; }
a:focus-visible { outline: 3px solid #2f7d5b; outline-offset: 3px; }
</style>
</head>
<body><main>
<h1>This page isn’t here</h1>
<p>The link may be old or mistyped. The games are all still here.</p>
<a href="/all-games">See all games</a><a href="/">Open the app</a>
</main></body>
</html>`;

/** For a person opening an address in a browser; the app's own calls keep their JSON answer (null). */
export const lostPage = (req: Request) =>
  ['GET', 'HEAD'].includes(req.method) && req.headers.get('Accept')?.includes('text/html') ? new Response(PAGE, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } }) : null;
