import { PrismaClient } from '@prisma/client';
import { createApp } from './app';
import { adaptDb } from './db';
import { seedDemo } from './seed-demo';

const PORT = Number(process.env.PORT) || 3000;

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  const db = adaptDb(prisma);

  // Demonstração fictícia só quando pedido explicitamente
  // (FLUXER_SEED_DEMO=1, como no docker-compose) e o banco está vazio.
  // Sem a variável, o sistema nasce vazio, pronto para a empresa real.
  if (process.env.FLUXER_SEED_DEMO === '1') {
    const companies = await db.company.count();
    if (companies === 0) {
      await seedDemo(db);
      console.log('Demonstração fictícia criada (empresas DEMONSTRAÇÃO).');
    }
  }

  const app = createApp(db);
  app.listen(PORT, () => {
    console.log(`Fluxer rodando em http://localhost:${PORT}`);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
