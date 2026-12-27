import { prisma } from "./db";

/**
 * Sincronizzazione agenda → Google Calendar (account del salone, es. titanioappia@gmail.com).
 * OAuth 2.0: /api/google/connect avvia il flusso, /api/google/callback salva i token.
 * Variabili: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, APP_URL.
 */
const SCOPE = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/userinfo.email";

export function googleAuthUrl(state: string) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: `${process.env.APP_URL ?? ""}/api/google/callback`,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    scope: SCOPE,
    state,
    login_hint: "titanioappia@gmail.com",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function exchangeCode(code: string) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: `${process.env.APP_URL ?? ""}/api/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  const j = (await r.json()) as { access_token: string; refresh_token?: string; expires_in: number; error?: string };
  if (!r.ok) throw new Error(j.error ?? "token error");
  const me = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { authorization: `Bearer ${j.access_token}` } })
    .then((x) => x.json() as Promise<{ email?: string }>)
    .catch(() => ({ email: undefined }));
  const prev = await prisma.googleCalendarConfig.findUnique({ where: { id: "default" } });
  await prisma.googleCalendarConfig.upsert({
    where: { id: "default" },
    update: {
      accessToken: j.access_token,
      refreshToken: j.refresh_token ?? prev?.refreshToken,
      expiresAt: new Date(Date.now() + j.expires_in * 1000),
      accountEmail: me.email ?? prev?.accountEmail,
      active: true,
      lastError: null,
    },
    create: {
      id: "default",
      accessToken: j.access_token,
      refreshToken: j.refresh_token,
      expiresAt: new Date(Date.now() + j.expires_in * 1000),
      accountEmail: me.email,
      active: true,
    },
  });
}

async function accessToken() {
  const cfg = await prisma.googleCalendarConfig.findUnique({ where: { id: "default" } });
  if (!cfg?.active || !cfg.refreshToken) return null;
  if (cfg.accessToken && cfg.expiresAt && cfg.expiresAt.getTime() > Date.now() + 60_000) return { token: cfg.accessToken, cfg };
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: cfg.refreshToken,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      grant_type: "refresh_token",
    }),
  });
  const j = (await r.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!j.access_token) {
    await prisma.googleCalendarConfig.update({ where: { id: "default" }, data: { lastError: j.error ?? "refresh failed" } });
    return null;
  }
  await prisma.googleCalendarConfig.update({
    where: { id: "default" },
    data: { accessToken: j.access_token, expiresAt: new Date(Date.now() + (j.expires_in ?? 3600) * 1000) },
  });
  return { token: j.access_token, cfg };
}

export async function syncAppointmentToGoogle(appointmentId: string) {
  const auth = await accessToken();
  if (!auth) return;
  const a = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: { client: true, operator: true, services: { orderBy: { sortOrder: "asc" } } },
  });
  if (!a) return;
  if (a.status === "ANNULLATO") return deleteGoogleEvent(appointmentId);
  const who = a.client ? `${cap(a.client.lastName)} ${cap(a.client.firstName)}` : a.clientName ?? "Cliente";
  // Invito via email alla cliente: solo se attivo nelle impostazioni e se in scheda c'è un indirizzo valido
  const clientEmail = a.client?.email?.trim().toLowerCase();
  const invite = auth.cfg.inviteClients && clientEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clientEmail);
  const body = {
    summary: `${who} · ${a.services.map((s) => s.name).join(", ")}`,
    description: [a.operator && `Operatore: ${a.operator.name}`, a.client?.mobile && `Tel: ${a.client.mobilePrefix}${a.client.mobile}`, a.notes]
      .filter(Boolean)
      .join("\n"),
    start: { dateTime: a.startAt.toISOString(), timeZone: "Europe/Rome" },
    end: { dateTime: a.endAt.toISOString(), timeZone: "Europe/Rome" },
    location: "Titanio Parrucchieri · Roma",
    extendedProperties: { private: { titanioId: a.id } },
    guestsCanInviteOthers: false,
    guestsCanSeeOtherGuests: false,
    // solo popup: i promemoria via email di Google intasavano la casella del salone
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 24 * 60 }] },
    ...(invite ? { attendees: [{ email: clientEmail, displayName: who, responseStatus: "needsAction" }] } : {}),
  };
  const cal = encodeURIComponent(auth.cfg.calendarId);
  // sendUpdates=all: Google invia alla cliente l'email di invito (creazione) e di aggiornamento (spostamento)
  const url = a.googleEventId
    ? `https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${a.googleEventId}?sendUpdates=all`
    : `https://www.googleapis.com/calendar/v3/calendars/${cal}/events?sendUpdates=all`;
  const r = await fetch(url, {
    method: a.googleEventId ? "PATCH" : "POST",
    headers: { authorization: `Bearer ${auth.token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await r.json()) as { id?: string; error?: { message: string } };
  if (!r.ok) {
    await prisma.googleCalendarConfig.update({ where: { id: "default" }, data: { lastError: j.error?.message ?? `HTTP ${r.status}` } });
    return;
  }
  await prisma.appointment.update({ where: { id: a.id }, data: { googleEventId: j.id } });
  await prisma.googleCalendarConfig.update({ where: { id: "default" }, data: { lastSyncAt: new Date(), lastError: null } });
}

/**
 * Videochiamata: crea un evento "adesso" nel calendario del salone con una stanza Google Meet e ritorna il link.
 * (WhatsApp Business non permette le chiamate via API: la cliente riceve il link e entra dal telefono.)
 */
export async function createMeetLink(title: string, minutes = 30): Promise<{ url: string } | { error: string }> {
  const auth = await accessToken();
  if (!auth) return { error: "Google Calendar non collegato: vai in Impostazioni → Google Calendar." };
  const start = new Date();
  const body = {
    summary: title,
    start: { dateTime: start.toISOString(), timeZone: "Europe/Rome" },
    end: { dateTime: new Date(start.getTime() + minutes * 60_000).toISOString(), timeZone: "Europe/Rome" },
    conferenceData: { createRequest: { requestId: `titanio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, conferenceSolutionKey: { type: "hangoutsMeet" } } },
    reminders: { useDefault: false },
  };
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(auth.cfg.calendarId)}/events?conferenceDataVersion=1`, {
    method: "POST",
    headers: { authorization: `Bearer ${auth.token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await r.json()) as { hangoutLink?: string; conferenceData?: { entryPoints?: { entryPointType: string; uri: string }[] }; error?: { message: string } };
  if (!r.ok) return { error: j.error?.message ?? `Google: HTTP ${r.status}` };
  const url = j.hangoutLink ?? j.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video")?.uri;
  return url ? { url } : { error: "Google non ha creato la stanza Meet (riprova)." };
}

