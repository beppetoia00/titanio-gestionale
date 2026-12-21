import { prisma } from "./db";

export type CrmEvent = "client.created" | "client.updated" | "appointment.created" | "appointment.updated" | "sale.completed";

/**
 * Invia l'evento a tutte le integrazioni CRM attive che lo ascoltano.
 * WEBHOOK: POST JSON generico (Zapier, Make, n8n, CRM custom).
 * BREVO / HUBSPOT / MAILCHIMP: upsert del contatto via API ufficiale.
 * I token si leggono da config.tokenEnv (nome variabile d'ambiente) o config.token.
 */
export async function fireCrmEvent(event: CrmEvent, entityId: string) {
  const integrations = await prisma.crmIntegration.findMany({ where: { active: true, events: { has: event } } });
  if (!integrations.length) return;
  const payload = await buildPayload(event, entityId);
  await Promise.all(
    integrations.map(async (i) => {
      try {
        const res = await dispatch(i.provider, i.config as Record<string, string>, event, payload);
        await prisma.crmSyncLog.create({ data: { integrationId: i.id, event, entityId, ok: true, response: res.slice(0, 500) } });
        await prisma.crmIntegration.update({ where: { id: i.id }, data: { lastSyncAt: new Date() } });
      } catch (e) {
        await prisma.crmSyncLog.create({
          data: { integrationId: i.id, event, entityId, ok: false, response: String(e).slice(0, 500) },
        });
      }
    }),
  );
}

async function buildPayload(event: CrmEvent, id: string) {
  if (event.startsWith("client.")) {
    const c = await prisma.client.findUnique({ where: { id }, include: { tags: { include: { tag: true } }, source: true } });
    return { event, client: c && clientDto(c) };
  }
  if (event.startsWith("appointment.")) {
    const a = await prisma.appointment.findUnique({ where: { id }, include: { client: true, operator: true, services: { orderBy: { sortOrder: "asc" } } } });
    return {
      event,
      appointment: a && {
        id: a.id,
        startAt: a.startAt,
        endAt: a.endAt,
        status: a.status,
        operator: a.operator?.name,
        services: a.services.map((s) => s.name),
        client: a.client && clientDto(a.client),
      },
    };
  }
  const s = await prisma.sale.findUnique({ where: { id }, include: { client: true, items: true } });
  return {
    event,
    sale: s && {
      id: s.id,
      date: s.date,
      total: Number(s.total),
      items: s.items.map((i) => ({ type: i.type, name: i.name, qty: i.quantity, price: Number(i.price) })),
      client: s.client && clientDto(s.client),
    },
  };
}

function clientDto(c: {
  id: string; firstName: string; lastName: string; email: string | null; mobile: string | null; mobilePrefix: string;
  birthDate: Date | null; city: string | null; privacyMarketing: boolean; whatsappOptIn: boolean; points: number;
  tags?: { tag: { name: string } }[]; source?: { name: string } | null;
}) {
  return {
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    email: c.email,
    phone: c.mobile ? `${c.mobilePrefix}${c.mobile}` : null,
    birthDate: c.birthDate,
    city: c.city,
    marketingConsent: c.privacyMarketing,
    whatsappOptIn: c.whatsappOptIn,
    points: c.points,
    tags: c.tags?.map((t) => t.tag.name) ?? [],
    source: c.source?.name ?? null,
  };
}

const token = (cfg: Record<string, string>) => (cfg.tokenEnv ? process.env[cfg.tokenEnv] : cfg.token) ?? "";

async function dispatch(provider: string, cfg: Record<string, string>, event: CrmEvent, payload: unknown): Promise<string> {
  const p = payload as { client?: ReturnType<typeof clientDto> | null };
  switch (provider) {
    case "WEBHOOK": {
      const r = await fetch(cfg.url, {
        method: "POST",
        headers: { "content-type": "application/json", ...(cfg.secret ? { "x-titanio-secret": cfg.secret } : {}) },
        body: JSON.stringify({ source: "titanio-gestionale", sentAt: new Date().toISOString(), ...(payload as object) }),
      });
      return `${r.status}`;
    }
    case "BREVO": {
      if (!p.client?.email && !p.client?.phone) return "skip: nessun contatto";
      const r = await fetch("https://api.brevo.com/v3/contacts", {
        method: "POST",
        headers: { "api-key": token(cfg), "content-type": "application/json" },
        body: JSON.stringify({
          email: p.client.email ?? undefined,
          attributes: { NOME: p.client.firstName, COGNOME: p.client.lastName, SMS: p.client.phone, WHATSAPP: p.client.phone, PUNTI: p.client.points },
          listIds: cfg.listId ? [Number(cfg.listId)] : undefined,
          updateEnabled: true,
        }),
      });
      return `${r.status} ${await r.text()}`;
    }
    case "HUBSPOT": {
      if (!p.client) return "skip";
      const r = await fetch("https://api.hubapi.com/crm/v3/objects/contacts", {
        method: "POST",
        headers: { authorization: `Bearer ${token(cfg)}`, "content-type": "application/json" },
        body: JSON.stringify({
          properties: { email: p.client.email, firstname: p.client.firstName, lastname: p.client.lastName, phone: p.client.phone, city: p.client.city },
        }),
      });
      return `${r.status} ${await r.text()}`;
    }
    case "MAILCHIMP": {
      if (!p.client?.email) return "skip: nessuna email";
      const dc = token(cfg).split("-").pop();
      const r = await fetch(`https://${dc}.api.mailchimp.com/3.0/lists/${cfg.listId}/members`, {
        method: "POST",
        headers: { authorization: `Bearer ${token(cfg)}`, "content-type": "application/json" },
        body: JSON.stringify({
          email_address: p.client.email,
          status_if_new: "subscribed",
          merge_fields: { FNAME: p.client.firstName, LNAME: p.client.lastName, PHONE: p.client.phone },
        }),
      });
      return `${r.status}`;
    }
    case "ZOHO": {
      if (!p.client) return "skip";
      const r = await fetch(`${cfg.apiDomain ?? "https://www.zohoapis.eu"}/crm/v2/Contacts/upsert`, {
        method: "POST",
        headers: { authorization: `Zoho-oauthtoken ${token(cfg)}`, "content-type": "application/json" },
        body: JSON.stringify({ data: [{ First_Name: p.client.firstName, Last_Name: p.client.lastName, Email: p.client.email, Mobile: p.client.phone }] }),
      });
      return `${r.status}`;
    }
    case "GOOGLE_SHEETS": {
      // Apps Script web app URL che accetta POST JSON
      const r = await fetch(cfg.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event, ...(payload as object) }) });
      return `${r.status}`;
    }
    default:
      return "provider non supportato";
  }
}
