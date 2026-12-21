import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  await prisma.salon.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      name: "Titanio Parrucchieri",
      city: "Roma",
      mobile: "+39 388 461 6732", // numero WhatsApp Business del salone
      website: "https://titanioparrucchieri.it",
      instagram: "titanioparrucchieri",
      openingHours: {
        lunedi: { stato: "chiuso" },
        martedi: { stato: "aperto", f1: { inizio: "10:00", fine: "20:00" } },
        mercoledi: { stato: "aperto", f1: { inizio: "10:00", fine: "20:00" } },
        giovedi: { stato: "aperto", f1: { inizio: "10:00", fine: "20:00" } },
        venerdi: { stato: "aperto", f1: { inizio: "10:00", fine: "20:00" } },
        sabato: { stato: "aperto", f1: { inizio: "10:00", fine: "20:00" } },
        domenica: { stato: "chiuso" },
      },
    },
  });

  const adminPw = process.env.SEED_ADMIN_PASSWORD ?? "Titanio2026!";
  const staffPw = process.env.SEED_STAFF_PASSWORD ?? "Salone2026!";
  await prisma.user.upsert({
    where: { email: "admin@titanioparrucchieri.it" },
    update: {},
    create: {
      email: "admin@titanioparrucchieri.it",
      name: "Amministratore",
      role: "ADMIN",
      passwordHash: await bcrypt.hash(adminPw, 10),
    },
  });
  await prisma.user.upsert({
    where: { email: "staff@titanioparrucchieri.it" },
    update: {},
    create: {
      email: "staff@titanioparrucchieri.it",
      name: "Reception",
      role: "STAFF",
      passwordHash: await bcrypt.hash(staffPw, 10),
    },
  });

  const templates = [
    {
      key: "PROMEMORIA_APPUNTAMENTO",
      name: "Promemoria appuntamento (24h prima)",
      body: "Ciao {{nome}}! Ti ricordiamo il tuo appuntamento da Titanio {{data}} alle {{ora}} con {{operatore}} per {{servizi}}. Se non puoi venire, avvisaci rispondendo a questo messaggio. A presto! ✂️",
      offsetMinutes: -24 * 60,
    },
    {
      key: "CONFERMA_PRENOTAZIONE",
      name: "Conferma prenotazione",
      body: "Ciao {{nome}}, la tua prenotazione da Titanio è confermata per {{data}} alle {{ora}} ({{servizi}}). Ti aspettiamo!",
      offsetMinutes: 0,
    },
    {
      key: "COMPLEANNO",
      name: "Auguri di compleanno",
      body: "Tanti auguri {{nome}}! 🎂 Il team Titanio ti augura una splendida giornata. Passa a trovarci: abbiamo un pensiero per te.",
      sendHour: 9,
    },
    {
      key: "POST_VISITA",
      name: "Grazie post visita",
      body: "Grazie {{nome}} per essere passata da Titanio oggi! Se ti va, lasciaci una recensione: ci aiuta tantissimo. 🙏",
      offsetMinutes: 180,
    },
    {
      key: "RECUPERO_ASSENTI",
      name: "Recupero clienti assenti",
      body: "Ciao {{nome}}, è un po' che non ci vediamo da Titanio! Vuoi prenotare il tuo prossimo appuntamento? Rispondi a questo messaggio e ti troviamo il posto migliore.",
      daysThreshold: 60,
      sendHour: 10,
    },
    {
      key: "BENVENUTO",
      name: "Benvenuto nuovo cliente",
      body: "Benvenuta/o in Titanio, {{nome}}! Da oggi riceverai da noi solo i promemoria dei tuoi appuntamenti e qualche novità. Grazie per averci scelto.",
      offsetMinutes: 30,
    },
  ] as const;

  for (const t of templates) {
    const tpl = await prisma.messageTemplate.create({
      data: { name: t.name, body: t.body, channel: "WHATSAPP" },
    });
    await prisma.automation.upsert({
      where: { trigger: t.key },
      update: {},
      create: {
        trigger: t.key,
        templateId: tpl.id,
        active: t.key === "PROMEMORIA_APPUNTAMENTO",
        offsetMinutes: "offsetMinutes" in t ? t.offsetMinutes : 0,
        sendHour: "sendHour" in t ? t.sendHour : null,
        daysThreshold: "daysThreshold" in t ? t.daysThreshold : null,
      },
    });
  }

  console.log("Seed completato. Admin: admin@titanioparrucchieri.it / " + adminPw);
}

main().finally(() => prisma.$disconnect());
