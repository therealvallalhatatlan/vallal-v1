import { randomBytes } from "node:crypto";
import { list, put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { getUserFromToken, isAdminEmail, parseBearerToken } from "@/lib/auth";

export const runtime = "nodejs";

const REGISTRY_PREFIX = "voice-package-individual/records/";

async function requireAdmin(request: Request) {
  const token = parseBearerToken(request.headers);
  if (!token) return null;
  const user = await getUserFromToken(token);
  return user?.email && isAdminEmail(user.email) ? user : null;
}

type IndividualRecord = {
  token: string;
  recipientName: string;
  createdAt: string;
  audioUrl?: string;
  contentType?: string;
};

async function readRecord(token: string): Promise<IndividualRecord | null> {
  const pathname = REGISTRY_PREFIX + token + ".json";
  const { blobs } = await list({ prefix: pathname, limit: 5 });
  const blob = blobs.find((item) => item.pathname === pathname);
  if (!blob) return null;
  const response = await fetch(blob.url, { cache: "no-store" });
  if (!response.ok) return null;
  const value = await response.json() as IndividualRecord;
  if (value.token !== token) return null;
  return value;
}

export async function GET(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const { blobs } = await list({ prefix: REGISTRY_PREFIX, limit: 1000 });
    const records = await Promise.all(blobs.map(async (blob) => {
      try {
        const response = await fetch(blob.url, { cache: "no-store" });
        if (!response.ok) return null;
        return await response.json() as IndividualRecord;
      } catch {
        return null;
      }
    }));
    const orderedRecords = records
      .filter((record): record is IndividualRecord => !!record && typeof record.token === "string")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.token.localeCompare(b.token));
    const messages = orderedRecords.map((record, index) => ({
      token: record.token,
      recipientName: record.recipientName,
      serialNumber: index + 1,
      url: new URL("/uzenet/" + record.token, request.url).toString(),
      createdAt: record.createdAt,
      audioReady: !!record.audioUrl,
    })).reverse();

    return NextResponse.json({ messages });
  } catch (error) {
    console.error("[individual-voice] list failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Az egyedi üzenetek listázása nem sikerült." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const body = await request.json() as { recipientName?: string };
    const recipientName = String(body.recipientName || "").trim().slice(0, 120);
    if (!recipientName) return NextResponse.json({ error: "Add meg a címzett nevét." }, { status: 400 });

    const token = randomBytes(32).toString("base64url");
    const record: IndividualRecord = {
      token,
      recipientName,
      createdAt: new Date().toISOString(),
    };
    await put(REGISTRY_PREFIX + token + ".json", JSON.stringify(record), {
      access: "public",
      addRandomSuffix: false,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });

    return NextResponse.json({
      message: {
        token,
        recipientName,
        url: new URL("/uzenet/" + token, request.url).toString(),
        createdAt: record.createdAt,
        audioReady: false,
      },
    }, { status: 201 });
  } catch (error) {
    console.error("[individual-voice] create failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Az egyedi QR létrehozása nem sikerült." }, { status: 500 });
  }
}
