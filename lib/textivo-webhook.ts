// Textivo -> Data Manager, live (John, 2026-12-08). Textivo calls /api/textivo-webhook on every reply, delivery, failure,
// opt-out, stage change and booked meeting. Each delivery is checked against the signing secret, stored as is,
// and starts a short read-only sync so the Tracker shows it within minutes instead of the next morning.
import crypto from "crypto";
import { rpc, select, upsert } from "./sb";
import { key, send, get } from "./textivo";

export const EVENTS = ["message.delivered", "message.failed", "message.received", "message.opt_out", "lead_stage.changed",
  "opportunity.stage_changed", "appointment.booked", "campaign.completed"];
const MAX_AGE_S = 5 * 60;

// X-Textivo-Signature: t=<unix>,v1=<hex> ; HMAC-SHA256 over "<t>.<raw body>" with the endpoint secret
export function verify(raw: string, header: string | null, secret: string) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => { const i = p.indexOf("="); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
  const t = Number(parts.t); const v1 = String(parts.v1 || "");
  if (!t || !v1 || Math.abs(Date.now() / 1000 - t) > MAX_AGE_S) return false;
  const want = crypto.createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return want.length === v1.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(v1));
}

export async function webhookSecret() { return rpc<string>("app_secret", { p_name: "textivo_webhook_secret" }); }

export async function storeEvent(body: any) {
  const event = String(body?.event ?? body?.type ?? "unknown");
  const delivery = body?.id ?? body?.deliveryId ?? body?.eventId ?? null;
  await upsert("textivo_webhook_events", [{ event, delivery_id: delivery ? String(delivery) : null, data: body }], { onConflict: "delivery_id", ignore: true });
  return event;
}

// Registers (or re-points) our endpoint in Textivo. The signing secret Textivo returns goes straight into Vault.
export async function setupWebhook(url: string) {
  const k = await key();
  const existing = ((await get(k, "/webhooks"))?.data || []).find((w: any) => w.url === url);
  if (existing) {
    await send(k, "PATCH", `/webhooks/${existing.id}`, { events: EVENTS, enabled: true, description: "Data Manager · live Tracker updates" });
    if (!(await webhookSecret())) {   // registered before but the secret was lost: get a new one
      const j = await send(k, "POST", `/webhooks/${existing.id}/rotate-secret`, {});
      await rpc("set_app_secret", { p_name: "textivo_webhook_secret", p_value: String(j?.data?.secret ?? j?.secret) });
    }
    return { ok: true, id: existing.id, updated: true };
  }
  const j = await send(k, "POST", "/webhooks", { url, events: EVENTS, description: "Data Manager · live Tracker updates" });
  const secret = j?.data?.secret ?? j?.secret;
  if (!secret) throw new Error("Textivo registered the endpoint but returned no signing secret");
  await rpc("set_app_secret", { p_name: "textivo_webhook_secret", p_value: String(secret) });
  return { ok: true, id: j?.data?.id ?? j?.id, created: true };
}

export async function sendTestEvent() {
  const k = await key();
  const hook = ((await get(k, "/webhooks"))?.data || []).find((w: any) => /\/api\/textivo-webhook$/.test(w.url || ""));
  if (!hook) throw new Error("Live updates are not switched on yet");
  return send(k, "POST", `/webhooks/${hook.id}/test`, { event: "message.received" });
}

export async function lastEvents(limit = 1) {
  return select("textivo_webhook_events", { select: "event,received_at", order: "received_at.desc", limit: String(limit) });
}
