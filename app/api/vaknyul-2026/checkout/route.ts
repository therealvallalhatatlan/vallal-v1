import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { z } from "zod";

import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getUserFromToken, parseBearerToken } from "@/lib/auth";
import { guardWriteOperation } from "@/lib/systemGuard";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { buildCheckoutMetadata } from "@/lib/stripeAttribution";
import { formatFoxpostPickupPoint, foxpostPickupPointMetadata, parseFoxpostPickupPoint } from "@/lib/foxpost";
import type { FoxpostPickupPoint } from "@/types/foxpost";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const stripeKey = process.env.STRIPE_SECRET_KEY;
const stripe = stripeKey
  ? new Stripe(stripeKey, { apiVersion: "2025-07-30.basil" })
  : null;

const PRODUCT_PRICE_HUF = 12000;
const NOTIFICATION_PRODUCT_NAME = "VAKNYÚL / 2026";

const schema = z.object({
  orderFor: z.enum(["self", "gift"]),
  recipientName: z.string().trim().max(120).default(""),
  profile: z.enum(["masculine", "feminine", "neutral", "surprise"]),
  profileDetails: z.string().trim().max(500).default(""),
  ownedBooks: z.enum(["none", "book1", "book2", "both", "unknown"]),
  deliveryMethod: z.enum(["dead-drop", "postaautomata", "personal"]),
  distributionCellId: z.string().trim().max(64).default(""),
  city: z.string().trim().max(100).default(""),
  pickupPoint: z.string().trim().max(240).default(""),
  foxpostPickupPoint: z.unknown().optional(),
  giftMessage: z.string().trim().max(500).default(""),
  customerName: z.string().trim().min(1).max(120),
  customerEmail: z.string().trim().email().max(254),
  customerPhone: z.string().trim().max(40).default(""),
  consent: z.literal(true),
});

function toSafeMetadata(
  input: z.infer<typeof schema>,
  foxpostPoint: FoxpostPickupPoint | null,
) {
  const foxpostMetadata = foxpostPoint ? foxpostPickupPointMetadata(foxpostPoint) : {};
  return {
    source: "vaknyul_2026",
    campaign: "vaknyul-2026",
    orderFor: input.orderFor,
    recipientName: input.recipientName,
    profile: input.profile,
    profileDetails: input.profileDetails,
    ownedBooks: input.ownedBooks,
    deliveryMethod: input.deliveryMethod,
    distributionCellId: input.deliveryMethod === "personal" ? input.distributionCellId : "",
    city: foxpostPoint?.city || input.city,
    pickupPoint: foxpostPoint ? formatFoxpostPickupPoint(foxpostPoint) : "",
    ...foxpostMetadata,
    giftMessage: input.giftMessage,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    shippingAmount: 0,
    totalAmount: PRODUCT_PRICE_HUF * 100,
    shippingAmountHuf: 0,
    totalAmountHuf: PRODUCT_PRICE_HUF,
    consentAt: new Date().toISOString(),
  };
}

