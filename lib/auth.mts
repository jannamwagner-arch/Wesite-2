import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "hangtag";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

const hmac = (passcode: string, text: string) =>
  createHmac("sha256", `hangtag:${passcode}`).update(text).digest("hex");

function sameText(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function passcodeMatches(given: string, passcode: string) {
  return sameText(hmac(passcode, given), hmac(passcode, passcode));
}

export function makeCookie(passcode: string, now = Date.now()) {
  const expires = String(now + MAX_AGE_SECONDS * 1000);
  return `${COOKIE}=${expires}.${hmac(passcode, expires)}; Path=/; Max-Age=${MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Strict`;
}

/** Changing the passcode signs every device out, because the passcode is the signing key. */
export function isSignedIn(cookieHeader: string | null, passcode: string, now = Date.now()) {
  const value = cookieHeader?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const [expires, signature] = value?.split(".") ?? [];
  if (!expires || !signature) return false;
  return sameText(signature, hmac(passcode, expires)) && Number(expires) > now;
}