export async function deleteGoogleEvent(appointmentId: string) {
  const auth = await accessToken();
  if (!auth) return;
  const a = await prisma.appointment.findUnique({ where: { id: appointmentId } });
  if (!a?.googleEventId) return;
  // sendUpdates=all: la cliente riceve l'email di annullamento
  await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(auth.cfg.calendarId)}/events/${a.googleEventId}?sendUpdates=all`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${auth.token}` },
  });
  await prisma.appointment.update({ where: { id: appointmentId }, data: { googleEventId: null } });
}

/**
 * Rimuove dal calendario Google TUTTI gli eventi creati dal gestionale (riconosciuti dalla proprietà privata titanioId),
 * senza mandare email a nessuno. Serve per svuotare il calendario dopo aver spento la sincronizzazione.
 */
export async function purgeGoogleEvents(batch = 60): Promise<{ removed: number; remaining: number; error?: string }> {
  const auth = await accessToken();
  if (!auth) return { removed: 0, remaining: 0, error: "Google Calendar non collegato" };
  const cal = encodeURIComponent(auth.cfg.calendarId);
  const headers = { authorization: `Bearer ${auth.token}` };
  // un blocco per volta (il server ha un tempo massimo per richiesta): il bottone si ripreme finché non resta nulla
  const qs = new URLSearchParams({ privateExtendedProperty: "titanioId=*", maxResults: String(batch + 1), showDeleted: "false", singleEvents: "true" });
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events?${qs}`, { headers });
  const j = (await r.json()) as { items?: { id: string; status?: string }[]; nextPageToken?: string; error?: { message: string } };
  if (!r.ok) return { removed: 0, remaining: 0, error: j.error?.message ?? `HTTP ${r.status}` };
  const items = (j.items ?? []).filter((e) => e.status !== "cancelled");
  let removed = 0;
  for (const ev of items.slice(0, batch)) {
    const d = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${ev.id}?sendUpdates=none`, { method: "DELETE", headers });
    if (d.ok || d.status === 404 || d.status === 410) removed++;
    await new Promise((res) => setTimeout(res, 80)); // quota Google
  }
  const remaining = Math.max(0, items.length - batch) + (j.nextPageToken ? 1 : 0);
  if (remaining === 0) {
    // solo il riferimento all'evento Google: gli appuntamenti in agenda restano intatti
    await prisma.appointment.updateMany({ where: { googleEventId: { not: null } }, data: { googleEventId: null } });
  }
  await prisma.googleCalendarConfig.update({ where: { id: "default" }, data: { lastSyncAt: new Date(), lastError: null } });
  return { removed, remaining };
}

const cap = (s: string) => s.replace(/\b\w/g, (m) => m.toUpperCase());
