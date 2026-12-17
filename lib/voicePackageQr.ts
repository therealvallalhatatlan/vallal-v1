import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { list, put } from "@vercel/blob";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

const PACKAGE_QR_PREFIX = "voice-package-qr-registry/";
const PACKAGE_ALIAS_PREFIX = "voice-package-token-aliases/";

function encryptionKey() {
  const secret = process.env.BLOB_READ_WRITE_TOKEN;
  if (!secret) throw new Error("A QR-regiszter titkosítási kulcsa nem érhető el.");
  return createHash("sha256").update(secret).update("|voice-package-qr-registry-v1").digest();
}

function seal(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return JSON.stringify({
    version: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: encrypted.toString("base64"),
  });
}

function unseal(serialized: string) {
  const payload = JSON.parse(serialized) as { version?: number; iv?: string; tag?: string; data?: string };
  if (payload.version !== 1 || !payload.iv || !payload.tag || !payload.data) {
    throw new Error("A QR-regiszter rekordja érvénytelen.");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(payload.iv, "base64"));
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(payload.data, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

async function readBlobText(pathname: string): Promise<string | null> {
  const { blobs } = await list({ prefix: pathname, limit: 5 });
  const blob = blobs.find((item) => item.pathname === pathname);
  if (!blob) return null;
  const response = await fetch(blob.url, { cache: "no-store" });
  if (!response.ok) throw new Error("A QR-regiszter fájlja nem olvasható.");
  return response.text();
}

async function writeEncrypted(pathname: string, value: string) {
  await put(pathname, seal(value), {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 60,
  });
}

export async function getStoredPackageQrToken(packageId: string): Promise<string | null> {
  const serialized = await readBlobText(PACKAGE_QR_PREFIX + packageId + ".json");
  if (!serialized) return null;
  const token = unseal(serialized);
  return /^[A-Za-z0-9_-]{40,60}$/.test(token) ? token : null;
}

export async function storePackageQrToken(packageId: string, token: string) {
  await writeEncrypted(PACKAGE_QR_PREFIX + packageId + ".json", token);
}

async function storePackageTokenAlias(tokenHash: string, packageId: string) {
  await writeEncrypted(PACKAGE_ALIAS_PREFIX + tokenHash + ".json", packageId);
}

async function getPackageIdByAlias(tokenHash: string): Promise<string | null> {
  const serialized = await readBlobText(PACKAGE_ALIAS_PREFIX + tokenHash + ".json");
  if (!serialized) return null;
  const packageId = unseal(serialized);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(packageId)
    ? packageId
    : null;
}

// Legacy QR tokens remain valid; aliases let the admin print replacement cards without revoking them.
export async function ensurePackageQrToken(packageId: string): Promise<string> {
  const existing = await getStoredPackageQrToken(packageId);
  if (existing) return existing;
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await storePackageTokenAlias(tokenHash, packageId);
  await storePackageQrToken(packageId, token);
  return token;
}

export async function attachPackageQrUrls<T extends { id: string }>(packages: T[], origin: string) {
  return Promise.all(packages.map(async (item) => {
    const token = await getStoredPackageQrToken(item.id);
    return {
      ...item,
      qrUrl: token ? new URL("/karacsony/" + token + "/", origin).toString() : null,
    };
  }));
}

export async function resolveVoicePackageToken(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const db = supabaseAdmin();

  const { data: direct, error: directError } = await db
    .from("voice_packages")
    .select("id,serial_number,title,blob_url,content_type")
    .eq("token_hash", tokenHash)
    .eq("status", "active")
    .maybeSingle();

  if (directError) throw directError;
  if (direct) return { ...direct, tokenHash };

  const packageId = await getPackageIdByAlias(tokenHash);
  if (!packageId) return null;

  const { data: aliased, error: aliasError } = await db
    .from("voice_packages")
    .select("id,serial_number,title,blob_url,content_type")
    .eq("id", packageId)
    .eq("status", "active")
    .maybeSingle();

  if (aliasError) throw aliasError;
  return aliased ? { ...aliased, tokenHash } : null;
}
