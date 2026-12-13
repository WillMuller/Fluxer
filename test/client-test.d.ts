// Declaração de tipos do cliente Prisma de teste (SQLite), gerado em
// node_modules/.prisma/client-test a partir de prisma/schema.test.prisma.
// Ele tem a mesma forma do cliente de produção, então cumpre o contrato Db.

declare module '.prisma/client-test' {
  import type { Db } from '../src/db';

  export class PrismaClient implements Db {
    constructor(options?: {
      datasources?: { db?: { url?: string } };
    });
    company: Db['company'];
    user: Db['user'];
    product: Db['product'];
    agent: Db['agent'];
    agentVersion: Db['agentVersion'];
    contact: Db['contact'];
    conversation: Db['conversation'];
    message: Db['message'];
    stage: Db['stage'];
    deal: Db['deal'];
    automation: Db['automation'];
    integration: Db['integration'];
    dailyMetric: Db['dailyMetric'];
    followUp: Db['followUp'];
    $transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
    $executeRawUnsafe(query: string): Promise<number>;
    $disconnect(): Promise<void>;
  }
}
