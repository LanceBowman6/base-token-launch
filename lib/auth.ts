import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { isAddress, verifyMessage } from "viem";
import { normalizeAddress } from "./tokenValidation";

const NONCE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_SECONDS = 30 * 60;
const AUTH_COOKIE = "base_token_auth";

type NonceRecord = {
  address: string;
  nonce: string;
  expiresAt: number;
};

const globalAuth = globalThis as unknown as {
  tokenAuthNonces?: Map<string, NonceRecord>;
  tokenAuthSecret?: string;
};

const nonces = globalAuth.tokenAuthNonces ?? new Map<string, NonceRecord>();
globalAuth.tokenAuthNonces = nonces;

const authSecret =
  process.env.AUTH_SECRET ||
  process.env.NEXTAUTH_SECRET ||
  globalAuth.tokenAuthSecret ||
  (process.env.NODE_ENV === "production" ? randomBytes(32).toString("hex") : "development-auth-secret");
globalAuth.tokenAuthSecret = authSecret;

export function createAuthMessage(address: string, nonce: string) {
  return [
    "Base Token Launch",
    "",
    "Sign this message to edit platform token metadata.",
    "This does not create a blockchain transaction.",
    "",
    `Address: ${normalizeAddress(address)}`,
    `Nonce: ${nonce}`
  ].join("\n");
}

export function createNonce(address: string) {
  const normalizedAddress = normalizeAddress(address);
  const nonce = randomUUID();

  nonces.set(nonce, {
    address: normalizedAddress,
    nonce,
    expiresAt: Date.now() + NONCE_TTL_MS
  });

  return {
    nonce,
    message: createAuthMessage(normalizedAddress, nonce)
  };
}

export async function verifyNonceSignature({
  address,
  nonce,
  signature
}: {
  address: string;
  nonce: string;
  signature: `0x${string}`;
}) {
  if (!isAddress(address)) {
    return false;
  }

  const normalizedAddress = normalizeAddress(address);
  const record = nonces.get(nonce);

  if (!record || record.address !== normalizedAddress || record.expiresAt < Date.now()) {
    nonces.delete(nonce);
    return false;
  }

  const valid = await verifyMessage({
    address: normalizedAddress as `0x${string}`,
    message: createAuthMessage(normalizedAddress, nonce),
    signature
  });

  if (valid) {
    nonces.delete(nonce);
  }

  return valid;
}

function signSession(value: string) {
  return createHmac("sha256", authSecret).update(value).digest("hex");
}

export function createSessionValue(address: string) {
  const normalizedAddress = normalizeAddress(address);
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `${normalizedAddress}.${expiresAt}`;
  return `${payload}.${signSession(payload)}`;
}

export function readSessionAddressFromValue(value?: string) {
  if (!value) {
    return null;
  }

  const parts = value.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [address, expiresAtText, signature] = parts;
  if (!isAddress(address) || Number(expiresAtText) < Math.floor(Date.now() / 1000)) {
    return null;
  }

  const payload = `${normalizeAddress(address)}.${expiresAtText}`;
  const expected = signSession(payload);
  const expectedBuffer = Buffer.from(expected, "hex");
  const signatureBuffer = Buffer.from(signature, "hex");

  if (expectedBuffer.length !== signatureBuffer.length || !timingSafeEqual(expectedBuffer, signatureBuffer)) {
    return null;
  }

  return normalizeAddress(address);
}

export async function getAuthenticatedAddress() {
  const cookieStore = await cookies();
  return readSessionAddressFromValue(cookieStore.get(AUTH_COOKIE)?.value);
}

export async function setAuthSession(address: string) {
  const cookieStore = await cookies();
  cookieStore.set(AUTH_COOKIE, createSessionValue(address), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS
  });
}

export async function clearAuthSession() {
  const cookieStore = await cookies();
  cookieStore.set(AUTH_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0
  });
}
