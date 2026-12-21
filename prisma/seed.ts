import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { runSeed } from "../src/lib/seed";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

runSeed(prisma)
  .then((r) => console.log("Seed completato. Admin:", r.admin, "/", process.env.SEED_ADMIN_PASSWORD ?? "Titanio2026!"))
  .finally(() => prisma.$disconnect());