export async function POST(req: NextRequest) {
  const guarded = await guardWriteOperation(req);
  if (guarded) return guarded;

  const rate = checkRateLimit("vaknyul-2026:" + getClientIp(req), 5, 60 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSeconds: rate.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } },
    );
  }

  let input: z.infer<typeof schema>;
  try {
    input = schema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  if (input.orderFor === "gift" && !input.recipientName) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  if (input.deliveryMethod === "dead-drop" && !["Buda", "Pest"].includes(input.city)) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  if (input.deliveryMethod === "personal" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.distributionCellId)) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const foxpostPoint = input.deliveryMethod === "postaautomata"
    ? parseFoxpostPickupPoint(input.foxpostPickupPoint)
    : null;

  if (input.deliveryMethod === "postaautomata" && !foxpostPoint) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  if (!stripe) {
    return NextResponse.json({ error: "payment_unavailable" }, { status: 503 });
  }

  const token = parseBearerToken(req.headers);
  const user = token ? await getUserFromToken(token) : null;
  const shippingAmountHuf = 0;
  const db = supabaseAdmin();
  let orderId: string | null = null;
  let checkoutInput = input;

  if (input.deliveryMethod === "personal") {
    const { data: pickupCell, error: pickupCellError } = await db
      .from("distribution_cells")
      .select("id, name, city, pickup_public_name, pickup_area")
      .eq("id", input.distributionCellId)
      .eq("status", "active")
      .eq("pickup_enabled", true)
      .maybeSingle();

    if (pickupCellError) {
      console.error("[vaknyul-2026] distributor pickup validation failed", pickupCellError);
      return NextResponse.json({ error: "pickup_points_unavailable" }, { status: 500 });
    }
    if (!pickupCell) {
      return NextResponse.json({ error: "pickup_point_unavailable" }, { status: 400 });
    }

    checkoutInput = {
      ...input,
      city: pickupCell.city,
      pickupPoint: [
        pickupCell.pickup_public_name?.trim() || pickupCell.name,
        pickupCell.pickup_area,
        pickupCell.city,
      ].filter(Boolean).join(" · "),
    };
  } else if (foxpostPoint) {
    checkoutInput = {
      ...input,
      city: foxpostPoint.city,
      pickupPoint: formatFoxpostPickupPoint(foxpostPoint),
    };
  }

  const metadata = toSafeMetadata(checkoutInput, foxpostPoint);

  try {
    const { data: order, error: orderError } = await db
      .from("shop_orders")
      .insert({
        order_type: "merch",
        status: "pending",
        currency: "huf",
        subtotal_amount: PRODUCT_PRICE_HUF * 100,
        customer_email: input.customerEmail.toLowerCase(),
        user_id: user?.id ?? null,
        metadata,
      })
      .select("id")
      .single();

    if (orderError || !order) {
      console.error("[vaknyul-2026] order draft insert failed", orderError);
      return NextResponse.json({ error: "order_save_failed" }, { status: 500 });
    }
    orderId = order.id;

    const { error: itemError } = await db.from("shop_order_items").insert({
      order_id: order.id,
      product_id: "vaknyul-2026",
      product_type: "mystery-box",
      product_name: NOTIFICATION_PRODUCT_NAME,
      variant_id: null,
      quantity: 1,
      unit_amount: PRODUCT_PRICE_HUF * 100,
      preorder_campaign_slug: null,
      metadata: {
        campaign: "vaknyul-2026",
        deliveryMethod: input.deliveryMethod,
        shippingAmountHuf: 0,
        distributionCellId: checkoutInput.deliveryMethod === "personal" ? checkoutInput.distributionCellId : null,
        pickupPointId: foxpostPoint?.destinationId ?? null,
      },
    });

    if (itemError) {
      console.error("[vaknyul-2026] order item insert failed", itemError);
      await db.from("shop_orders").delete().eq("id", order.id);
      return NextResponse.json({ error: "order_save_failed" }, { status: 500 });
    }

    const checkoutMetadata = await buildCheckoutMetadata(
      req,
      {
        orderType: "merch",
        source: "vaknyul_2026",
        product_id: "vaknyul-2026",
        deliveryMethod: checkoutInput.deliveryMethod,
        distributionCellId: checkoutInput.deliveryMethod === "personal" ? checkoutInput.distributionCellId : "",
        pickupPoint: checkoutInput.pickupPoint,
        city: checkoutInput.city,
        shippingAmount: "0",
        totalAmount: String(PRODUCT_PRICE_HUF * 100),
        campaign: "vaknyul-2026",
        ...(foxpostPoint ? foxpostPickupPointMetadata(foxpostPoint) : {}),
      },
      {
        orderId: order.id,
        cartSummary: "vaknyul-2026x1;delivery:" + input.deliveryMethod,
        userUuid: user?.id ?? null,
      },
    );

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
      {
        price_data: {
          currency: "huf",
          product_data: {
            name: NOTIFICATION_PRODUCT_NAME,
            description: "Összeállított titkos téli csomag. A tartalom meglepetés. A Foxpost szállítás díja benne van az árban.",
          },
          unit_amount: PRODUCT_PRICE_HUF * 100,
        },
        quantity: 1,
      },
    ];

    const origin = (
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.NEXT_PUBLIC_BASE_URL ||
      "https://www.vallalhatatlan.online"
    ).replace(/\/+$/, "");

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      currency: "huf",
      locale: "hu",
      payment_method_types: ["card"],
      billing_address_collection: "auto",
      customer_email: input.customerEmail.toLowerCase(),
      line_items: lineItems,
      success_url: origin + "/shop/order/success?session_id={CHECKOUT_SESSION_ID}&source=vaknyul",
      cancel_url: origin + "/karacsony-2026?payment=cancelled",
      client_reference_id: order.id,
      metadata: checkoutMetadata,
      payment_intent_data: {
        metadata: checkoutMetadata,
        receipt_email: input.customerEmail.toLowerCase(),
      },
    });

    const { error: updateError } = await db
      .from("shop_orders")
      .update({
        stripe_checkout_session_id: session.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id);

    if (updateError) throw updateError;

    return NextResponse.json({ ok: true, url: session.url });
  } catch (error) {
    console.error("[vaknyul-2026] checkout creation failed", error);
    if (orderId) {
      await db
        .from("shop_orders")
        .update({
          status: "payment_failed",
          updated_at: new Date().toISOString(),
        })
        .eq("id", orderId);
    }
    return NextResponse.json({ error: "checkout_failed" }, { status: 502 });
  }
}
