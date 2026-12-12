import type { Config } from "@netlify/functions";

// Creates a Razorpay order when RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET are configured in Netlify env vars.
export default async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const keyId = Netlify.env.get("RAZORPAY_KEY_ID");
  const keySecret = Netlify.env.get("RAZORPAY_KEY_SECRET");
  if (!keyId || !keySecret) {
    return Response.json({ configured: false, mode: "manual_upi" }, { status: 200 });
  }

  const { amountInr, slug } = await req.json();
  const amountPaise = Math.max(100, Math.round(Number(amountInr || 499) * 100));
  const auth = btoa(`${keyId}:${keySecret}`);

  const rzRes = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: "INR",
      receipt: `pi_${slug || Date.now()}`
    })
  });

  if (!rzRes.ok) {
    return Response.json({ error: "Failed to create Razorpay order" }, { status: 502 });
  }

  const order = await rzRes.json();
  return Response.json({
    configured: true,
    keyId,
    orderId: order.id,
    amount: order.amount,
    currency: order.currency
  });
};

export const config: Config = {
  path: "/api/razorpay-order"
};
