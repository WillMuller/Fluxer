import type {
  AgentRow,
  AgentVersionRow,
  AutomationRow,
  CompanyRow,
  ContactRow,
  ConversationRow,
  DailyMetricRow,
  DealRow,
  FollowUpRow,
  IntegrationRow,
  MessageRow,
  ProductRow,
  StageRow,
  UserRow,
} from './types';

// Contrato mínimo de banco que a API usa. Em produção quem cumpre esse
// contrato é o PrismaClient do PostgreSQL (@prisma/client); nos testes,
// o cliente gerado a partir de prisma/schema.test.prisma (SQLite).
// Como os dois clientes do Prisma têm a mesma forma, a tipagem estrutural
// aceita qualquer um deles sem cast (ver adaptDb).

export type CreateOf<Row> = Omit<Row, 'id'> & { id?: number };

export interface Delegate<Row> {
  findMany(args?: {
    where?: Record<string, unknown>;
    orderBy?: Record<string, 'asc' | 'desc'>;
  }): Promise<Row[]>;
  findUnique(args: { where: { id: number } }): Promise<Row | null>;
  create(args: { data: CreateOf<Row> }): Promise<Row>;
  createMany(args: { data: CreateOf<Row>[] }): Promise<{ count: number }>;
  update(args: {
    where: { id: number };
    data: Partial<CreateOf<Row>>;
  }): Promise<Row>;
  delete(args: { where: { id: number } }): Promise<Row>;
  deleteMany(args?: {
    where?: Record<string, unknown>;
  }): Promise<{ count: number }>;
  count(args?: { where?: Record<string, unknown> }): Promise<number>;
}

export interface Db {
  company: Delegate<CompanyRow>;
  user: Delegate<UserRow>;
  product: Delegate<ProductRow>;
  agent: Delegate<AgentRow>;
  agentVersion: Delegate<AgentVersionRow>;
  contact: Delegate<ContactRow>;
  conversation: Delegate<ConversationRow>;
  message: Delegate<MessageRow>;
  stage: Delegate<StageRow>;
  deal: Delegate<DealRow>;
  automation: Delegate<AutomationRow>;
  integration: Delegate<IntegrationRow>;
  dailyMetric: Delegate<DailyMetricRow>;
  followUp: Delegate<FollowUpRow>;
  $transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  // Usado só pelo seed para alinhar as sequences do PostgreSQL depois de
  // inserir a demonstração com ids explícitos (no SQLite, a chamada falha
  // e é ignorada).
  $executeRawUnsafe(query: string): Promise<number>;
}

const DELEGATES = [
  'company', 'user', 'product', 'agent', 'agentVersion', 'contact',
  'conversation', 'message', 'stage', 'deal', 'automation', 'integration',
  'dailyMetric', 'followUp',
] as const;

// O $transaction do PrismaClient tem sobrecargas (array de operações ou
// função) que não casam estruturalmente com o contrato acima, então o
// cliente passa por este adaptador mínimo antes de entrar na API.
export function adaptDb(client: unknown): Db {
  const c = client as Record<string, unknown> & {
    $transaction: <T>(fn: (tx: unknown) => Promise<T>) => Promise<T>;
    $executeRawUnsafe: (query: string) => Promise<number>;
  };
  const db = {} as Record<string, unknown>;
  for (const name of DELEGATES) db[name] = c[name];
  db.$transaction = (fn: (tx: Db) => Promise<unknown>) =>
    c.$transaction((tx) => fn(tx as Db));
  db.$executeRawUnsafe = (query: string) => c.$executeRawUnsafe(query);
  return db as unknown as Db;
}
