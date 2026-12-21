import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { getUserFromToken, parseBearerToken } from "@/lib/auth";
import { guardWriteOperation } from "@/lib/systemGuard";
import { buildCheckoutMetadata, getAttributionSource } from "@/lib/stripeAttribution";
import { trackServerEvent } from "@/lib/siteAnalyticsServer";

export const dynamic = "force-dynamic";

const stripeKey = process.env.STRIPE_SECRET_KEY;
const stripe = stripeKey
  ? new Stripe(stripeKey, { apiVersion: "2025-07-30.basil" })
  : null;

const MIN_AMOUNT_HUF = 200;
const MAX_AMOUNT_HUF = 1_000_000;

export async function POST(req: NextRequest) {
  const guardResponse = await guardWriteOperation(req as any);
  if (guardResponse) return guardResponse;

  try {
    if (!stripe || !stripeKey) {
      return NextResponse.json({ error: "A fizetési rendszer jelenleg nem érhető el." }, { status: 503 });
    }

    const bearer = parseBearerToken(req.headers);
    const user = bearer ? await getUserFromToken(bearer) : null;
    if (!user) {
      return NextResponse.json({ error: "A támogatáshoz előbb jelentkezz be." }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const amount = Number(body?.amount);
    if (!Number.isSafeInteger(amount)) {
      return NextResponse.json({ error: "Adj meg egy egész forintösszeget." }, { status: 400 });
    }
    if (amount < MIN_AMOUNT_HUF) {
      return NextResponse.json({ error: `A legkisebb támogatás ${MIN_AMOUNT_HUF} Ft.` }, { status: 400 });
    }
    if (amount > MAX_AMOUNT_HUF) {
      return NextResponse.json({ error: `A legnagyobb támogatás ${MAX_AMOUNT_HUF.toLocaleString("hu-HU")} Ft.` }, { status: 400 });
    }

    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.vallalhatatlan.online";
    const metadata = await buildCheckoutMetadata(
      req,
      {
        project: "vallalhatatlan",
        type: "mecenas",
        product_id: "mecenas",
        campaign: "castle_fund",
        amount_huf: String(amount),
      },
      { cartSummary: `castle_support:${amount}`, userUuid: user.id },
    );

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      currency: "huf",
      locale: "hu",
      allow_promotion_codes: true,
      billing_address_collection: "auto",
      client_reference_id: metadata.order_id,
      metadata,
      payment_intent_data: { metadata },
      success_url: `${baseUrl}/karacsony/kastely?support=success`,
      cancel_url: `${baseUrl}/karacsony/kastely?support=cancelled`,
      line_items: [{
        price_data: {
          currency: "huf",
          product_data: { name: "Vállalhatatlan Kastély – közösségi támogatás" },
          unit_amount: amount * 100,
        },
        quantity: 1,
      }],
    });

    await trackServerEvent("checkout_created", {
      product: "castle_support",
      source: getAttributionSource(req),
    });

    return NextResponse.json({ id: session.id, url: session.url });
  } catch (error: any) {
    console.error("[castle/support/checkout] failed", error);
    await trackServerEvent("checkout_error", {
      product: "castle_support",
      stage: "create_session",
    });
    return NextResponse.json(
      { error: "A fizetést most nem sikerült elindítani. Próbáld újra később." },
      { status: 400 },
    );
  }
}
