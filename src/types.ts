// Fluxer — tipos centrais da API.
// As linhas (Row) espelham as tabelas do Prisma; os objetos de API são o
// formato que o painel consome (prompt, permissões e tags como objetos,
// métricas do agente agrupadas). Campos JSON ficam como texto no banco
// para o mesmo schema funcionar em PostgreSQL e no SQLite dos testes.

export interface CompanyRow {
  id: number;
  name: string;
  niche: string;
  demo: boolean;
  apiKey: string;
  followUpEnabled: boolean;
  followUpHours: number;
}

export interface UserRow {
  id: number;
  companyId: number;
  name: string;
  email: string;
  role: string;
  permissions: string; // JSON: { modulo: boolean }
}

export interface ProductRow {
  id: number;
  companyId: number;
  name: string;
  price: number;
  installments: number;
  coupon: string;
  freeShipping: boolean;
  warrantyDays: number;
  description: string;
}

export interface AgentPrompt {
  papel: string;
  objetivo: string;
  fatos: string;
  regras: string;
  fluxo: string;
  exemplos: string;
  formato: string;
  humano: string;
}

export interface AgentRow {
  id: number;
  companyId: number;
  productId: number;
  name: string;
  status: string;
  version: number;
  prompt: string; // JSON: AgentPrompt
  metricsConversations: number;
  metricsSales: number;
}

export interface AgentVersionRow {
  id: number;
  agentId: number;
  version: number;
  note: string;
  conversion: number;
  createdAt: Date;
  prompt: string; // JSON: AgentPrompt
}

export interface ContactRow {
  id: number;
  companyId: number;
  name: string;
  phone: string;
  channel: string;
  tags: string; // JSON: string[]
  score: number;
}

export interface ConversationRow {
  id: number;
  companyId: number;
  contactId: number;
  agentId: number;
  channel: string;
  status: string;
  phase: string;
  score: number;
  unread: number;
  updatedAt: Date;
  followUpSnoozedUntil: Date | null;
}

export interface MessageRow {
  id: number;
  conversationId: number;
  from: string;
  text: string;
  at: Date;
}

export interface StageRow {
  id: number;
  companyId: number;
  name: string;
  order: number;
}

export interface DealRow {
  id: number;
  companyId: number;
  contactId: number;
  productId: number;
  agentId: number;
  stageId: number;
  title: string;
  value: number;
  score: number;
  channel: string;
  owner: string;
  movedByAi: boolean;
  createdAt: Date;
}

export interface AutomationRow {
  id: number;
  companyId: number;
  name: string;
  trigger: string;
  action: string;
  active: boolean;
}

export interface IntegrationRow {
  id: number;
  companyId: number;
  type: string;
  name: string;
  status: string;
  config: string;
}

export interface DailyMetricRow {
  id: number;
  companyId: number;
  date: string; // AAAA-MM-DD
  conversations: number;
  sales: number;
  revenue: number;
}

export interface FollowUpRow {
  id: number;
  companyId: number;
  conversationId: number;
  contact: string;
  type: string;
  from: string;
  text: string;
  sentAt: Date;
}

// ---------- Objetos de API (formato do painel) ----------

export type Permissions = Record<string, boolean>;

export interface UserApi extends Omit<UserRow, 'permissions'> {
  permissions: Permissions;
}

export interface AgentApi
  extends Omit<AgentRow, 'prompt' | 'metricsConversations' | 'metricsSales'> {
  prompt: AgentPrompt;
  metrics: { conversations: number; sales: number };
}

export interface AgentVersionApi extends Omit<AgentVersionRow, 'prompt'> {
  prompt: AgentPrompt;
}

export interface ContactApi extends Omit<ContactRow, 'tags'> {
  tags: string[];
}

export const emptyPrompt = (): AgentPrompt => ({
  papel: '', objetivo: '', fatos: '', regras: '',
  fluxo: '', exemplos: '', formato: '', humano: '',
});

export function parsePrompt(raw: string): AgentPrompt {
  try {
    return { ...emptyPrompt(), ...(JSON.parse(raw) as Partial<AgentPrompt>) };
  } catch {
    return emptyPrompt();
  }
}

export function parsePermissions(raw: string): Permissions {
  try {
    return JSON.parse(raw) as Permissions;
  } catch {
    return {};
  }
}

export function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export const userToApi = (row: UserRow): UserApi => ({
  ...row,
  permissions: parsePermissions(row.permissions),
});

export const agentToApi = (row: AgentRow): AgentApi => {
  const { prompt, metricsConversations, metricsSales, ...rest } = row;
  return {
    ...rest,
    prompt: parsePrompt(prompt),
    metrics: { conversations: metricsConversations, sales: metricsSales },
  };
};

export const agentVersionToApi = (row: AgentVersionRow): AgentVersionApi => ({
  ...row,
  prompt: parsePrompt(row.prompt),
});

export const contactToApi = (row: ContactRow): ContactApi => ({
  ...row,
  tags: parseTags(row.tags),
});
