// Password hashing (scrypt) and a limit on wrong guesses, for agency accounts and the platform admin.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

export const newToken = () => crypto.randomBytes(24).toString('base64url');
const scrypt = promisify(crypto.scrypt);
const OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const MIN_LENGTH = 10;

export const passwordProblem = p =>
  typeof p !== 'string' || p.length < MIN_LENGTH
    ? `The password needs at least ${MIN_LENGTH} characters`
    : p.length > 200
      ? 'The password is too long'
      : null;

export const randomPassword = () => crypto.randomBytes(12).toString('base64url');

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64')}:${(await scrypt(password, salt, 32, OPTIONS)).toString('base64')}`;
}

export const isHash = s => /^[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]{43}=$/.test(s || '');
const NOBODY = await hashPassword(randomPassword()); // compared when the account doesn't exist, so the answer takes as long

export async function checkPassword(password, stored) {
  const [salt, hash] = (stored || NOBODY).split(':').map(x => Buffer.from(x, 'base64'));
  const same = crypto.timingSafeEqual(await scrypt(String(password ?? '').slice(0, 200), salt, 32, OPTIONS), hash);
  return !!stored && same;
}

// At most 10 wrong passwords per account in 15 minutes
const tries = new Map();
const WINDOW = 15 * 60e3,
  MAX = 10;

export function tooManyTries(key) {
  const t = tries.get(key);
  if (t && t.until < Date.now()) tries.delete(key);
  return (tries.get(key)?.n || 0) >= MAX;
}

export function countTry(key, ok) {
  if (ok) return tries.delete(key);
  if (tries.size > 10000) for (const [k, t] of tries) if (t.until < Date.now()) tries.delete(k);
  const t = tries.get(key) || { n: 0, until: Date.now() + WINDOW };
  t.n++;
  tries.set(key, t);
}
