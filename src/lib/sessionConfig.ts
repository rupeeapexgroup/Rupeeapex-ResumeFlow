export const SESSION_COOKIE_NAME = 'resumeflow_session';

export function getSessionSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET || 'resumeflow_default_session_secret_change_me_in_prod_123!';
  return new TextEncoder().encode(secret);
}
