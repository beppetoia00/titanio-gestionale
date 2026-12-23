import type { PaymentMethod } from "@/generated/prisma/client";
import type { Session } from "./auth";

export const eur = (v: number | string | { toString(): string } | null | undefined) => {
  const n = typeof v === "number" ? v : Number(v?.toString() ?? 0);
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(
    Number.isFinite(n) ? n : 0,
  );
};

export const num = (v: { toString(): string } | number | null | undefined) =>
  typeof v === "number" ? v : Number(v?.toString() ?? 0) || 0;

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  CONTANTI: "Contanti",
  BANCOMAT: "Bancomat",
  CARTA: "Carta",
  ALTRO: "Altro",
  CREDITO: "Credito",
  ABBONAMENTO: "Abbonamento",
  SOSPESO: "Sospeso",
};

/**
 * Regola Titanio: ai dipendenti (ruolo STAFF) i pagamenti in contanti
 * non vengono mostrati da nessuna parte, storico compreso.
 * Questa funzione è l'unico punto in cui si decide cosa vedono.
 */
export const paymentVisibleTo = (session: Session | null, method: PaymentMethod) =>
  session?.role === "ADMIN" || method !== "CONTANTI";

/**
 * Regola Titanio: i recapiti dei clienti (cellulare e telefono) sono visibili
 * solo all'admin. Lo staff può inserirli per un nuovo cliente ma non vederli né modificarli dopo.
 */
/** Numeri di telefono e WhatsApp: visibili a tutti gli utenti loggati (richiesta Titanio: anche lo staff). */
export const contactsVisibleTo = (session: Session | null) => !!session;

export const paymentsWhereFor = (session: Session | null) =>
  session?.role === "ADMIN" ? {} : { method: { not: "CONTANTI" as PaymentMethod } };

/** Regola Titanio: lo staff non deve sapere chi ha pagato in contanti → un passaggio con anche un solo pagamento in contanti sparisce del tutto (storico, scheda cliente, dashboard, agenda). */
export const saleHiddenFor = (session: Session | null, payments: { method: PaymentMethod }[]) =>
  session?.role !== "ADMIN" && payments.some((p) => p.method === "CONTANTI");

/** Filtro Prisma per le vendite visibili al ruolo (per lo staff: nessun pagamento in contanti). */
export const salesWhereFor = (session: Session | null) =>
  session?.role === "ADMIN" ? {} : { payments: { none: { method: "CONTANTI" as PaymentMethod } } };

/** Filtro Prisma per gli appuntamenti visibili al ruolo: per lo staff spariscono quelli con cassa chiusa (COMPLETATO) in contanti. */
export const appointmentsWhereFor = (session: Session | null) =>
  session?.role === "ADMIN" ? {} : { OR: [{ sale: null }, { sale: { status: { not: "COMPLETATO" as const } } }, { sale: { payments: { none: { method: "CONTANTI" as PaymentMethod } } } }] };

/** Filtra una lista di pagamenti secondo il ruolo. */
export function filterPayments<T extends { method: PaymentMethod }>(session: Session | null, payments: T[]) {
  return payments.filter((p) => paymentVisibleTo(session, p.method));
}

/** Somma importi visibili. */
export function visibleTotal<T extends { method: PaymentMethod; amount: { toString(): string } | number }>(
  session: Session | null,
  payments: T[],
) {
  return filterPayments(session, payments).reduce((acc, p) => acc + num(p.amount), 0);
}
