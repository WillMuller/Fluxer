// Seed do Fluxer: grava a demonstração fictícia (duas empresas marcadas
// DEMONSTRAÇÃO) se o banco estiver vazio. Rode com `npm run seed`.
// Para começar do zero de verdade, use o botão "Começar do zero" no
// painel ou apague as empresas — o seed não sobrescreve dados existentes.

import { PrismaClient } from '@prisma/client';
import { adaptDb } from '../src/db';
import { seedDemo } from '../src/seed-demo';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const db = adaptDb(prisma);
  const companies = await db.company.count();
  if (companies > 0) {
    console.log(`Banco já tem ${companies} empresa(s); demonstração não gravada.`);
    return;
  }
  await seedDemo(db);
  console.log('Demonstração fictícia gravada (Bela Essência + Impulso Digital).');
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
