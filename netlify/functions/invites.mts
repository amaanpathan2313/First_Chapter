import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";

interface InviteFunctionItem {
  t: string;
  d: string;
  tm: string;
  v: string;
}

interface InviteRecord {
  slug: string;
  id: string;
  a: string;
  b: string;
  lang: string;
  date: string;
  time: string;
  venue: string;
  note?: string;
  rsvp?: string;
  target?: string;
  fns: InviteFunctionItem[];
  pkgLabel?: string;
  pkgPrice?: string;
  paid: boolean;
  status: "pending" | "paid";
  utr?: string;
  createdAt: string;
  updatedAt: string;
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return base || "invite";
}

function checkAdminAuth(req: Request): boolean {
  const configuredPin = Netlify.env.get("ADMIN_PIN");
  if (!configuredPin) return true;
  const provided = req.headers.get("x-admin-pin") || "";
  return provided === configuredPin;
}

export default async (req: Request, context: Context) => {
  const store = getStore({ name: "pathan-invites", consistency: "strong" });
  const slugParam = context.params?.slug;

  // GET /api/invites/:slug -> Fetch one invite for /i/:slug
  if (req.method === "GET" && slugParam) {
    const cleanSlug = slugify(slugParam);
    const record = await store.get(cleanSlug, { type: "json" }) as InviteRecord | null;
    if (!record) {
      return Response.json({ error: "Invitation not found" }, { status: 404 });
    }
    return Response.json(record, {
      headers: { "cache-control": "no-store" }
    });
  }

  // GET /api/invites -> Admin list of recent invites (pending & paid)
  if (req.method === "GET" && !slugParam) {
    if (!checkAdminAuth(req)) {
      return Response.json({ error: "Invalid Admin PIN" }, { status: 401 });
    }
    const { blobs } = await store.list();
    const recent = blobs.slice(0, 40);
    const items = await Promise.all(
      recent.map(async (b) => {
        const data = await store.get(b.key, { type: "json" }) as InviteRecord | null;
        return data;
      })
    );
    const valid = items
      .filter((x): x is InviteRecord => x !== null)
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return Response.json({ invites: valid }, {
      headers: { "cache-control": "no-store" }
    });
  }

  // POST /api/invites -> Create a new short-link invite (pending or paid if admin)
  if (req.method === "POST") {
    let body: Partial<InviteRecord>;
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const partnerA = (body.a || "").trim() || "Couple";
    const partnerB = (body.b || "").trim();
    const desiredSlug = body.slug
      ? slugify(body.slug)
      : slugify(partnerB ? `${partnerA}-${partnerB}` : partnerA);

    const isAdminPaid = Boolean(body.paid) && checkAdminAuth(req);
    const now = new Date().toISOString();

    const recordBase: Omit<InviteRecord, "slug"> = {
      id: body.id || "darbar",
      a: partnerA,
      b: partnerB,
      lang: body.lang || "en",
      date: body.date || "",
      time: body.time || "",
      venue: body.venue || "",
      note: body.note || "",
      rsvp: (body.rsvp || "").replace(/[^\d]/g, ""),
      target: body.target || "",
      fns: Array.isArray(body.fns) ? body.fns.slice(0, 3) : [],
      pkgLabel: body.pkgLabel || "",
      pkgPrice: body.pkgPrice || "",
      utr: (body.utr || "").trim(),
      paid: isAdminPaid,
      status: isAdminPaid ? "paid" : "pending",
      createdAt: now,
      updatedAt: now
    };

    // Try desired slug first, append 4-char random suffix if taken
    let finalSlug = desiredSlug;
    const existingEntry = await store.get(finalSlug);
    if (existingEntry !== null) {
      const suffix = Math.random().toString(36).slice(2, 6);
      finalSlug = `${desiredSlug}-${suffix}`;
    }
    await store.setJSON(finalSlug, { ...recordBase, slug: finalSlug });

    return Response.json(
      {
        slug: finalSlug,
        url: `/i/${finalSlug}`,
        status: recordBase.status,
        paid: recordBase.paid
      },
      { status: 201 }
    );
  }

  // PATCH /api/invites/:slug -> Admin approve/revoke payment or update UTR
  if (req.method === "PATCH" && slugParam) {
    if (!checkAdminAuth(req)) {
      return Response.json({ error: "Invalid Admin PIN" }, { status: 401 });
    }
    const cleanSlug = slugify(slugParam);
    const existing = await store.get(cleanSlug, { type: "json" }) as InviteRecord | null;
    if (!existing) {
      return Response.json({ error: "Invitation not found" }, { status: 404 });
    }

    let patch: Partial<InviteRecord>;
    try {
      patch = await req.json();
    } catch {
      return Response.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const nextPaid = typeof patch.paid === "boolean" ? patch.paid : existing.paid;
    const updated: InviteRecord = {
      ...existing,
      paid: nextPaid,
      status: nextPaid ? "paid" : "pending",
      utr: typeof patch.utr === "string" ? patch.utr.trim() : existing.utr,
      updatedAt: new Date().toISOString()
    };

    await store.setJSON(cleanSlug, updated);
    return Response.json(updated);
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config: Config = {
  path: ["/api/invites", "/api/invites/:slug"]
};
