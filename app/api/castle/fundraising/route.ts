import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const TARGET_HUF_MINOR = 4_500_000; // 45,000 Ft in Stripe HUF minor units (fillér).

export async function GET() {
  try {
    const { data, error } = await supabaseAdmin()
      .from("castle_support_payments")
      .select("net_amount_minor")
      .not("net_amount_minor", "is", null)
      .neq("payment_status", "refunded")
      .limit(10_000);

    if (error) throw error;

    const netAmountMinor = (data ?? []).reduce(
      (sum, row) => sum + Number(row.net_amount_minor ?? 0),
      0,
    );
    const progress = Math.min(100, (netAmountMinor / TARGET_HUF_MINOR) * 100);

    return NextResponse.json({
      targetHuf: 45_000,
      raisedHuf: netAmountMinor / 100,
      remainingHuf: Math.max(0, TARGET_HUF_MINOR - netAmountMinor) / 100,
      progress: Number(progress.toFixed(1)),
      targetReached: netAmountMinor >= TARGET_HUF_MINOR,
      accounting: "verified_net_after_stripe_fees_and_refunds",
    }, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("[castle/fundraising] failed to read total", error);
    return NextResponse.json(
      { error: "A támogatási összesítés most nem érhető el." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
