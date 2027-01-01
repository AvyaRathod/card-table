import type { Env } from './index';

/** Is this request from one of the web app's addresses (ALLOWED_ORIGIN)? Browsers always send Origin on a socket upgrade. */
export function originAllowed(req: Request, env: Env): boolean {
  const allowed = env.ALLOWED_ORIGIN ?? '*';
  return allowed === '*' || allowed.split(',').includes(req.headers.get('Origin') ?? '');
}
