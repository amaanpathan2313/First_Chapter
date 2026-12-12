import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";

// Verifies Razorpay HMAC-SHA256 payment signature server-side and unlocks /i/:slug to paid: true automatically.
export default async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const keySecret = Netlify.env.get("RAZORPAY_KEY_SECRET");
  if (!keySecret) {
    return Response.json({ error: "Razorpay not configured" }, { status: 400 });
  }

  const { slug, razorpay_order_id, razorpay_payment_id, razorpay_signature } = await req.json();
  if (!slug || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return Response.json({ error: "Missing verification parameters" }, { status: 400 });
  }

  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest("hex");

  if (expected !== razorpay_signature) {
    return Response.json({ error: "Invalid payment signature" }, { status: 403 });
  }

  const store = getStore({ name: "pathan-invites", consistency: "strong" });
  const existing = await store.get(slug, { type: "json" }) as Record<string, unknown> | null;
  if (!existing) {
    return Response.json({ error: "Invitation not found" }, { status: 404 });
  }

  const updated = {
    ...existing,
    paid: true,
    status: "paid",
    utr: razorpay_payment_id,
    updatedAt: new Date().toISOString()
  };
  await store.setJSON(slug, updated);

  return Response.json({ verified: true, paid: true, url: `/i/${slug}` });
};

export const config: Config = {
  path: "/api/razorpay-verify"
};
