/**
 * Provider WhatsApp intercambiabili.
 *  - "meta":   WhatsApp Business Cloud API (consigliato, ufficiale Meta)
 *  - "twilio": Twilio WhatsApp
 *  - "log":    non invia, registra soltanto (sviluppo / test)
 */
export type SendResult = { ok: boolean; providerId?: string; error?: string };

export function normalizePhone(raw: string, prefix = "+39") {
  let p = raw.replace(/[^\d+]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (!p.startsWith("+")) p = prefix + p.replace(/^0+/, "");
  return p;
}

export async function sendWhatsApp(to: string, body: string, opts?: { templateName?: string; params?: string[]; mediaUrl?: string }): Promise<SendResult> {
  const provider = process.env.WHATSAPP_PROVIDER ?? "log";
  const phone = normalizePhone(to);
  try {
    if (provider === "meta") {
      const id = process.env.WHATSAPP_PHONE_NUMBER_ID;
      const token = process.env.WHATSAPP_ACCESS_TOKEN;
      if (!id || !token) return { ok: false, error: "Meta Cloud API non configurata" };
      const payload = opts?.templateName
        ? {
            messaging_product: "whatsapp",
            to: phone.replace("+", ""),
            type: "template",
            template: {
              name: opts.templateName,
              language: { code: "it" },
              components: opts.params?.length
                ? [{ type: "body", parameters: opts.params.map((t) => ({ type: "text", text: t })) }]
                : undefined,
            },
          }
        : opts?.mediaUrl
          ? { messaging_product: "whatsapp", to: phone.replace("+", ""), type: metaMediaType(opts.mediaUrl), [metaMediaType(opts.mediaUrl)]: { link: opts.mediaUrl, ...(body ? { caption: body } : {}) } }
          : { messaging_product: "whatsapp", to: phone.replace("+", ""), type: "text", text: { body } };
      const r = await fetch(`https://graph.facebook.com/v21.0/${id}/messages`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = (await r.json()) as { messages?: { id: string }[]; error?: { message: string } };
      if (!r.ok) return { ok: false, error: j.error?.message ?? `HTTP ${r.status}` };
      return { ok: true, providerId: j.messages?.[0]?.id };
    }
    if (provider === "twilio") {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const tok = process.env.TWILIO_AUTH_TOKEN;
      const from = process.env.TWILIO_WHATSAPP_FROM;
      if (!sid || !tok || !from) return { ok: false, error: "Twilio non configurato (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM)" };
      const fromAddr: Record<string, string> = from.startsWith("MG") ? { MessagingServiceSid: from } : { From: `whatsapp:${from.replace(/^whatsapp:/, "")}` };
      // Fuori dalla finestra di 24h WhatsApp accetta solo template approvati: su Twilio sono i "Content Template" (SID HX…)
      const form = new URLSearchParams({ ...fromAddr, To: `whatsapp:${phone}` });
      // stati di consegna (consegnato / letto / errore) → webhook del gestionale
      if (process.env.APP_URL) form.set("StatusCallback", `${process.env.APP_URL.replace(/\/$/, "")}/api/whatsapp/webhook`);
      if (opts?.templateName?.startsWith("HX")) {
        form.set("ContentSid", opts.templateName);
        if (opts.params?.length) form.set("ContentVariables", JSON.stringify(Object.fromEntries(opts.params.map((v, i) => [String(i + 1), v]))));
      } else {
        // allegato (foto, vocale, video): URL pubblico che Twilio scarica; il testo diventa la didascalia
        if (opts?.mediaUrl) form.set("MediaUrl", opts.mediaUrl);
        if (body || !opts?.mediaUrl) form.set("Body", body);
      }
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST",
        headers: { authorization: "Basic " + Buffer.from(`${sid}:${tok}`).toString("base64") },
        body: form,
      });
      const j = (await r.json()) as { sid?: string; message?: string; code?: number };
      if (!r.ok) return { ok: false, error: twilioErrorIt(j.code, j.message) ?? `HTTP ${r.status}` };
      return { ok: true, providerId: j.sid };
    }
    console.log(`[whatsapp:log] → ${phone}: ${body}${opts?.mediaUrl ? ` [media ${opts.mediaUrl}]` : ""}`);
    return { ok: true, providerId: "log-" + Date.now() };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

const metaMediaType = (url: string) => (/\.(jpe?g|png|webp)(\?|$)/i.test(url) ? "image" : /\.(mp4|3gp)(\?|$)/i.test(url) ? "video" : /\.(ogg|oga|mp3|m4a|aac|amr)(\?|$)/i.test(url) ? "audio" : "document");

/** Messaggi d'errore Twilio più frequenti, in italiano. */
function twilioErrorIt(code: number | undefined, message: string | undefined) {
  if (!message) return undefined;
  if (code === 20003 || /compliance profile is not approved/i.test(message)) return "Twilio sta ancora verificando il profilo aziendale del salone (Trust Hub): gli invii si sbloccano automaticamente all'approvazione. Riprova più tardi dallo Storico.";
  if (code === 63016) return "Fuori dalla finestra di 24 ore: la cliente deve prima scriverti, oppure usa un modello approvato (promemoria, auguri).";
  if (code === 63024 || code === 63003) return "Numero non raggiungibile su WhatsApp.";
  if (code === 21211 || code === 21614) return "Numero di telefono non valido.";
  if (code === 63005 || code === 12300 || code === 11200) return "Allegato non accettato da WhatsApp (formato o dimensione).";
  if (code === 63049) return "La cliente ha bloccato i messaggi commerciali o il numero del salone.";
  return `${message}${code ? ` (Twilio ${code})` : ""}`;
}

export const waLink = (to: string, text?: string) =>
  `https://wa.me/${normalizePhone(to).replace("+", "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
