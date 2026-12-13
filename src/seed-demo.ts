// Grava (ou apaga) a demonstração fictícia no banco.
// A demonstração entra com ids explícitos — os mesmos da versão em
// arquivo JSON — para os links e testes continuarem iguais.

import type { Db } from './db';
import { buildDemoData } from './seed-data';

const TABLES = [
  'Company', 'User', 'Product', 'Agent', 'AgentVersion', 'Contact',
  'Conversation', 'Message', 'Stage', 'Deal', 'Automation', 'Integration',
  'DailyMetric', 'FollowUp',
];

export async function clearAll(db: Db): Promise<void> {
  // Sem chaves estrangeiras entre as tabelas (ids são referências simples),
  // então a ordem de apagar não importa.
  await db.followUp.deleteMany();
  await db.dailyMetric.deleteMany();
  await db.integration.deleteMany();
  await db.automation.deleteMany();
  await db.deal.deleteMany();
  await db.stage.deleteMany();
  await db.message.deleteMany();
  await db.conversation.deleteMany();
  await db.contact.deleteMany();
  await db.agentVersion.deleteMany();
  await db.agent.deleteMany();
  await db.product.deleteMany();
  await db.user.deleteMany();
  await db.company.deleteMany();
}

export async function seedDemo(db: Db): Promise<void> {
  const demo = buildDemoData();
  await db.company.createMany({ data: demo.companies });
  await db.user.createMany({ data: demo.users });
  await db.product.createMany({ data: demo.products });
  await db.agent.createMany({ data: demo.agents });
  await db.agentVersion.createMany({ data: demo.agentVersions });
  await db.contact.createMany({ data: demo.contacts });
  await db.conversation.createMany({ data: demo.conversations });
  await db.message.createMany({ data: demo.messages });
  await db.stage.createMany({ data: demo.stages });
  await db.deal.createMany({ data: demo.deals });
  await db.automation.createMany({ data: demo.automations });
  await db.integration.createMany({ data: demo.integrations });
  await db.dailyMetric.createMany({ data: demo.dailyMetrics });

  // No PostgreSQL, inserir id explícito não avança a sequence do
  // autoincremento; sem alinhar, o próximo cadastro colidiria com a
  // demonstração. No SQLite (testes) a chamada falha e é ignorada.
  for (const table of TABLES) {
    try {
      await db.$executeRawUnsafe(
        `SELECT setval('"${table}_id_seq"', (SELECT COALESCE(MAX(id), 1) FROM "${table}"))`,
      );
    } catch {
      // SQLite ou sequence inexistente: nada a fazer.
    }
  }
}

export async function resetData(db: Db, demo: boolean): Promise<void> {
  await clearAll(db);
  if (demo) await seedDemo(db);
}
