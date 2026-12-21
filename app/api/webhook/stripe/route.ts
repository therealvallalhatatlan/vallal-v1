import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import Stripe from 'stripe';
import { Resend } from 'resend';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { DEFAULT_PREORDER_CAMPAIGN_SLUG } from '@/lib/shop/preorder';
import { PAID_SPOT_UNLOCK_HOURS } from '@/lib/matricaUnlocks';
import { formatTerminalTelegramMessage, sendTelegramMessage } from '@/lib/telegram';
import { hashTelegramId } from '@/lib/security/hash';
import { trackServerEvent } from '@/lib/siteAnalyticsServer';
import { createBookRegistryToken, hashBookRegistryToken } from '@/lib/bookRegistryTokens';
import { parseBookRegistryQuantity } from '@/lib/bookRegistry';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2025-07-30.basil',
});

const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET!;
const resendApiKey = process.env.RESEND_API_KEY;
const emailFrom = process.env.EMAIL_FROM;
const vaknyulAdminEmail = "therealvallalhatatlan@gmail.com";
const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
const resend = resendApiKey ? new Resend(resendApiKey) : null;

let cachedWebhookSupabase: SupabaseClient | null = null;

type ResolvedOrderIdentity = {
  userId: string | null;
  legacyPublicUserId: string | null;
};

async function resolveOrderIdentity(
  db: SupabaseClient,
  rawValue: string | null,
  customerEmail: string | null,
): Promise<ResolvedOrderIdentity> {
  const trimmed = rawValue?.trim() ?? "";
  const uuidLike = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

  if (trimmed && uuidLike.test(trimmed)) {
    const { data: authById, error: authByIdError } = await db.auth.admin.getUserById(trimmed);
    if (!authByIdError && authById.user?.id) {
      return {
        userId: authById.user.id,
        legacyPublicUserId: null,
      };
    }

    const { data: alias, error: aliasError } = await db
      .from("user_identity_aliases")
      .select("user_id")
      .eq("identity_type", "legacy_user_id")
      .eq("normalized_value", trimmed)
      .eq("confidence", "confirmed")
      .maybeSingle<{ user_id: string }>();

    if (!aliasError && alias?.user_id) {
      return {
        userId: alias.user_id,
        legacyPublicUserId: trimmed,
      };
    }

    const { data: legacyProfile, error: legacyProfileError } = await db
      .from("users")
      .select("id, email")
      .eq("id", trimmed)
      .maybeSingle<{ id: string; email: string }>();

    if (!legacyProfileError && legacyProfile?.email) {
      const { data: authUsers, error: authUsersError } =
        await db.auth.admin.listUsers({ page: 1, perPage: 1000 });

      if (!authUsersError) {
        const normalizedLegacyEmail = legacyProfile.email.trim().toLowerCase();
        const authByEmail = authUsers.users.find(
          (user) => user.email?.trim().toLowerCase() === normalizedLegacyEmail,
        );

        if (authByEmail?.id) {
          return {
            userId: authByEmail.id,
            legacyPublicUserId: trimmed,
          };
        }
      }
    }

    return {
      userId: null,
      legacyPublicUserId: trimmed,
    };
  }

  const normalizedEmail = customerEmail?.trim() ?? "";
  if (normalizedEmail) {
    const normalizedEmailLower = normalizedEmail.toLowerCase();

    const { data: authUsers, error: authUsersError } =
      await db.auth.admin.listUsers({ page: 1, perPage: 1000 });

    if (!authUsersError) {
      const authByEmail = authUsers.users.find(
        (user) => user.email?.trim().toLowerCase() === normalizedEmailLower,
      );

      if (authByEmail?.id) {
        const { data: publicProfile, error: publicProfileError } = await db
          .from("users")
          .select("id")
          .eq("email", normalizedEmail)
          .maybeSingle<{ id: string }>();

        return {
          userId: authByEmail.id,
          legacyPublicUserId:
            !publicProfileError &&
            publicProfile?.id &&
            publicProfile.id !== authByEmail.id
              ? publicProfile.id
              : null,
        };
      }
    }
  }

  return {
    userId: null,
    legacyPublicUserId: null,
  };
}

function getWebhookSupabase(): SupabaseClient | null {
  if (cachedWebhookSupabase) return cachedWebhookSupabase;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('❌ Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for orders webhook logging');
    return null;
  }

  cachedWebhookSupabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      detectSessionInUrl: false,
      autoRefreshToken: false,
    },
  });

  return cachedWebhookSupabase;
}

async function sendTelegramCompletionMessage(input: {
  chatId: string;
  packageLabel: string;
  amount: number;
  currency: string;
  stripeSessionId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!telegramBotToken) {
    console.log('ℹ️ Telegram completion message skipped: TELEGRAM_BOT_TOKEN is not set');
    return { ok: false, error: 'missing_telegram_bot_token' };
  }

  try {
    await sendTelegramMessage({
      token: telegramBotToken,
      chatId: input.chatId,
      text: formatTerminalTelegramMessage({
        statuses: ['SYS_OK', 'DATA_ENCRYPTED'],
        lines: [
          `Package: ${input.packageLabel}`,
          `Amount: ${input.amount} ${input.currency.toUpperCase()}`,
          `Receipt Ref: ${input.stripeSessionId}`,
        ],
        cleanupPrompt: '[AUTO_CLEANUP] Clear local chat excerpt after delivery coordination.',
      }),
    });

    console.log(`✅ Telegram completion message sent for Stripe session ${input.stripeSessionId}`);
    return { ok: true };
  } catch (error) {
    console.error('⚠️ Telegram completion message error:', error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'telegram_send_failed',
    };
  }
}

async function sendTelegramPaymentIntentCompletionMessage(input: {
  chatId: string;
  packageLabel: string;
  amount: number;
  currency: string;
  stripePaymentIntentId: string;
}) {
  return sendTelegramCompletionMessage({
    chatId: input.chatId,
    packageLabel: input.packageLabel,
    amount: input.amount,
    currency: input.currency,
    stripeSessionId: input.stripePaymentIntentId,
  });
}

type OrderItemRow = {
  product_code: string;
  quantity: number;
};

const VALID_ORDER_DELIVERY_TYPES = new Set([
  "dead_drop",
  "anonymous_locker",
  "personal",
  "hu_shipping",
  "eu_shipping",
  "global_shipping",
]);

function resolveOrderDeliveryType(metadata: Record<string, string>): string {
  // The current shop checkout writes deliveryMethod; older flows may still
  // write delivery_type. Prefer the explicit checkout selection when present.
  const checkoutMethod = metadata.deliveryMethod ?? metadata.delivery_method;

  switch (checkoutMethod) {
    case "dead-drop":
    case "dead_drop":
      return "dead_drop";
    case "postaautomata":
    case "automata":
      return "hu_shipping";
    case "eu":
      return "eu_shipping";
    case "personal":
      return "personal";
    case "global":
      return "global_shipping";
  }

  const legacyDeliveryType = metadata.delivery_type;
  if (legacyDeliveryType && VALID_ORDER_DELIVERY_TYPES.has(legacyDeliveryType)) {
    return legacyDeliveryType;
  }

  return "dead_drop";
}

