import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { guardWriteOperation } from "@/lib/systemGuard";

export const dynamic = "force-dynamic";

const EVENT_SLUG = "karacsony-2026";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const schema = z.object({
  nickname: z.string().trim().min(2).max(32),
  email: z.string().trim().max(254).email().refine((value) => EMAIL_PATTERN.test(value)),
  interests: z.array(z.enum(["conversation", "music", "meet_people", "company", "anything"])).min(1).max(5),
  arrivalMode: z.enum(["alone", "plus_one", "undecided"]),
  partySize: z.number().int().min(1).max(8).default(1),
  publicName: z.boolean().default(false),
  dataConsent: z.literal(true),
  company: z.string().max(120).optional().default(""),
  referredBy: z.string().trim().max(60).optional().default(""),
});

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] || character);
}

export async function POST(request: NextRequest) {
  const guarded = await guardWriteOperation(request);
  if (guarded) return guarded;

  const rate = checkRateLimit("karacsony-registration:" + getClientIp(request), 5, 60 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Túl sok csöngetés érkezett erről a hálózatról. Próbáld újra később." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } },
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Érvénytelen kérés." }, { status: 400 });
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return NextResponse.json({ error: "Érvénytelen jelentkezés." }, { status: 400 });
  }

  const body = raw as Record<string, unknown>;
  if (typeof body.company === "string" && body.company.trim()) {
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Ellenőrizd a mezőket, valami kimaradt." }, { status: 400 });
  }

  const data = parsed.data;
  const db = supabaseAdmin();
  const normalizedEmail = data.email.trim().toLowerCase();
  const inviteCode = "KASTELY-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const partySize = data.arrivalMode === "plus_one" ? Math.max(2, data.partySize) : 1;

  const { data: registration, error: insertError } = await db
    .from("event_registrations")
    .insert({
      event_slug: EVENT_SLUG,
      nickname: data.nickname,
      email: normalizedEmail,
      interests: data.interests,
      arrival_mode: data.arrivalMode,
      party_size: partySize,
      public_name: data.publicName,
      invite_code: inviteCode,
      referred_by: data.referredBy || null,
      privacy_notice_version: "2026-12-19-v1",
      data_consent_at: new Date().toISOString(),
      status: "registered",
    })
    .select("id,invite_code,created_at")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      return NextResponse.json({ error: "Ezzel az e-mail-címmel már becsöngettél. Nézd meg a postaládádat!" }, { status: 409 });
    }
    console.error("[karacsony] registration insert failed", insertError);
    return NextResponse.json({ error: "A kaputelefon most nem válaszol. Próbáld újra." }, { status: 500 });
  }

  let emailSent = false;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const notifyTo = process.env.EMAIL_TO || "therealvallalhatatlan@gmail.com";

  if (apiKey && from) {
    const resend = new Resend(apiKey);
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://vallalhatatlan.online";
    const safeNickname = escapeHtml(data.nickname);
    try {
      const confirmation = await resend.emails.send({
        from,
        to: [normalizedEmail],
        subject: "Megkaptuk a csöngetést. A Kastély vár.",
        text: [
          "Szia " + data.nickname + "!",
          "",
          "A vonal másik végén valaki felvette.",
          "A jelentkezésed megérkezett. December 24-én találkozunk a Vállalhatatlan kastélyában.",
          "",
          "Személyes jelentkezési kulcs: " + inviteCode,
          "A részleteket az esemény előtt küldjük.",
          "",
          "https://vallalhatatlan.online/karacsony",
          "",
          "V. / Vállalhatatlan",
        ].join("\n"),
        html: '<div style="background:#090909;color:#eee;padding:32px;font-family:Arial,sans-serif;max-width:600px;margin:auto">' +
          '<p style="color:#c7a35f;font-size:11px;letter-spacing:3px">VÁLLALHATATLAN / INTERCOM</p>' +
          '<h1 style="font-size:30px;line-height:1.1">A VONAL MÁSIK VÉGÉN<br>VALAKI FELVETTE.</h1>' +
          '<p>Szia ' + safeNickname + '! A jelentkezésed megérkezett. December 24-én találkozunk a kastélyban.</p>' +
          '<div style="margin:24px 0;padding:16px;border:1px dashed #c7a35f;color:#e3c47e">SZEMÉLYES KULCS: <strong>' + inviteCode + '</strong></div>' +
          '<p>A részleteket az esemény előtt küldjük.</p><p><a style="color:#d7b66e" href="' + baseUrl + '/karacsony">Vissza a kastélyhoz →</a></p>' +
          '<p style="color:#888;font-size:11px;margin-top:32px">V. / Vállalhatatlan</p></div>',
      });

      if (confirmation.error) throw confirmation.error;
      emailSent = true;
      await db.from("event_registrations")
        .update({ confirmation_sent_at: new Date().toISOString() })
        .eq("id", registration.id);
    } catch (emailError) {
      console.error("[karacsony] confirmation email failed after save", emailError);
    }

    try {
      const notification = await resend.emails.send({
        from,
        to: [notifyTo],
        replyTo: normalizedEmail,
        subject: "[KASTÉLY] Új becsöngetés: " + data.nickname,
        text: [
          "Új előjelentkezés érkezett.",
          "Becenév: " + data.nickname,
          "E-mail: " + normalizedEmail,
          "Érkezés: " + data.arrivalMode,
          "Létszám: " + partySize,
          "Érdeklődés: " + data.interests.join(", "),
          "Nyilvános név: " + (data.publicName ? "igen" : "nem"),
          "Kulcs: " + inviteCode,
          "Időpont: " + registration.created_at,
        ].join("\n"),
      });
      if (notification.error) throw notification.error;
      await db.from("event_registrations")
        .update({ notification_sent_at: new Date().toISOString() })
        .eq("id", registration.id);
    } catch (emailError) {
      console.error("[karacsony] admin notification email failed", emailError);
    }
  } else {
    console.error("[karacsony] RESEND_API_KEY or EMAIL_FROM is not configured");
  }

  return NextResponse.json({
    ok: true,
    inviteCode: registration.invite_code,
    emailSent,
  }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