function sanitizeOrderMetadata(metadata: Record<string, string>) {
  const {
    telegram_chat_id: _telegramChatId,
    telegram_user_id: _telegramUserId,
    telegram_user_ephemeral: _telegramUserEphemeral,
    ...safeMetadata
  } = metadata;

  return safeMetadata;
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildThankYouEmailHtml(customerEmail: string, orderReference: string) {
  const safeEmail = escapeHtml(customerEmail);
  const safeOrderReference = escapeHtml(orderReference);

  return `
    <div style="margin:0;background:#050505;color:#f4f4f4;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;padding:32px;line-height:1.65;">
      <div style="max-width:640px;margin:0 auto;border:1px solid #2a2a2a;background:#0b0b0b;padding:28px;">
        <div style="color:#8dff7a;font-size:12px;letter-spacing:.18em;text-transform:uppercase;margin-bottom:12px;">[CONFIRMATION]</div>
        <h1 style="margin:0 0 16px;font-size:24px;color:#ffffff;">Köszönjük a rendelést!</h1>
        <p style="margin:0 0 16px;color:#d6d6d6;">Megkaptuk a rendelésedet, és hamarosan felvesszük veled a kapcsolatot a további részletekkel kapcsolatban.</p>
        <div style="border-top:1px solid #222;padding-top:14px;color:#9f9f9f;font-size:12px;">
          <div>Email: ${safeEmail}</div>
          <div>Referencia: ${safeOrderReference}</div>
        </div>
      </div>
    </div>
  `;
}

async function sendCheckoutSessionEmail(session: Stripe.Checkout.Session, subject: string, html: string) {
  const customerEmail = session.customer_details?.email;

  if (!customerEmail) {
    console.warn(`⚠️ Skipping email notification for session ${session.id}: customer_details.email missing`);
    return false;
  }

  if (!resend || !emailFrom) {
    console.warn(`⚠️ Skipping email notification for session ${session.id}: missing Resend configuration`);
    return false;
  }

  try {
    const { data, error } = await resend.emails.send({
      from: emailFrom,
      to: [customerEmail],
      subject,
      html,
    });

    if (error) {
      console.error(`⚠️ Email notification rejected for Stripe session ${session.id}:`, error);
      return false;
    }

    if (!data?.id) {
      console.error(`⚠️ Email notification returned no message ID for Stripe session ${session.id}`);
      return false;
    }

    console.log(`✅ Email notification accepted by Resend for Stripe session ${session.id} to ${customerEmail} (email ${data.id})`);
    return true;
  } catch (error) {
    console.error(`⚠️ Email notification failed for Stripe session ${session.id}:`, error);
    return false;
  }
}

function formatVaknyulAdminValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Igen" : "Nem";
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function formatVaknyulAdminAmount(amountMinor: number, currency: string): string {
  const normalizedCurrency = currency.toLowerCase();
  const amount = amountMinor / 100;
  try {
    return new Intl.NumberFormat("hu-HU", {
      style: "currency",
      currency: normalizedCurrency.toUpperCase(),
      maximumFractionDigits: normalizedCurrency === "huf" ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString("hu-HU")} ${normalizedCurrency.toUpperCase()}`;
  }
}

async function sendVaknyulAdminNotification(
  session: Stripe.Checkout.Session,
  shopOrderId: string,
  stripeEventId: string,
): Promise<boolean> {
  const sessionMetadata = session.metadata ?? {};
  if (
    sessionMetadata.campaign !== "vaknyul-2026" ||
    sessionMetadata.product_id !== "vaknyul-2026"
  ) {
    return true;
  }

  const db = supabaseAdmin();
  const { data: order, error: orderError } = await db
    .from("shop_orders")
    .select("id, order_type, status, currency, subtotal_amount, customer_email, stripe_checkout_session_id, stripe_payment_intent_id, metadata, created_at, paid_at")
    .eq("id", shopOrderId)
    .maybeSingle<{
      id: string;
      order_type: string;
      status: string;
      currency: string;
      subtotal_amount: number;
      customer_email: string | null;
      stripe_checkout_session_id: string | null;
      stripe_payment_intent_id: string | null;
      metadata: Record<string, unknown> | null;
      created_at: string;
      paid_at: string | null;
    }>();

  if (orderError || !order) {
    console.error("[vaknyul-2026] admin notification could not load shop order", {
      shopOrderId,
      error: orderError,
    });
    return false;
  }

  const storedMetadata = order.metadata ?? {};
  if (typeof storedMetadata.adminNotificationSentAt === "string") {
    console.log("[vaknyul-2026] admin notification already sent", {
      shopOrderId,
      sentAt: storedMetadata.adminNotificationSentAt,
    });
    return true;
  }

  const { data: items, error: itemsError } = await db
    .from("shop_order_items")
    .select("product_id, product_type, product_name, variant_id, quantity, unit_amount, preorder_campaign_slug, metadata")
    .eq("order_id", shopOrderId)
    .order("created_at", { ascending: true });

  if (itemsError) {
    console.error("[vaknyul-2026] admin notification could not load order items", {
      shopOrderId,
      error: itemsError,
    });
  }

  if (!resend || !emailFrom) {
    console.error("[vaknyul-2026] admin notification skipped: Resend configuration is missing", {
      shopOrderId,
      hasResendApiKey: Boolean(resendApiKey),
      hasEmailFrom: Boolean(emailFrom),
    });
    return false;
  }

  const metadata: Record<string, unknown> = {
    ...storedMetadata,
    ...sessionMetadata,
  };
  const metadataLabels: Record<string, string> = {
    campaign: "Kampány",
    source: "Forrás",
    orderFor: "Kinek készül",
    recipientName: "Címzett neve",
    profile: "Stílus / profil",
    profileDetails: "Címzett leírása",
    ownedBooks: "Már meglévő kötetek",
    deliveryMethod: "Kézbesítési mód",
    city: "Város / átadási körzet",
    pickupPoint: "Kiválasztott átvételi pont",
    distributionCellId: "Disztrónyúl pont azonosítója",
    pickupPointId: "Foxpost pont azonosítója",
    pickupPointName: "Foxpost automata neve",
    pickupPointAddress: "Foxpost automata címe",
    pickupPointZip: "Foxpost irányítószám",
    pickupPointCity: "Foxpost város",
    pickupPointVariant: "Foxpost automata típusa",
    giftMessage: "Csomagba kért üzenet",
    customerName: "Megrendelő neve",
    customerPhone: "Telefonszám",
    consentAt: "Adatkezelési hozzájárulás időpontja",
    totalAmountHuf: "Végösszeg (HUF)",
    shippingAmountHuf: "Szállítási díj (HUF)",
    totalAmount: "Stripe által rögzített összeg",
    shippingAmount: "Stripe szállítási összeg",
  };

  const metadataRows = Object.entries(metadata)
    .filter(([key]) => !key.startsWith("adminNotification"))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `
      <tr>
        <td style="padding:9px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;vertical-align:top;">${escapeHtml(metadataLabels[key] ?? key)}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;">${escapeHtml(formatVaknyulAdminValue(value))}</td>
      </tr>
    `).join("");

  const currency = order.currency || session.currency || "huf";
  const totalAmount = formatVaknyulAdminAmount(
    order.subtotal_amount ?? session.amount_total ?? 0,
    currency,
  );
  const customerEmail =
    order.customer_email ??
    session.customer_details?.email ??
    session.customer_email ??
    "—";
  const customerName =
    formatVaknyulAdminValue(metadata.customerName ?? session.customer_details?.name);
  const customerPhone =
    formatVaknyulAdminValue(metadata.customerPhone ?? session.customer_details?.phone);
  const paymentIntentId =
    order.stripe_payment_intent_id ??
    (typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null);
  const itemRows = (items ?? []).map((item) => {
    const lineTotal = item.unit_amount * item.quantity;
    return `
      <tr>
        <td style="padding:9px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;">${escapeHtml(item.product_name)}<br><span style="color:#737373;font-size:10px;">${escapeHtml(item.product_id)} · ${escapeHtml(item.product_type)}${item.variant_id ? " · " + escapeHtml(item.variant_id) : ""}</span></td>
        <td style="padding:9px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;text-align:center;">${item.quantity}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;text-align:right;">${escapeHtml(formatVaknyulAdminAmount(item.unit_amount, currency))}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;text-align:right;">${escapeHtml(formatVaknyulAdminAmount(lineTotal, currency))}</td>
      </tr>
    `;
  }).join("");

  const createdAt = new Date(order.created_at).toLocaleString("hu-HU", { timeZone: "Europe/Budapest" });
  const paidAt = order.paid_at
    ? new Date(order.paid_at).toLocaleString("hu-HU", { timeZone: "Europe/Budapest" })
    : new Date().toLocaleString("hu-HU", { timeZone: "Europe/Budapest" });
  const shippingDetails = (session as Stripe.Checkout.Session & {
    shipping_details?: {
      name?: string | null;
      phone?: string | null;
      address?: Stripe.Address | null;
    } | null;
  }).shipping_details;
  const shippingDetailsText = shippingDetails
    ? formatVaknyulAdminValue(shippingDetails)
    : "Nincs külön szállítási cím megadva.";

  const html = `
    <div style="margin:0;background:#050706;color:#f4f4f5;font-family:Arial,Helvetica,sans-serif;padding:28px 14px;line-height:1.55;">
      <div style="max-width:760px;margin:0 auto;border:1px solid #333;background:#0b0d0b;padding:24px;">
        <p style="margin:0 0 8px;color:#bef264;font-family:monospace;font-size:11px;letter-spacing:.18em;">VÁLLALHATATLAN // VAKNYÚL 2026</p>
        <h1 style="margin:0 0 8px;color:#fff;font-size:25px;">Új, sikeresen kifizetett rendelés</h1>
        <p style="margin:0 0 22px;color:#a3a3a3;font-size:13px;">A Stripe fizetés sikeres, a rendelés bekerült a webshop adatbázisába.</p>

        <div style="margin-bottom:20px;padding:15px;border:1px solid #3f4b2d;background:#131a0d;">
          <div style="color:#a3a3a3;font-size:10px;letter-spacing:.12em;text-transform:uppercase;">Fizetendő / kifizetve</div>
          <div style="margin-top:5px;color:#d9f99d;font-size:28px;font-weight:bold;">${escapeHtml(totalAmount)}</div>
          <div style="margin-top:5px;color:#a3a3a3;font-size:11px;">Státusz: ${escapeHtml(order.status)} · Fizetési állapot: ${escapeHtml(session.payment_status)}</div>
        </div>

        <h2 style="margin:22px 0 8px;color:#d9f99d;font-size:15px;">Rendelés és fizetés</h2>
        <table role="presentation" style="width:100%;border-collapse:collapse;">
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">Webshop rendelés ID</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;overflow-wrap:anywhere;">${escapeHtml(order.id)}</td></tr>
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">Rendelés létrejött</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;">${escapeHtml(createdAt)}</td></tr>
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">Fizetés időpontja</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;">${escapeHtml(paidAt)}</td></tr>
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">Megrendelő neve</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;">${escapeHtml(customerName)}</td></tr>
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">E-mail</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;">${escapeHtml(customerEmail)}</td></tr>
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">Telefonszám</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:12px;">${escapeHtml(customerPhone)}</td></tr>
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">Stripe Checkout Session</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:11px;overflow-wrap:anywhere;">${escapeHtml(session.id)}</td></tr>
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">Stripe Payment Intent</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:11px;overflow-wrap:anywhere;">${escapeHtml(paymentIntentId ?? "—")}</td></tr>
          <tr><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#9ca3af;font-size:12px;">Stripe webhook event</td><td style="padding:8px 10px;border-bottom:1px solid #252525;color:#f4f4f5;font-size:11px;overflow-wrap:anywhere;">${escapeHtml(stripeEventId)}</td></tr>
        </table>

        <h2 style="margin:22px 0 8px;color:#d9f99d;font-size:15px;">Termékek</h2>
        <table role="presentation" style="width:100%;border-collapse:collapse;">
          <thead><tr>
            <th style="padding:8px 10px;color:#9ca3af;font-size:10px;text-align:left;">Termék</th>
            <th style="padding:8px 10px;color:#9ca3af;font-size:10px;text-align:center;">Db</th>
            <th style="padding:8px 10px;color:#9ca3af;font-size:10px;text-align:right;">Egységár</th>
            <th style="padding:8px 10px;color:#9ca3af;font-size:10px;text-align:right;">Összesen</th>
          </tr></thead>
          <tbody>${itemRows || '<tr><td colspan="4" style="padding:10px;color:#fca5a5;font-size:12px;">A terméksorok nem voltak lekérdezhetők.</td></tr>'}</tbody>
        </table>

        <h2 style="margin:22px 0 8px;color:#d9f99d;font-size:15px;">A rendelési űrlap összes válasza</h2>
        <table role="presentation" style="width:100%;border-collapse:collapse;"><tbody>${metadataRows}</tbody></table>

        <h2 style="margin:22px 0 8px;color:#d9f99d;font-size:15px;">Szállítási adatok</h2>
        <div style="padding:12px;border:1px solid #252525;color:#d4d4d8;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;">${escapeHtml(shippingDetailsText)}</div>

        <p style="margin:24px 0 0;border-top:1px solid #252525;padding-top:14px;color:#737373;font-family:monospace;font-size:10px;">Automatikus értesítés · VÁLLALHATATLAN / VAKNYÚL 2026</p>
      </div>
    </div>
  `;

  const { data: emailData, error: emailError } = await resend.emails.send({
    from: emailFrom,
    to: [vaknyulAdminEmail],
    subject: `[VAKNYÚL / ÚJ RENDELÉS] ${totalAmount} · ${order.id.slice(0, 8)}`,
    html,
  });

  if (emailError || !emailData?.id) {
    const failureMessage = emailError?.message ?? "Resend did not return an email ID";
    console.error("[vaknyul-2026] admin email failed", {
      shopOrderId,
      recipient: vaknyulAdminEmail,
      error: emailError,
      hasEmailId: Boolean(emailData?.id),
    });

    const { error: metadataUpdateError } = await db
      .from("shop_orders")
      .update({
        metadata: {
          ...storedMetadata,
          adminNotificationLastAttemptAt: new Date().toISOString(),
          adminNotificationLastError: failureMessage,
        },
      })
      .eq("id", shopOrderId);

    if (metadataUpdateError) {
      console.error("[vaknyul-2026] failed to persist admin email error", metadataUpdateError);
    }
    return false;
  }

  const sentAt = new Date().toISOString();
  const { error: sentMetadataError } = await db
    .from("shop_orders")
    .update({
      metadata: {
        ...storedMetadata,
        adminNotificationSentAt: sentAt,
        adminNotificationEmailId: emailData.id,
        adminNotificationRecipient: vaknyulAdminEmail,
      },
    })
    .eq("id", shopOrderId);

  if (sentMetadataError) {
    console.error("[vaknyul-2026] admin email sent but delivery marker could not be saved", {
      shopOrderId,
      emailId: emailData.id,
      error: sentMetadataError,
    });
  }

  console.log("[vaknyul-2026] admin order email accepted by Resend", {
    shopOrderId,
    recipient: vaknyulAdminEmail,
    emailId: emailData.id,
  });
  return true;
}

async function sendTelegramAccessGrantMessage(input: {
  chatId: string;
  sessionId: string;
  email?: string | null;
}) {
  if (!telegramBotToken) {
    console.warn(`⚠️ Telegram access grant skipped for session ${input.sessionId}: TELEGRAM_BOT_TOKEN missing`);
    return false;
  }

  try {
    await sendTelegramMessage({
      token: telegramBotToken,
      chatId: input.chatId,
      text: [
        '[ACCESS_GRANTED]',
        'Tranzakció sikeres.',
        `Hozzáférési PIN: ${process.env.ADMIN_DASHBOARD_PIN?.trim() ?? 'n/a'}`,
        'Használd a PIN-kódot a terminal login felületen.',
        `Referencia: ${input.sessionId}`,
      ].join('\n'),
    });

    console.log(`✅ Telegram access grant sent for Stripe session ${input.sessionId}`);
    return true;
  } catch (error) {
    console.error(`⚠️ Telegram access grant failed for Stripe session ${input.sessionId}:`, error);
    return false;
  }
}

async function handleCheckoutSessionNotifications(session: Stripe.Checkout.Session) {
  const metadata = session.metadata ?? {};
  const isTelegramOrder = Boolean(metadata.telegram_chat_id || metadata.src === 'telegram');
  const orderReference = session.id;

  if (isTelegramOrder) {
    const pin = process.env.ADMIN_DASHBOARD_PIN?.trim();
    if (!pin) {
      console.warn(`⚠️ Telegram order ${session.id} completed but ADMIN_DASHBOARD_PIN is missing`);
      return;
    }

    const telegramChatId = metadata.telegram_chat_id;
    if (telegramChatId) {
      await sendTelegramAccessGrantMessage({
        chatId: telegramChatId,
        sessionId: session.id,
      });
    } else {
      console.warn(`⚠️ Telegram metadata indicated telegram origin but telegram_chat_id is missing for session ${session.id}`);
    }

    return;
  }

  const customerEmail = session.customer_details?.email;
  if (!customerEmail) {
    console.warn(`⚠️ Standard checkout session ${session.id} has no customer_details.email; skipping thank-you email`);
    return;
  }

  await sendCheckoutSessionEmail(
    session,
    '[CONFIRMATION] Köszönjük a rendelést!',
    buildThankYouEmailHtml(customerEmail, orderReference),
  );
}

async function maybeIssueBookRegistryEntitlements(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return;

  const metadata = session.metadata ?? {};
  const declaredEdition = String(metadata.book_registry_edition ?? '').trim().toLowerCase();
  const product = String(metadata.product_id ?? metadata.orderType ?? metadata.type ?? '').trim().toLowerCase();

  // Legacy numbered_copy identifies a physical inventory slot, not just an edition.
  // Keep it out of automatic allocation until its printed serial is reconciled.
  if (product === 'numbered_copy') return;

  const requestedEditions: Array<{ editionCode: 'book_1' | 'book_2'; quantity: number }> = [];
  for (const editionCode of ['book_1', 'book_2'] as const) {
    const quantityValue = metadata['book_registry_' + editionCode + '_quantity'];
    if (typeof quantityValue === 'string' && quantityValue.trim()) {
      requestedEditions.push({
        editionCode,
        quantity: parseBookRegistryQuantity(quantityValue),
      });
    }
  }

  // The simple Volume I checkout predates per-edition quantity fields.
  // Honour its server-authored edition + quantity metadata when there are no
  // per-edition quantities on the checkout session.
  if (requestedEditions.length === 0 && ['book_1', 'book_2'].includes(declaredEdition)) {
    requestedEditions.push({
      editionCode: declaredEdition as 'book_1' | 'book_2',
      quantity: parseBookRegistryQuantity(metadata.book_registry_quantity),
    });
  }

  // Compatibility for old, unambiguous Volume II checkouts only.
  if (requestedEditions.length === 0 && ['book_ii', 'book_2', 'book-2', 'book-ii'].includes(product)) {
    requestedEditions.push({
      editionCode: 'book_2',
      quantity: parseBookRegistryQuantity(metadata.book_registry_quantity),
    });
  }
  if (requestedEditions.length === 0) return;

  const customerEmail = session.customer_details?.email?.trim();
  if (!customerEmail) {
    console.warn('[book-registry] Paid book order has no customer email; admin follow-up required.');
    return;
  }

  if (!resend || !emailFrom) {
    console.error('[book-registry] Entitlement was not created because Resend configuration is missing.');
    return;
  }

  const db = supabaseAdmin();
  const origin = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.vallalhatatlan.online').replace(/\/+$/, '');

  for (const requested of requestedEditions) {
    const { editionCode, quantity } = requested;
    const { data: edition, error: editionError } = await db
      .from('book_editions')
      .select('id,code,title')
      .eq('code', editionCode)
      .single();

    if (editionError || !edition) {
      console.error('[book-registry] Edition lookup failed; paid order was not given a registry token.', editionError?.message);
      continue;
    }

    for (let index = 1; index <= quantity; index += 1) {
      const sourceReference = 'stripe:' + session.id + ':' + editionCode + ':' + index;
      const { data: existing, error: existingError } = await db
        .from('book_registry_entitlements')
        .select('id')
        .eq('source_type', 'purchase')
        .eq('source_reference', sourceReference)
        .maybeSingle();

      if (existingError) {
        console.error('[book-registry] Could not check purchase idempotency; skipping edition entitlement.', existingError.message);
        break;
      }
      if (existing) continue;

      const token = createBookRegistryToken();
      const { data: entitlement, error: insertError } = await db
        .from('book_registry_entitlements')
        .insert({
          edition_id: edition.id,
          token_hash: hashBookRegistryToken(token),
          source_type: 'purchase',
          source_reference: sourceReference,
          status: 'pending',
        })
        .select('id')
        .single();

      if (insertError || !entitlement) {
        // A concurrent webhook retry can win the unique source_reference index.
        if (insertError?.code === '23505') continue;
        console.error('[book-registry] Could not create purchase entitlement.', insertError?.message);
        continue;
      }

      const claimPath = editionCode === 'book_2' ? '/konyv-2-qr' : '/konyv-1-qr';
      const claimUrl = origin + claimPath + '#claim=' + encodeURIComponent(token);
      try {
        const { error: emailError } = await resend.emails.send({
          from: emailFrom,
          to: [customerEmail],
          subject: 'Regisztráld a Vállalhatatlan könyvpéldányodat',
          html: '<div style="background:#09090b;color:#f4f4f5;padding:28px;font-family:Arial,sans-serif;max-width:560px;margin:auto">' +
            '<p style="font-size:11px;letter-spacing:.2em;color:#a3e635;text-transform:uppercase">Vállalhatatlan / könyvregisztráció</p>' +
            '<h1 style="font-size:25px">A példányodnak mostantól saját nyoma lehet.</h1>' +
            '<p style="color:#d4d4d8;line-height:1.6">A vásárlásodhoz tartozó egyszer használható regisztrációs jogosultság elkészült a(z) ' + edition.title + ' kiadáshoz.</p>' +
            '<p style="margin:26px 0"><a href="' + claimUrl + '" style="background:#d9f99d;color:#18181b;text-decoration:none;font-weight:bold;padding:13px 18px;border-radius:5px;display:inline-block">Könyvpéldány regisztrálása</a></p>' +
            '<p style="font-size:12px;color:#a1a1aa;line-height:1.5">A linket kezeld személyes jogosultságként. Belépés után a rendszer a fiókodhoz kapcsolja a példányt. A térképes megjelenítés külön hozzájárulást igényel.</p>' +
            '</div>',
        });
        if (emailError) {
          const { error: revokeError } = await db
            .from('book_registry_entitlements')
            .update({ status: 'revoked' })
            .eq('id', entitlement.id)
            .eq('status', 'pending');
          console.error('[book-registry] Email API rejected registry token; token revoked for admin replacement.', emailError.message, revokeError?.message);
        }
      } catch (error) {
        const { error: revokeError } = await db
          .from('book_registry_entitlements')
          .update({ status: 'revoked' })
          .eq('id', entitlement.id)
          .eq('status', 'pending');
        console.error('[book-registry] Email send failed; token revoked for admin replacement.', error, revokeError?.message);
      }
    }
  }
}
type PaidOrderResult = {
  ok: boolean;
  paymentMismatch?: boolean;
  reason?: string;
};

async function upsertPaidOrderFromSession(
  session: Stripe.Checkout.Session,
): Promise<PaidOrderResult> {
  const db = getWebhookSupabase();
  if (!db) return { ok: false, reason: 'missing_database_configuration' };

  const metadata = session.metadata ?? {};
  const productId = metadata.product_id ?? metadata.productId ?? 'unknown';
  if (productId === 'unknown') {
    console.warn(`⚠️ Missing product_id metadata for Stripe session ${session.id}`);
  }

  const telegramChatId = metadata.telegram_chat_id ?? null;
  const legacyUserIdRaw = metadata.user_uuid ?? metadata.telegram_user_id ?? telegramChatId ?? null;
  const orderIdentity = await resolveOrderIdentity(
    db,
    legacyUserIdRaw,
    session.customer_details?.email ?? null,
  );

  const rawTelegramIdentity = metadata.telegram_user_ephemeral ?? metadata.telegram_user_id ?? telegramChatId ?? null;
  const anonymizedUserHash = rawTelegramIdentity ? hashTelegramId(String(rawTelegramIdentity)) : null;
  const deliveryType = resolveOrderDeliveryType(metadata);
  const distributionCellId =
    deliveryType === "personal"
    && typeof metadata.distributionCellId === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(metadata.distributionCellId)
      ? metadata.distributionCellId
      : null;
  const packageLabel = metadata.distributionProductName ?? metadata.package_label ?? metadata.product_alias ?? productId;
  const stripeAmountMinor = typeof session.amount_total === 'number' ? session.amount_total : null;
  const currency = (session.currency ?? 'huf').toLowerCase();
  const safeMetadata = sanitizeOrderMetadata(metadata);
  const shippingDetails = (session as Stripe.Checkout.Session & {
    shipping_details?: {
      name?: string | null;
      phone?: string | null;
      address?: Stripe.Address | null;
    } | null;
  }).shipping_details;

  const shippingAddress = shippingDetails
    ? {
        name: shippingDetails.name ?? null,
        phone: shippingDetails.phone ?? null,
        address: shippingDetails.address ?? null,
      }
    : null;

  const isLegBelsoKor = metadata.type === 'legbelso-kor';
  let amount = stripeAmountMinor ?? 0;

  if (isLegBelsoKor) {
    if (session.payment_status !== 'paid') {
      console.warn(`⚠️ Leg Belső Kör session ${session.id} is not paid; refusing finalization`);
      return { ok: false, reason: 'session_not_paid' };
    }

    const expectedAmountHuf = Number.parseInt(
      metadata.expected_amount_huf ?? metadata.amount_huf ?? '',
      10,
    );
    const expectedStripeAmountMinor = Number.parseInt(
      metadata.expected_stripe_amount_minor ?? '',
      10,
    );
    const expectedMinor =
      Number.isInteger(expectedStripeAmountMinor) && expectedStripeAmountMinor > 0
        ? expectedStripeAmountMinor
        : Number.isInteger(expectedAmountHuf) && expectedAmountHuf > 0
          ? expectedAmountHuf * 100
          : null;

    const amountMismatch =
      !Number.isInteger(expectedAmountHuf) ||
      expectedAmountHuf < 15000 ||
      expectedAmountHuf > 1000000 ||
      expectedMinor === null ||
      stripeAmountMinor === null ||
      stripeAmountMinor !== expectedMinor;

    if (amountMismatch) {
      const actualAmountHuf =
        stripeAmountMinor !== null && Number.isInteger(stripeAmountMinor)
          ? stripeAmountMinor / 100
          : null;

      const mismatchMetadata = {
        ...safeMetadata,
        payment_mismatch: 'true',
        expected_amount_huf: Number.isInteger(expectedAmountHuf) ? String(expectedAmountHuf) : '',
        actual_amount_huf: actualAmountHuf !== null ? String(actualAmountHuf) : '',
        expected_stripe_amount_minor: expectedMinor !== null ? String(expectedMinor) : '',
        actual_stripe_amount_minor: stripeAmountMinor !== null ? String(stripeAmountMinor) : '',
      };

      console.error(`❌ Leg Belső Kör payment mismatch for session ${session.id}`, {
        expectedAmountHuf,
        expectedStripeAmountMinor: expectedMinor,
        actualStripeAmountMinor: stripeAmountMinor,
        actualAmountHuf,
      });

      const { error: mismatchUpsertError } = await db
        .from('orders')
        .upsert(
          {
            stripe_session_id: session.id,
            user_id: orderIdentity.userId,
            legacy_public_user_id: orderIdentity.legacyPublicUserId,
            telegram_chat_id: telegramChatId,
            anonymized_user_hash: anonymizedUserHash,
            product_id: productId,
            delivery_type: deliveryType,
            amount: stripeAmountMinor ?? 0,
            currency,
            status: 'pending',
            customer_email: session.customer_details?.email ?? null,
            customer_name: session.customer_details?.name ?? null,
            shipping_address: shippingAddress,
            metadata: mismatchMetadata,
          },
          { onConflict: 'stripe_session_id' },
        );

      if (mismatchUpsertError) {
        console.error(
          `❌ Failed to persist Leg Belső Kör payment mismatch for Stripe session ${session.id}:`,
          mismatchUpsertError,
        );
      }

      return {
        ok: false,
        paymentMismatch: true,
        reason: 'stripe_amount_mismatch',
      };
    }

    amount = expectedMinor!;
  }

  const { data: upsertedOrder, error } = await db
    .from('orders')
    .upsert(
      {
        stripe_session_id: session.id,
        user_id: orderIdentity.userId,
        legacy_public_user_id: orderIdentity.legacyPublicUserId,
        telegram_chat_id: telegramChatId,
        anonymized_user_hash: anonymizedUserHash,
        product_id: productId,
        delivery_type: deliveryType,
        ...(distributionCellId ? {
          distribution_cell_id: distributionCellId,
          distribution_fulfillment_method: 'personal',
          distribution_commission_huf: 0,
          distribution_product_name: packageLabel,
        } : {}),
        amount,
        currency,
        status: 'paid',
        customer_email: session.customer_details?.email ?? null,
        customer_name: session.customer_details?.name ?? null,
        shipping_address: shippingAddress,
        metadata: safeMetadata,
      },
      { onConflict: 'stripe_session_id' },
    )
    .select('id, telegram_sent_at, telegram_send_attempts')
    .single<{
      id: string;
      telegram_sent_at: string | null;
      telegram_send_attempts: number;
    }>();

  if (error) {
    console.error(`❌ Failed to upsert order for Stripe session ${session.id}:`, error);
    return { ok: false, reason: 'orders_upsert_failed' };
  }

  console.log(`✅ Orders table upserted for Stripe session ${session.id}`);

  if (!telegramChatId || !telegramBotToken) {
    return { ok: true };
  }

  if (upsertedOrder?.telegram_sent_at) {
    console.log(`ℹ️ Telegram confirmation already sent for Stripe session ${session.id}`);
    return { ok: true };
  }

  const sendResult = await sendTelegramCompletionMessage({
    chatId: telegramChatId,
    packageLabel,
    amount,
    currency,
    stripeSessionId: session.id,
  });

  const nextAttempts = Number(upsertedOrder?.telegram_send_attempts ?? 0) + 1;

  if (sendResult.ok) {
    const { error: sentUpdateError } = await db
      .from('orders')
      .update({
        telegram_sent_at: new Date().toISOString(),
        telegram_send_error: null,
        telegram_send_attempts: nextAttempts,
      })
      .eq('stripe_session_id', session.id);

    if (sentUpdateError) {
      console.error(`⚠️ Telegram sent, but orders update failed for ${session.id}:`, sentUpdateError);
    }
    return;
  }

  const { error: failedUpdateError } = await db
    .from('orders')
    .update({
      telegram_send_error: sendResult.error,
      telegram_send_attempts: nextAttempts,
    })
    .eq('stripe_session_id', session.id);

  if (failedUpdateError) {
    console.error(`⚠️ Failed to persist Telegram error for ${session.id}:`, failedUpdateError);
  }

  return { ok: true };
}

async function upsertPaidOrderFromPaymentIntent(paymentIntent: Stripe.PaymentIntent) {
  const db = getWebhookSupabase();
  if (!db) return;

  const metadata = paymentIntent.metadata ?? {};
  const productId = metadata.product_id ?? metadata.telegram_product_id ?? 'multi_cart';
  const telegramChatId = metadata.telegram_chat_id ?? null;
  const legacyUserIdRaw = metadata.user_uuid ?? metadata.telegram_user_id ?? telegramChatId ?? null;
  const orderIdentity = await resolveOrderIdentity(db, legacyUserIdRaw, null);
  const orderId = metadata.order_id ?? null;
  const amount = typeof paymentIntent.amount_received === 'number'
    ? paymentIntent.amount_received
    : typeof paymentIntent.amount === 'number'
      ? paymentIntent.amount
      : 0;
  const currency = (paymentIntent.currency ?? 'huf').toLowerCase();
  const fallbackLabel = metadata.cart_summary ?? metadata.product_code ?? metadata.telegram_product_code ?? productId;
  const safeMetadata = sanitizeOrderMetadata(metadata);

  type OrderRow = {
    id: string;
    telegram_sent_at: string | null;
    telegram_send_attempts: number;
  };

  let orderRecord: OrderRow | null = null;

  if (orderId) {
    const { data: updatedOrder, error: updateError } = await db
      .from('orders')
      .update({
        stripe_session_id: paymentIntent.id,
        user_id: orderIdentity.userId,
        legacy_public_user_id: orderIdentity.legacyPublicUserId,
        telegram_chat_id: telegramChatId,
        status: 'paid',
        amount,
        currency,
        metadata: safeMetadata,
      })
      .eq('id', orderId)
      .select('id, telegram_sent_at, telegram_send_attempts')
      .single<OrderRow>();

    if (!updateError && updatedOrder) {
      orderRecord = updatedOrder;
    } else {
      console.error(`❌ Failed to update existing Telegram order ${orderId}:`, updateError);
    }
  }

  if (!orderRecord) {
    const { data: upsertedOrder, error } = await db
      .from('orders')
      .upsert(
        {
          stripe_session_id: paymentIntent.id,
          user_id: orderIdentity.userId,
          legacy_public_user_id: orderIdentity.legacyPublicUserId,
          telegram_chat_id: telegramChatId,
          anonymized_user_hash: metadata.telegram_user_hash ?? null,
          product_id: productId,
          delivery_type: 'dead_drop',
          amount,
          currency,
          status: 'paid',
          customer_email: null,
          customer_name: null,
          shipping_address: null,
          metadata: safeMetadata,
        },
        { onConflict: 'stripe_session_id' },
      )
      .select('id, telegram_sent_at, telegram_send_attempts')
      .single<OrderRow>();

    if (error || !upsertedOrder) {
      console.error(`❌ Failed to upsert Telegram order for PaymentIntent ${paymentIntent.id}:`, error);
      return;
    }

    orderRecord = upsertedOrder;
  }

  let packageLabel = fallbackLabel;
  if (orderRecord?.id) {
    const { data: orderItems, error: itemsError } = await db
      .from('order_items')
      .select('product_code, quantity')
      .eq('order_id', orderRecord.id)
      .order('created_at', { ascending: true })
      .returns<OrderItemRow[]>();

    if (!itemsError && orderItems && orderItems.length > 0) {
      packageLabel = orderItems.map((item) => `${item.product_code} x${item.quantity}`).join(', ');
    }
  }

  if (!telegramChatId || !telegramBotToken) {
    return;
  }

  if (orderRecord?.telegram_sent_at) {
    return;
  }

  const sendResult = await sendTelegramPaymentIntentCompletionMessage({
    chatId: telegramChatId,
    packageLabel,
    amount,
    currency,
    stripePaymentIntentId: paymentIntent.id,
  });

  const nextAttempts = Number(orderRecord?.telegram_send_attempts ?? 0) + 1;

  if (sendResult.ok) {
    await db
      .from('orders')
      .update({
        telegram_sent_at: new Date().toISOString(),
        telegram_send_error: null,
        telegram_send_attempts: nextAttempts,
      })
      .eq('id', orderRecord.id);
    return;
  }

  await db
    .from('orders')
    .update({
      telegram_send_error: sendResult.error,
      telegram_send_attempts: nextAttempts,
    })
    .eq('id', orderRecord.id);
}

function generateVoucherCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = () => alphabet[Math.floor(Math.random() * alphabet.length)] ?? 'X';
  return `PH-${pick()}${pick()}${pick()}${pick()}-${pick()}${pick()}${pick()}${pick()}`;
}

async function sendPhantomVoucherEmail(input: {
  to: string;
  voucherCode: string;
  credits: number;
  shadowSessionId: string;
}) {
  if (!resendApiKey || !emailFrom) {
    console.warn('⚠️ Phantom voucher email skipped: RESEND_API_KEY or EMAIL_FROM missing');
    return false;
  }

  const resend = new Resend(resendApiKey);
  await resend.emails.send({
    from: emailFrom,
    to: [input.to],
    subject: `Phantom Titkos Jelszo (+${input.credits} kredit)`,
    text: [
      'Sikeres volt a Phantom kredit vasarlasod.',
      '',
      `Titkos Jelszo: ${input.voucherCode}`,
      `Kredit: ${input.credits}`,
      '',
      'Hasznalat:',
      '1) Nyisd meg a Halozat / Phantom Layert.',
      `2) Session ID: ${input.shadowSessionId}`,
      '3) Titkos Jelszo mezo: masold be a kodot, majd Kuldes.',
      '',
      'A kod egyszer hasznalhato.',
    ].join('\n'),
  });

  return true;
}

export async function POST(request: NextRequest) {
  const body = await request.text();
  const sig = request.headers.get('stripe-signature')!;

  console.log('🔔 Webhook received - processing Stripe event');

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, sig, endpointSecret);
    console.log(`✅ Webhook signature verified for event: ${event.type}`);
  } catch (err: any) {
    console.error(`❌ Webhook signature verification failed.`, err.message);
    return NextResponse.json({ error: 'Webhook signature verification failed' }, { status: 400 });
  }

  // Handle the event
  switch (event.type) {
    case 'checkout.session.completed':
      console.log('🎯 Processing checkout.session.completed event');
      const session = event.data.object as Stripe.Checkout.Session;
      await handleCheckoutCompleted(session, event.id);

      if (session.payment_status === 'paid') {
        const metadata = session.metadata ?? {};
        const product =
          metadata.product_id ??
          metadata.orderType ??
          metadata.type ??
          'unknown';
        const source =
          metadata.source ??
          metadata.utm_source ??
          'unknown';

        await trackServerEvent('purchase_completed', {
          product,
          source,
        });

        const amountHuf =
          typeof session.amount_total === 'number'
            ? Math.round(session.amount_total / 100)
            : null;

        if (amountHuf !== null) {
          await trackServerEvent('purchase_value', {
            product,
            amount_huf: amountHuf,
          });
        }
      }

      break;
    case 'charge.refunded': {
      const refundedCharge = event.data.object as Stripe.Charge;
      const refundedAmount = Math.max(0, Number(refundedCharge.amount_refunded ?? 0));
      const originalAmount = Math.max(0, Number(refundedCharge.amount ?? 0));
      const { error: refundError } = await supabaseAdmin()
        .from("castle_support_payments")
        .update({
          refunded_amount_minor: refundedAmount,
          payment_status: refundedAmount >= originalAmount ? "refunded" : "partially_refunded",
          updated_at: new Date().toISOString(),
        })
        .eq("stripe_charge_id", refundedCharge.id);

      if (refundError) {
        console.error("[castle-support] refund update failed", refundError);
        throw refundError;
      }
      break;
    }
    case 'checkout.session.expired': {
      console.log('🎯 Processing checkout.session.expired event');
      const expiredSession = event.data.object as Stripe.Checkout.Session;
      if (expiredSession.metadata?.type === 'kalendarium_2027' && expiredSession.metadata.preorder_id) {
        const { error } = await supabaseAdmin()
          .from('kalendarium_preorders')
          .update({ status: 'cancelled', payment_status: 'failed', updated_at: new Date().toISOString() })
          .eq('id', expiredSession.metadata.preorder_id)
          .eq('status', 'checkout_pending');
        if (error) console.error('[kalendarium] failed to mark expired checkout', error);
      }
      await handleDistributionDropCheckoutExpired(expiredSession);
      break;
    }
    case 'checkout.session.async_payment_failed': {
      console.log('🎯 Processing checkout.session.async_payment_failed event');
      const failedSession = event.data.object as Stripe.Checkout.Session;
      if (failedSession.metadata?.type === 'kalendarium_2027' && failedSession.metadata.preorder_id) {
        const { error } = await supabaseAdmin()
          .from('kalendarium_preorders')
          .update({ status: 'cancelled', payment_status: 'failed', updated_at: new Date().toISOString() })
          .eq('id', failedSession.metadata.preorder_id)
          .eq('status', 'checkout_pending');
        if (error) console.error('[kalendarium] failed to mark async payment failure', error);
      }
      break;
    }
    case 'account.updated':
      console.log('🎯 Processing account.updated event');
      await handleDistributionStripeAccountUpdated(event.data.object as Stripe.Account);
      break;
    case 'checkout.session.async_payment_succeeded':
      console.log('🎯 Processing checkout.session.async_payment_succeeded event');
      await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, event.id);
      break;
    case 'payment_intent.succeeded':
      console.log('🎯 Processing payment_intent.succeeded event');
      await handleTelegramMiniAppPayment(event.data.object as Stripe.PaymentIntent);
      break;
    default:
      console.log(`ℹ️ Unhandled event type ${event.type}`);
  }

  return NextResponse.json({ received: true });
}

// Temporary manual endpoint for testing - REMOVE IN PRODUCTION
export async function PATCH(request: NextRequest) {
  // Only allow in development
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not available in production' }, { status: 403 });
  }

  try {
    const { copyNumber } = await request.json();

    if (!copyNumber || typeof copyNumber !== 'number' || copyNumber < 1 || copyNumber > 100) {
      return NextResponse.json({ error: 'Invalid copy number' }, { status: 400 });
    }

    console.log(`🔧 Manual mark as sold for copy ${copyNumber}`);

    const { error: updateError } = await supabaseAdmin()
      .from('book_copies')
      .update({
        status: 'sold',
        updated_at: new Date().toISOString()
      })
      .eq('copy_number', copyNumber)
      .eq('status', 'reserved'); // Only update if reserved

    if (updateError) {
      console.error('Manual update failed:', updateError);
      return NextResponse.json({ error: 'Update failed' }, { status: 500 });
    }

    console.log(`✅ Manually marked copy ${copyNumber} as sold`);
    return NextResponse.json({ success: true, copyNumber });
  } catch (error) {
    console.error('Manual mark error:', error);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}





async function handleDistributionWaitlistCheckoutCompleted(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return

  const metadata = session.metadata ?? {}
  const userId = metadata.user_id
  if (!userId) {
    console.error('[distribution/waitlist] missing user_id', session.id)
    return
  }

  const db = supabaseAdmin()
  const amount = typeof session.amount_total === 'number' ? session.amount_total : 0
  const currency = (session.currency ?? 'huf').toLowerCase()
  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null

  const { error } = await db
    .from('orders')
    .upsert({
      stripe_session_id: session.id,
      user_id: userId,
      product_id: metadata.product_id ?? 'book_ii',
      delivery_type: 'dead_drop',
      amount,
      currency,
      status: 'paid',
      customer_email: session.customer_details?.email ?? null,
      customer_name: session.customer_details?.name ?? null,
      distribution_fulfillment_method: 'dead_drop',
      distribution_commission_huf: 0,
      distribution_product_name: metadata.product_name ?? 'Vállalhatatlan II.',
      metadata: {
        ...metadata,
        payment_intent_id: paymentIntentId,
        distribution_waitlist: true,
      },
    }, { onConflict: 'stripe_session_id' })

  if (error) {
    console.error('[distribution/waitlist] order upsert failed', session.id, error)
    return
  }

  revalidatePath('/dashboard')
  revalidatePath('/fooldal-3')
}

async function handleDistributionDropCheckoutExpired(session: Stripe.Checkout.Session) {
  const metadata = session.metadata ?? {}
  const dropId = metadata.drop_id
  if (!dropId) return

  const db = supabaseAdmin()
  const { data, error } = await db
    .from('distribution_drops')
    .update({
      status: 'active',
      reserved_by_user_id: null,
      reserved_until: null,
      reserved_fulfillment_method: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', dropId)
    .eq('status', 'reserved')
    .select('id')
    .maybeSingle()

  if (error) {
    console.error('[distribution] expired checkout release failed', session.id, error)
    return
  }

  if (data) {
    revalidatePath('/fooldal-3')
  }
}

async function handleDistributionStripeAccountUpdated(account: Stripe.Account) {
  const db = supabaseAdmin()
  const { error } = await db
    .from('distribution_cells')
    .update({
      stripe_payouts_enabled: Boolean(account.payouts_enabled),
      updated_at: new Date().toISOString(),
    })
    .eq('stripe_connected_account_id', account.id)

  if (error) {
    console.error('[distribution] account sync failed', account.id, error)
  }
}

async function handleDistributionShippingCheckoutCompleted(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return

  const metadata = session.metadata ?? {}
  const userId = metadata.user_id
  const method = metadata.fulfillment_method

  if (!userId || !method) {
    console.error('[distribution/shipping] missing checkout metadata', session.id)
    return
  }

  const amount = typeof session.amount_total === 'number' ? session.amount_total : 0
  const currency = (session.currency ?? 'huf').toLowerCase()
  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null

  const shippingDetails = (session as Stripe.Checkout.Session & {
    shipping_details?: {
      name?: string | null
      phone?: string | null
      address?: Stripe.Address | null
    } | null
  }).shipping_details

  const shippingAddress = shippingDetails
    ? {
        name: shippingDetails.name ?? null,
        phone: shippingDetails.phone ?? null,
        address: shippingDetails.address ?? null,
      }
    : null

  const db = supabaseAdmin()

  const { error } = await db
    .from('orders')
    .upsert({
      stripe_session_id: session.id,
      user_id: userId,
      product_id: metadata.product_id ?? 'book_ii',
      delivery_type: method,
      amount,
      currency,
      status: 'paid',
      customer_email: session.customer_details?.email ?? null,
      customer_name: session.customer_details?.name ?? null,
      shipping_address: shippingAddress,
      distribution_fulfillment_method: method,
      distribution_commission_huf: 0,
      distribution_product_name: metadata.product_name ?? 'Vállalhatatlan II.',
      metadata: {
        ...metadata,
        payment_intent_id: paymentIntentId,
      },
    }, { onConflict: 'stripe_session_id' })

  if (error) {
    console.error('[distribution/shipping] order upsert failed', session.id, error)
    return
  }

  revalidatePath('/dashboard')
  revalidatePath('/fooldal-3')
}
async function handleDistributionDropCheckoutCompleted(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return

  const metadata = session.metadata ?? {}
  const dropId = metadata.drop_id
  const userId = metadata.user_id
  const cellId = metadata.cell_id
  const method = metadata.fulfillment_method
  const productId = metadata.product_id ?? 'book_ii'
  const productName = metadata.product_name ?? 'Vállalhatatlan II.'

  if (!dropId || !userId || !cellId || !method) {
    console.error('[distribution] missing checkout metadata', session.id)
    return
  }

  const db = supabaseAdmin()
  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null

  const shippingDetails = (session as Stripe.Checkout.Session & {
    shipping_details?: {
      name?: string | null
      phone?: string | null
      address?: Stripe.Address | null
    } | null
  }).shipping_details

  const shippingAddress = shippingDetails
    ? {
        name: shippingDetails.name ?? null,
        phone: shippingDetails.phone ?? null,
        address: shippingDetails.address ?? null,
      }
    : null

  const { data: drop, error: dropError } = await db
    .from('distribution_drops')
    .select('id, cell_id, product_id, product_name, price_huf, status, reserved_by_user_id, order_id')
    .eq('id', dropId)
    .maybeSingle()

  if (dropError || !drop) {
    console.error('[distribution] drop lookup failed', session.id, dropError)
    return
  }

  if (drop.cell_id !== cellId || drop.reserved_by_user_id !== userId) {
    console.error('[distribution] reservation identity mismatch', session.id)
    return
  }

  const amount = typeof session.amount_total === 'number' ? session.amount_total : 0
  const currency = (session.currency ?? 'huf').toLowerCase()

  const { data: order, error: orderError } = await db
    .from('orders')
    .upsert({
      stripe_session_id: session.id,
      user_id: userId,
      product_id: productId,
      delivery_type: method,
      amount,
      currency,
      status: 'paid',
      customer_email: session.customer_details?.email ?? null,
      customer_name: session.customer_details?.name ?? null,
      shipping_address: shippingAddress,
      distribution_drop_id: drop.id,
      distribution_cell_id: drop.cell_id,
      distribution_fulfillment_method: method,
      distribution_commission_huf: 0,
      distribution_product_name: productName,
      metadata: { ...metadata, payment_intent_id: paymentIntentId },
    }, { onConflict: 'stripe_session_id' })
    .select('id')
    .single<{ id: string }>()

  if (orderError || !order?.id) {
    console.error('[distribution] order upsert failed', session.id, orderError)
    return
  }

  const { data: finalizedDrop, error: finalizeError } = await db
    .from('distribution_drops')
    .update({
      status: 'purchased',
      order_id: order.id,
      buyer_user_id: userId,
      reserved_by_user_id: null,
      reserved_until: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', drop.id)
    .eq('status', 'reserved')
    .eq('reserved_by_user_id', userId)
    .select('id')
    .maybeSingle()

  if (finalizeError) {
    console.error('[distribution] finalize failed', session.id, finalizeError)
    return
  }

  if (!finalizedDrop && !(drop.status === 'purchased' && drop.order_id === order.id)) {
    const { data: currentDrop } = await db
      .from('distribution_drops')
      .select('status, order_id')
      .eq('id', drop.id)
      .maybeSingle()
    if (!(currentDrop?.status === 'purchased' && currentDrop.order_id === order.id)) {
      console.error('[distribution] lost reservation during finalization', session.id)
      return
    }
  }

  const { data: cell, error: cellError } = await db
    .from('distribution_cells')
    .select('commission_default_huf')
    .eq('id', drop.cell_id)
    .maybeSingle<{ commission_default_huf: number }>()

  if (cellError) {
    console.error('[distribution] commission lookup failed', cellError)
    return
  }

  const commissionHuf = Number.isFinite(cell?.commission_default_huf)
    ? Math.max(0, Math.round(cell!.commission_default_huf))
    : 0

  await db.from('orders')
    .update({ distribution_commission_huf: commissionHuf })
    .eq('id', order.id)

  const { error: commissionError } = await db
    .from('distribution_commissions')
    .upsert({
      order_id: order.id,
      cell_id: drop.cell_id,
      amount_huf: commissionHuf,
      status: 'pending',
    }, { onConflict: 'order_id' })

  if (commissionError) {
    console.error('[distribution] commission ledger write failed', commissionError)
    return
  }

  revalidatePath('/fooldal-3')
  revalidatePath('/dashboard')
  revalidatePath('/halozat')
}

async function recordCastleSupportPayment(session: Stripe.Checkout.Session) {
  const metadata = session.metadata ?? {};
  if (session.payment_status !== "paid") {
    throw new Error(`[castle-support] Session ${session.id} is not paid.`);
  }
  if ((session.currency ?? "").toLowerCase() !== "huf" || typeof session.amount_total !== "number") {
    throw new Error(`[castle-support] Unexpected currency or amount for session ${session.id}.`);
  }

  const userId = metadata.user_uuid;
  if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    throw new Error(`[castle-support] Missing authenticated user for session ${session.id}.`);
  }

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!paymentIntentId) {
    throw new Error(`[castle-support] Missing PaymentIntent for session ${session.id}.`);
  }

  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId, {
    expand: ["latest_charge.balance_transaction"],
  });

  let charge: Stripe.Charge;
  if (typeof paymentIntent.latest_charge === "string") {
    charge = await stripe.charges.retrieve(paymentIntent.latest_charge, {
      expand: ["balance_transaction"],
    });
  } else if (paymentIntent.latest_charge) {
    charge = paymentIntent.latest_charge as Stripe.Charge;
  } else {
    throw new Error(`[castle-support] Missing Charge for PaymentIntent ${paymentIntentId}.`);
  }

  let balanceTransaction: Stripe.BalanceTransaction;
  if (typeof charge.balance_transaction === "string") {
    balanceTransaction = await stripe.balanceTransactions.retrieve(charge.balance_transaction);
  } else if (charge.balance_transaction) {
    balanceTransaction = charge.balance_transaction as Stripe.BalanceTransaction;
  } else {
    throw new Error(`[castle-support] Missing balance transaction for Charge ${charge.id}.`);
  }

  const feeCurrency = (balanceTransaction.currency ?? "").toLowerCase();
  const exchangeRate = Number(balanceTransaction.exchange_rate ?? 0);
  // Stripe's balance-transaction exchange_rate converts the charged currency
  // into the settlement currency. The charge is HUF, so reverse that rate to
  // express a non-HUF settlement fee in HUF minor units.
  const exactHufFee = feeCurrency === "huf"
    ? balanceTransaction.fee
    : exchangeRate > 0
      ? Math.round(balanceTransaction.fee / exchangeRate)
      : null;

  const { error } = await supabaseAdmin()
    .from("castle_support_payments")
    .upsert(
      {
        stripe_checkout_session_id: session.id,
        stripe_payment_intent_id: paymentIntentId,
        stripe_charge_id: charge.id,
        stripe_balance_transaction_id: balanceTransaction.id,
        user_id: userId,
        currency: "huf",
        gross_amount_minor: session.amount_total,
        stripe_fee_amount_minor: balanceTransaction.fee,
        stripe_fee_currency: feeCurrency,
        stripe_exchange_rate: balanceTransaction.exchange_rate ?? null,
        // Do not guess a cross-currency fee conversion. Only exact HUF fees
        // are counted until a verifiable HUF amount is available.
        stripe_fee_huf_minor: exactHufFee,
        payment_status: "paid",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "stripe_checkout_session_id" },
    );

  if (error) {
    console.error("[castle-support] payment ledger write failed", error);
    throw error;
  }

  console.log("[castle-support] verified payment stored", {
    sessionId: session.id,
    grossHuf: session.amount_total / 100,
    feeCurrency,
    netCounted: exactHufFee !== null,
  });
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session, stripeEventId: string) {
  console.log(`💳 Processing checkout completion for session: ${session.id}`);

  const metadata = session.metadata;

  await maybeIssueBookRegistryEntitlements(session);

  // Leg Belső Kör has an explicit amount invariant. Validate and persist it
  // before sending a success notification, so underpayments never look successful.
  if (metadata?.type === 'legbelso-kor') {
    const result = await upsertPaidOrderFromSession(session);

    if (result.ok) {
      await handleCheckoutSessionNotifications(session);
    } else {
      console.warn(
        `⚠️ Leg Belső Kör session ${session.id} was not finalized as paid: ${result.reason ?? 'unknown'}`,
      );
    }

    return;
  }

  if (metadata?.type === 'kalendarium_2027') {
    if (session.payment_status !== 'paid') {
      console.warn(`[kalendarium] checkout session is not paid: ${session.id}`);
      return;
    }

    const preorderId = metadata.preorder_id;
    if (!preorderId) {
      console.error(`[kalendarium] missing preorder_id for session ${session.id}`);
      return;
    }

    const db = supabaseAdmin();
    const { data: preorder, error: lookupError } = await db
      .from('kalendarium_preorders')
      .select('id, reference, preorder_type, email, full_name, quantity, amount_huf, deposit_amount_huf, balance_due_huf, stripe_checkout_session_id, confirmation_email_sent_at, admin_notification_sent_at')
      .eq('id', preorderId)
      .maybeSingle();

    if (lookupError || !preorder) {
      console.error(`[kalendarium] preorder lookup failed for ${session.id}`, lookupError);
      return;
    }

    if (preorder.stripe_checkout_session_id && preorder.stripe_checkout_session_id !== session.id) {
      console.error('[kalendarium] Checkout Session mismatch; refusing to finalize preorder', {
        preorderId,
        receivedSessionId: session.id,
      });
      return;
    }

    const expectedDepositHuf = Number(preorder.deposit_amount_huf) * Number(preorder.quantity);
    const expectedStripeAmount = expectedDepositHuf * 100;
    const stripeCurrency = (session.currency ?? '').toLowerCase();

    // Validate the exact amount against the server-side order before marking it paid.
    if (
      stripeCurrency !== 'huf' ||
      !Number.isSafeInteger(expectedStripeAmount) ||
      session.amount_total !== expectedStripeAmount
    ) {
      console.error('[kalendarium] payment amount mismatch; preorder not marked as paid', {
        sessionId: session.id,
        currency: stripeCurrency,
        received: session.amount_total,
        expected: expectedStripeAmount,
      });
      return;
    }

    const paymentIntentId =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id ?? null;
    const customerEmail = session.customer_details?.email?.trim() || session.customer_email || preorder.email;
    const now = new Date().toISOString();

    const { data: updatedPreorder, error: updateError } = await db
      .from('kalendarium_preorders')
      .update({
        status: 'deposit_paid',
        payment_status: 'deposit_paid',
        stripe_checkout_session_id: session.id,
        email: customerEmail,
        amount_paid_huf: expectedDepositHuf,
        stripe_payment_intent_id: paymentIntentId,
        stripe_event_id: stripeEventId,
        deposit_paid_at: now,
        updated_at: now,
      })
      .eq('id', preorderId)
      .or('stripe_checkout_session_id.is.null,stripe_checkout_session_id.eq.' + session.id)
      .select('id')
      .maybeSingle();

    if (updateError || !updatedPreorder) {
      console.error(`[kalendarium] deposit payment finalization failed for ${session.id}`, updateError);
      return;
    }

    console.log(`[kalendarium] deposit payment finalized: ${preorderId}`);

    // Send separate customer and admin messages. Email outages never undo a paid order.
    if (!resend || !emailFrom) {
      console.warn('[kalendarium] payment saved, but Resend configuration is missing');
    } else {
      const quantity = Number(preorder.quantity);
      const fullAmount = Number(preorder.amount_huf);
      const remainingBalance = Number(preorder.balance_due_huf);
      const preorderType = preorder.preorder_type === 'supporter' ? 'Támogatói előrendelés' : 'Előjegyzés';
      const details = [
        'Vállalhatatlan Kalendárium 2027',
        'Típus: ' + preorderType,
        'Előjegyzési azonosító: ' + preorder.reference,
        'Példányszám: ' + quantity + ' db',
        'Teljes vételár: ' + fullAmount.toLocaleString('hu-HU') + ' Ft',
        'Beérkezett előleg: ' + expectedDepositHuf.toLocaleString('hu-HU') + ' Ft',
        'Fennmaradó összeg: ' + remainingBalance.toLocaleString('hu-HU') + ' Ft',
        'Átvétel: ' + (metadata.fulfillment_method === 'shipping' ? 'postai / csomagküldés' : 'személyes / közösségi átvétel'),
        '',
        'Az előleg beleszámít a teljes vételárba. A fennmaradó összeget a kiadvány átvétele előtt kell rendezni.',
        'A szállítás esetleges díját külön egyeztetjük.',
      ].join('\\n');

      if (!preorder.confirmation_email_sent_at) {
        try {
          const result = await resend.emails.send({
            from: emailFrom,
            to: [customerEmail],
            subject: 'Támogatói előleg beérkezett · Vállalhatatlan Kalendárium 2027',
            text: [
              'Szia' + (preorder.full_name ? ' ' + preorder.full_name : '') + '!',
              '',
              'Köszönjük, a támogatói előrendelésedhez tartozó 5 000 Ft / példány előleg sikeresen beérkezett.',
              '',
              details,
              '',
              'A fennmaradó összegről és az átvétel részleteiről külön küldünk tájékoztatást.',
              '',
              'Vállalhatatlan',
            ].join('\\n'),
          });
          if (result.error) throw result.error;
          await db.from('kalendarium_preorders')
            .update({ confirmation_email_sent_at: new Date().toISOString() })
            .eq('id', preorderId);
        } catch (mailError) {
          console.error('[kalendarium] customer confirmation email failed', mailError);
        }
      }

      if (!preorder.admin_notification_sent_at) {
        try {
          const result = await resend.emails.send({
            from: emailFrom,
            to: ['therealvallalhatatlan@gmail.com'],
            replyTo: customerEmail,
            subject: '[Kalendárium 2027] Támogatói előleg befizetve: ' + preorder.reference,
            text: [
              'Új, előleggel megerősített Kalendárium 2027 támogatói előrendelés.',
              '',
              'Név: ' + (preorder.full_name || 'Nincs megadva'),
              'E-mail: ' + customerEmail,
              details,
              'Stripe Checkout Session: ' + session.id,
              'Stripe event: ' + stripeEventId,
            ].join('\\n'),
          });
          if (result.error) throw result.error;
          await db.from('kalendarium_preorders')
            .update({ admin_notification_sent_at: new Date().toISOString() })
            .eq('id', preorderId);
        } catch (mailError) {
          console.error('[kalendarium] admin notification email failed', mailError);
        }
      }
    }

    revalidatePath('/kalendarium');
    return;
  }

  await handleCheckoutSessionNotifications(session);

  if (metadata?.type === 'distribution_drop') {
    await handleDistributionDropCheckoutCompleted(session);
    return;
  }
  if (metadata?.type === 'distribution_shipping') {
    await handleDistributionShippingCheckoutCompleted(session);
    return;
  }

  if (metadata?.type === 'spot_unlock') {
    await handleSpotUnlockCheckoutCompleted(session);
    return;
  }

  if (metadata?.type === 'phantom_credits') {
    await handlePhantomCreditsCheckoutCompleted(session);
    return;
  }

  if (metadata?.type === 'mecenas' && metadata.campaign === 'castle_fund') {
    if (session.payment_status !== 'paid') {
      console.warn(`[castle-support] checkout session is not paid: ${session.id}`);
      return;
    }

    const orderResult = await upsertPaidOrderFromSession(session);
    if (!orderResult.ok) {
      throw new Error(`[castle-support] failed to write supporter order: ${orderResult.reason ?? 'unknown'}`);
    }

    await recordCastleSupportPayment(session);
    return;
  }

  if (metadata?.type === 'mecenas') {
    await upsertPaidOrderFromSession(session);
    return;
  }

  const orderType = metadata?.orderType ?? metadata?.type;

  if (orderType === 'merch') {
    await handleMerchCheckoutCompleted(session, stripeEventId);
    return;
  }

  if (!metadata || metadata.type !== 'numbered_copy' || !metadata.copy_number) {
    console.log('ℹ️ Not a numbered copy checkout, skipping');
    return;
  }

  const copyNumber = parseInt(metadata.copy_number, 10);
  const guestSessionId = metadata.guest_session_id;
  const stripeSessionId = session.id;

  console.log(`📖 Processing numbered copy #${copyNumber} for session ${guestSessionId}`);

  if (!copyNumber || !guestSessionId) {
    console.error('❌ Invalid metadata for numbered copy checkout');
    return;
  }

  // Defensive: Validate copy number range
  if (copyNumber < 1 || copyNumber > 100) {
    console.error('❌ Invalid copy number in webhook:', copyNumber);
    return;
  }

  // Fetch the copy to verify state before update
  const { data: copy, error: fetchError } = await supabaseAdmin()
    .from('book_copies')
    .select('*')
    .eq('copy_number', copyNumber)
    .single() as any;

  if (fetchError || !copy) {
    console.error('❌ Copy not found for checkout completion:', copyNumber);
    return;
  }

  console.log(`📋 Copy ${copyNumber} current status: ${copy.status}`);

  // Idempotency: if already sold, skip (webhook retry)
  if (copy.status === 'sold') {
    console.log(`✅ Copy ${copyNumber} already sold (idempotent webhook retry)`);
    return;
  }

  console.log(`🔄 Marking copy ${copyNumber} as sold`);

  // Update to sold with seller email from Stripe
  const orderEmail = session.customer_details?.email || null;
  const { error: updateError } = await supabaseAdmin()
    .from('book_copies')
    .update({
      status: 'sold',
      order_email: orderEmail,
      updated_at: new Date().toISOString()
    })
    .eq('id', copy.id)
    .select() as any;

  if (updateError) {
    console.error('❌ Failed to mark copy as sold:', updateError);
    // Webhook will be auto-retried by Stripe after 5 minutes
  } else {
    console.log(`✅ Copy ${copyNumber} marked as sold for session ${stripeSessionId}`);
  }
}

async function ensureVaknyulFulfillment(
  session: Stripe.Checkout.Session,
  shopOrderId: string,
) {
  const metadata = session.metadata ?? {};
  if (metadata.campaign !== "vaknyul-2026" || metadata.product_id !== "vaknyul-2026") {
    return;
  }

  const deliveryMethod =
    metadata.deliveryMethod === "dead-drop"
      ? "dead-drop"
      : metadata.deliveryMethod === "postaautomata"
        ? "postaautomata"
        : metadata.deliveryMethod === "personal"
          ? "personal"
          : null;

  if (!deliveryMethod) {
    throw new Error(`[vaknyul-2026] Unsupported delivery method for paid order ${shopOrderId}`);
  }

  const db = supabaseAdmin();
  const { data: existing, error: existingError } = await db
    .from("order_fulfillment")
    .select("id")
    .eq("shop_order_id", shopOrderId)
    .maybeSingle<{ id: string }>();

  if (existingError) {
    console.error("[vaknyul-2026] fulfillment lookup failed", existingError);
    throw existingError;
  }
  if (existing) {
    console.log("[vaknyul-2026] fulfillment already exists", shopOrderId);
    return;
  }

  const { data: operationalOrder, error: operationalOrderError } = await db
    .from("orders")
    .select("id")
    .eq("stripe_session_id", session.id)
    .maybeSingle<{ id: string }>();

  if (operationalOrderError) {
    console.error("[vaknyul-2026] operational order lookup failed", operationalOrderError);
    throw operationalOrderError;
  }

  const pickupPoint = metadata.pickupPoint?.trim() || metadata.city?.trim() || null;
  const { data: inserted, error: insertError } = await db
    .from("order_fulfillment")
    .insert({
      orders_order_id: operationalOrder?.id ?? null,
      shop_order_id: shopOrderId,
      delivery_method: deliveryMethod,
      pickup_point: pickupPoint,
      carrier: deliveryMethod === "postaautomata" ? "Foxpost" : null,
    })
    .select("id")
    .single<{ id: string }>();

  if (insertError) {
    // Stripe can deliver the same event concurrently. Accept a unique-index
    // conflict only when another webhook has already created the fulfillment.
    if (insertError.code === "23505") {
      const { data: duplicateByShop, error: shopLookupError } = await db
        .from("order_fulfillment")
        .select("id")
        .eq("shop_order_id", shopOrderId)
        .maybeSingle<{ id: string }>();

      if (shopLookupError) throw shopLookupError;
      if (duplicateByShop) return;

      if (operationalOrder?.id) {
        const { data: duplicateByOperationalOrder, error: operationalLookupError } = await db
          .from("order_fulfillment")
          .select("id")
          .eq("orders_order_id", operationalOrder.id)
          .maybeSingle<{ id: string }>();

        if (operationalLookupError) throw operationalLookupError;
        if (duplicateByOperationalOrder) return;
      }
    }

    console.error("[vaknyul-2026] fulfillment insert failed", insertError);
    throw insertError;
  }

  console.log("[vaknyul-2026] fulfillment record created", {
    shopOrderId,
    fulfillmentId: inserted.id,
    deliveryMethod,
  });
}

async function handleMerchCheckoutCompleted(session: Stripe.Checkout.Session, stripeEventId: string) {
  if (session.payment_status !== 'paid') {
    console.log(`ℹ️ Merch session ${session.id} is not paid yet, skipping`);
    return;
  }

  const metadata = session.metadata ?? {};
  const orderId = await resolveMerchOrderId(session, metadata.orderId ?? null);

  if (!orderId) {
    console.error(`❌ Unable to resolve merch order for Stripe session ${session.id}`);
    return;
  }

  const paymentIntentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id ?? null;

  const { data, error } = await supabaseAdmin().rpc('apply_shop_order_payment', {
    p_order_id: orderId,
    p_stripe_event_id: stripeEventId,
    p_event_type: 'checkout.session.completed',
    p_stripe_object_id: session.id,
    p_stripe_session_id: session.id,
    p_customer_email: session.customer_details?.email ?? null,
    p_payment_intent_id: paymentIntentId,
  });

  if (error) {
    console.error('❌ Failed to finalize merch order payment:', error);
    return;
  }

  await upsertPaidOrderFromSession(session);

  if (metadata.campaign === "vaknyul-2026" && metadata.product_id === "vaknyul-2026") {
    await ensureVaknyulFulfillment(session, orderId);
    await sendVaknyulAdminNotification(session, orderId, stripeEventId);
  }

  console.log('✅ Merch order payment finalized', data);
  revalidatePath('/shop');
  revalidatePath(`/api/shop/preorder-campaign/${DEFAULT_PREORDER_CAMPAIGN_SLUG}`);
}

async function resolveMerchOrderId(
  session: Stripe.Checkout.Session,
  metadataOrderId: string | null,
) {
  if (metadataOrderId) {
    return metadataOrderId;
  }

  const { data, error } = await supabaseAdmin()
    .from('shop_orders')
    .select('id')
    .eq('stripe_checkout_session_id', session.id)
    .maybeSingle<{ id: string }>();

  if (error) {
    console.error('❌ Failed to resolve merch order by session id:', error);
    return null;
  }

  return data?.id ?? null;
}

async function handleSpotUnlockCheckoutCompleted(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') {
    console.log(`ℹ️ Spot unlock session ${session.id} is not paid yet, skipping`);
    return;
  }

  const metadata = session.metadata ?? {};
  const userId = metadata.user_id;
  const spotId = metadata.spot_id;

  if (!userId || !spotId) {
    console.error('❌ Missing metadata for spot unlock checkout', session.id);
    return;
  }

  const db = supabaseAdmin();

  // Idempotency for webhook retries.
  const { data: existingBySession, error: sessionCheckError } = await db
    .from('paid_spot_unlocks')
    .select('id')
    .eq('stripe_checkout_session_id', session.id)
    .maybeSingle<{ id: string }>();

  if (sessionCheckError) {
    console.error('❌ Failed to check existing spot unlock by session id:', sessionCheckError);
    return;
  }

  if (existingBySession?.id) {
    console.log(`✅ Spot unlock already processed for session ${session.id}`);
    return;
  }

  const { data: existingUnlock, error: existingUnlockError } = await db
    .from('paid_spot_unlocks')
    .select('id, expires_at')
    .eq('user_id', userId)
    .eq('spot_id', spotId)
    .maybeSingle<{ id: string; expires_at: string }>();

  if (existingUnlockError) {
    console.error('❌ Failed to load existing spot unlock:', existingUnlockError);
    return;
  }

  const unlockHoursRaw = Number.parseInt(metadata.unlock_hours ?? String(PAID_SPOT_UNLOCK_HOURS), 10);
  const unlockHours = Number.isFinite(unlockHoursRaw) && unlockHoursRaw > 0
    ? unlockHoursRaw
    : PAID_SPOT_UNLOCK_HOURS;

  const now = new Date();
  const baseTime = existingUnlock?.expires_at && new Date(existingUnlock.expires_at) > now
    ? new Date(existingUnlock.expires_at)
    : now;
  const nextExpiresAt = new Date(baseTime.getTime() + unlockHours * 60 * 60 * 1000).toISOString();

  const paymentIntentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id ?? null;

  const { error: upsertError } = await db
    .from('paid_spot_unlocks')
    .upsert({
      user_id: userId,
      spot_id: spotId,
      stripe_checkout_session_id: session.id,
      stripe_payment_intent_id: paymentIntentId,
      purchased_at: now.toISOString(),
      expires_at: nextExpiresAt,
    }, { onConflict: 'user_id,spot_id' });

  if (upsertError) {
    console.error('❌ Failed to upsert spot unlock entitlement:', upsertError);
    return;
  }

  console.log(`✅ Spot unlock granted user=${userId} spot=${spotId} until ${nextExpiresAt}`);
  revalidatePath('/halozat');
}

async function handlePhantomCreditsCheckoutCompleted(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') {
    console.log(`ℹ️ Phantom credit session ${session.id} is not paid yet, skipping`);
    return;
  }

  const metadata = session.metadata ?? {};
  const shadowSessionId = metadata.shadow_session_id;
  const creditsRaw = Number.parseInt(metadata.credits ?? '0', 10);
  const creditsToAdd = Number.isFinite(creditsRaw) && creditsRaw > 0 ? creditsRaw : 0;
  const customerEmail = session.customer_details?.email ?? session.customer_email ?? null;

  if (!shadowSessionId || creditsToAdd <= 0) {
    console.error('❌ Missing/invalid metadata for phantom credit checkout', session.id);
    return;
  }

  const db = supabaseAdmin();

  // Ensure profile exists so the later redeem has a valid target session.
  const { data: profile, error: profileError } = await db
    .from('shadow_profiles')
    .select('session_id')
    .eq('session_id', shadowSessionId)
    .maybeSingle<{ session_id: string }>();

  if (profileError) {
    console.error('❌ Failed to read shadow profile for phantom credit checkout:', profileError);
    return;
  }

  if (!profile?.session_id) {
    const { error: createProfileError } = await db
      .from('shadow_profiles')
      .insert({
        session_id: shadowSessionId,
        insider_enabled: false,
        drop_credits: 0,
        metadata: {
          seeded_by: 'phantom_credit_checkout',
          stripe_checkout_session_id: session.id,
        },
      });

    if (createProfileError) {
      console.error('❌ Failed to seed shadow profile for phantom checkout:', createProfileError);
      return;
    }
  }

  type VoucherRow = {
    id: string;
    voucher_code: string;
    metadata: Record<string, unknown> | null;
  };

  let voucher: VoucherRow | null = null;

  const { data: existingVoucher, error: existingVoucherError } = await db
    .from('vouchers')
    .select('id, voucher_code, metadata')
    .eq('stripe_checkout_session_id', session.id)
    .maybeSingle<VoucherRow>();

  if (existingVoucherError) {
    console.error('❌ Failed to check existing phantom voucher:', existingVoucherError);
    return;
  }

  if (existingVoucher?.id) {
    voucher = existingVoucher;
  } else {
    const paymentIntentId = typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

    // Retry voucher_code generation on collision.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const voucherCode = generateVoucherCode();

      const { data: createdVoucher, error: createVoucherError } = await db
        .from('vouchers')
        .insert({
          voucher_code: voucherCode,
          source: 'phantom_credit_checkout',
          credits: creditsToAdd,
          stripe_checkout_session_id: session.id,
          stripe_payment_intent_id: paymentIntentId,
          metadata: {
            shadow_session_id: shadowSessionId,
            customer_email: customerEmail,
            stripe_checkout_session_id: session.id,
          },
        })
        .select('id, voucher_code, metadata')
        .single<VoucherRow>();

      if (!createVoucherError && createdVoucher?.id) {
        voucher = createdVoucher;
        break;
      }

      const errorMessage = String(createVoucherError?.message || '').toLowerCase();
      const isDuplicateCode = errorMessage.includes('voucher_code') && errorMessage.includes('unique');
      const isDuplicateSession = errorMessage.includes('stripe_checkout_session_id') && errorMessage.includes('unique');

      if (isDuplicateSession) {
        const { data: voucherBySession } = await db
          .from('vouchers')
          .select('id, voucher_code, metadata')
          .eq('stripe_checkout_session_id', session.id)
          .maybeSingle<VoucherRow>();
        if (voucherBySession?.id) {
          voucher = voucherBySession;
          break;
        }
      }

      if (!isDuplicateCode) {
        console.error('❌ Failed to create phantom voucher:', createVoucherError);
        return;
      }
    }
  }

  if (!voucher?.id) {
    console.error('❌ Could not create or load phantom voucher for session', session.id);
    return;
  }

  const voucherMeta = (voucher.metadata && typeof voucher.metadata === 'object')
    ? voucher.metadata
    : {};

  const alreadySent = typeof voucherMeta.email_sent_at === 'string' && voucherMeta.email_sent_at.length > 0;
  if (alreadySent) {
    console.log(`✅ Phantom voucher email already sent for checkout session ${session.id}`);
    return;
  }

  if (!customerEmail) {
    console.warn(`⚠️ Phantom voucher created but customer email missing for session ${session.id}`);
    return;
  }

  try {
    const sent = await sendPhantomVoucherEmail({
      to: customerEmail,
      voucherCode: voucher.voucher_code,
      credits: creditsToAdd,
      shadowSessionId,
    });

    if (!sent) return;

    const nextVoucherMeta = {
      ...voucherMeta,
      email_sent_at: new Date().toISOString(),
      email_sent_to: customerEmail,
    };

    const { error: updateVoucherError } = await db
      .from('vouchers')
      .update({ metadata: nextVoucherMeta })
      .eq('id', voucher.id);

    if (updateVoucherError) {
      console.error('⚠️ Phantom voucher email sent but metadata update failed:', updateVoucherError);
    }

    console.log(`✅ Phantom voucher emailed to ${customerEmail} for checkout session ${session.id}`);
  } catch (mailError) {
    console.error('❌ Failed to send phantom voucher email:', mailError);
    return;
  }

  revalidatePath('/halozat');
}

async function handleTelegramMiniAppPayment(paymentIntent: Stripe.PaymentIntent) {
  if (paymentIntent.status !== 'succeeded') {
    console.log(`ℹ️ PaymentIntent ${paymentIntent.id} is not succeeded, skipping`);
    return;
  }

  const metadata = paymentIntent.metadata ?? {};
  if (metadata.source !== 'telegram-mini-app') {
    console.log(`ℹ️ PaymentIntent ${paymentIntent.id} is not a Telegram Mini App order`);
    return;
  }

  await upsertPaidOrderFromPaymentIntent(paymentIntent);
}