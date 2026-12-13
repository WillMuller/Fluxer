// Fluxer — dados de demonstração
// Gera uma operação fictícia (beleza + infoprodutos) para apresentar o CRM
// funcionando. As empresas da demonstração são marcadas com demo: true e
// exibidas como DEMONSTRAÇÃO no painel. Rode `npm run seed` para gravar a
// demonstração no banco; no painel, "Começar do zero" apaga tudo.

import type {
  AgentPrompt,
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
  Permissions,
  ProductRow,
  StageRow,
  UserRow,
} from './types';

export const MODULES = [
  'dashboard', 'funil', 'inbox', 'followups', 'agentes', 'contatos', 'produtos',
  'automacoes', 'conversao', 'empresas', 'integracoes', 'planos',
];

export function permissionsFor(role: string): Permissions {
  const all: Permissions = Object.fromEntries(MODULES.map((m) => [m, true]));
  if (role === 'dono' || role === 'gerente') return all;
  if (role === 'vendedor') {
    return { ...all, empresas: false, integracoes: false, planos: false, automacoes: false };
  }
  // atendente
  return {
    ...all, empresas: false, integracoes: false, planos: false,
    automacoes: false, agentes: false, conversao: false, produtos: false,
  };
}

interface PromptPadraoArgs {
  agente: string;
  loja: string;
  produto: string;
  preco: string;
  objetivo?: string;
}

function promptPadrao({ agente, loja, produto, preco, objetivo }: PromptPadraoArgs): AgentPrompt {
  return {
    papel: `Você é ${agente}, atendente virtual da ${loja}, especialista em ${produto}.`,
    objetivo: objetivo || 'Fechar a venda do produto na conversa, com atendimento humano e direto.',
    fatos: `Produto: ${produto}. Preço: ${preco}. Só afirme o que estiver cadastrado no produto (preço, parcelamento, cupom, frete e garantia).`,
    regras: 'Nunca invente preço, prazo ou desconto fora do cadastro. Nunca mande textão. Nunca repita a pergunta da cliente.',
    fluxo: 'Abertura → entender a necessidade → apresentar o produto → tratar objeções → fechar o pedido.',
    exemplos: 'Bom: "Oi! Que bom te ver por aqui. Me conta: o que você procura hoje?" Ruim: despejar preço e link na primeira mensagem.',
    formato: 'Uma mensagem por vez, curta, tom humano, no máximo uma pergunta por mensagem.',
    humano: 'Chame uma pessoa da equipe se a cliente estiver irritada, pedir algo fora do padrão ou fizer uma pergunta que você não sabe responder.',
  };
}

export interface DemoData {
  companies: CompanyRow[];
  users: UserRow[];
  products: ProductRow[];
  agents: AgentRow[];
  agentVersions: AgentVersionRow[];
  contacts: ContactRow[];
  conversations: ConversationRow[];
  messages: MessageRow[];
  stages: StageRow[];
  deals: DealRow[];
  automations: AutomationRow[];
  integrations: IntegrationRow[];
  dailyMetrics: DailyMetricRow[];
  followUps: FollowUpRow[];
}

export function buildDemoData() {
  const now = new Date();
  const daysAgo = (n: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - n);
    return d;
  };
  const hoursAgo = (n: number) => new Date(now.getTime() - n * 60 * 60 * 1000);

  const companies: CompanyRow[] = [
    { id: 1, name: 'Bela Essência Cosméticos', niche: 'Beleza e cosméticos', demo: true, apiKey: 'fx_demo_bela_essencia_7f3a', followUpEnabled: true, followUpHours: 4 },
    { id: 2, name: 'Impulso Digital', niche: 'Infoprodutos', demo: true, apiKey: 'fx_demo_impulso_digital_9c1b', followUpEnabled: true, followUpHours: 4 },
  ];

  const users: UserRow[] = [
    { id: 1, companyId: 1, name: 'Willian Muller', email: 'willian@belaessencia.exemplo', role: 'dono', permissions: JSON.stringify(permissionsFor('dono')) },
    { id: 2, companyId: 1, name: 'Rafael Santos', email: 'rafael@belaessencia.exemplo', role: 'vendedor', permissions: JSON.stringify(permissionsFor('vendedor')) },
    { id: 3, companyId: 1, name: 'Juliana Prado', email: 'juliana@belaessencia.exemplo', role: 'atendente', permissions: JSON.stringify(permissionsFor('atendente')) },
    { id: 4, companyId: 2, name: 'Willian Muller', email: 'willian@impulsodigital.exemplo', role: 'dono', permissions: JSON.stringify(permissionsFor('dono')) },
    { id: 5, companyId: 2, name: 'Marina Lopes', email: 'marina@impulsodigital.exemplo', role: 'gerente', permissions: JSON.stringify(permissionsFor('gerente')) },
  ];

  const products: ProductRow[] = [
    { id: 1, companyId: 1, name: 'Kit Cronograma Capilar Completo', price: 149.9, installments: 3, coupon: 'BELA10', freeShipping: true, warrantyDays: 30, description: 'Hidratação, nutrição e reconstrução em 3 máscaras de 300g.' },
    { id: 2, companyId: 1, name: 'Óleo Reparador de Pontas 60ml', price: 59.9, installments: 2, coupon: '', freeShipping: false, warrantyDays: 30, description: 'Finalizador com proteção térmica até 230°C.' },
    { id: 3, companyId: 1, name: 'Máscara de Hidratação Intensiva 500g', price: 89.9, installments: 3, coupon: 'HIDRA15', freeShipping: true, warrantyDays: 30, description: 'Hidratação profunda para cabelos ressecados e com química.' },
    { id: 4, companyId: 2, name: 'Curso Vendas no WhatsApp', price: 297, installments: 12, coupon: 'IMPULSO20', freeShipping: false, warrantyDays: 7, description: 'Formação completa de vendas pelo WhatsApp, com certificado.' },
    { id: 5, companyId: 2, name: 'E-book 5 Erros que Matam suas Vendas', price: 27, installments: 1, coupon: '', freeShipping: false, warrantyDays: 7, description: 'Guia direto ao ponto para vender mais no WhatsApp.' },
  ];

  const agents: AgentRow[] = [
    {
      id: 1, companyId: 1, productId: 1, name: 'Bia', status: 'ativo', version: 3,
      prompt: JSON.stringify(promptPadrao({ agente: 'a Bia', loja: 'Bela Essência', produto: 'Kit Cronograma Capilar Completo', preco: 'R$ 149,90' })),
      metricsConversations: 612, metricsSales: 248,
    },
    {
      id: 2, companyId: 1, productId: 3, name: 'Nina', status: 'pausado', version: 1,
      prompt: JSON.stringify(promptPadrao({ agente: 'a Nina', loja: 'Bela Essência', produto: 'Máscara de Hidratação Intensiva 500g', preco: 'R$ 89,90' })),
      metricsConversations: 388, metricsSales: 100,
    },
    {
      id: 3, companyId: 1, productId: 2, name: 'Luna', status: 'ativo', version: 2,
      prompt: JSON.stringify(promptPadrao({ agente: 'a Luna', loja: 'Bela Essência', produto: 'Óleo Reparador de Pontas 60ml', preco: 'R$ 59,90' })),
      metricsConversations: 255, metricsSales: 86,
    },
    {
      id: 4, companyId: 2, productId: 4, name: 'Rafa', status: 'ativo', version: 4,
      prompt: JSON.stringify(promptPadrao({ agente: 'o Rafa', loja: 'Impulso Digital', produto: 'Curso Vendas no WhatsApp', preco: 'R$ 297,00', objetivo: 'Matricular o aluno no curso, tirando dúvidas sobre conteúdo, certificado e garantia.' })),
      metricsConversations: 430, metricsSales: 151,
    },
  ];

  const agentVersions: AgentVersionRow[] = [
    { id: 1, agentId: 1, version: 1, note: 'Versão inicial', conversion: 28.4, createdAt: daysAgo(40), prompt: agents[0].prompt },
    { id: 2, agentId: 1, version: 2, note: 'Objeção de preço com parcelamento', conversion: 35.1, createdAt: daysAgo(21), prompt: agents[0].prompt },
    { id: 3, agentId: 1, version: 3, note: 'Abertura mais curta + uma pergunta por mensagem', conversion: 40.5, createdAt: daysAgo(9), prompt: agents[0].prompt },
    { id: 4, agentId: 4, version: 4, note: 'Garantia de 7 dias no fechamento', conversion: 35.1, createdAt: daysAgo(6), prompt: agents[3].prompt },
  ];

  const contacts: ContactRow[] = [
    { id: 1, companyId: 1, name: 'Mariana Costa', phone: '+55 48 99911-2233', channel: 'whatsapp', tags: JSON.stringify(['lead-quente']), score: 92 },
    { id: 2, companyId: 1, name: 'Camila Freitas', phone: '+55 48 98822-3344', channel: 'whatsapp', tags: JSON.stringify(['lead-quente']), score: 90 },
    { id: 3, companyId: 1, name: 'Vanessa Cardoso', phone: '+55 47 97733-4455', channel: 'instagram', tags: JSON.stringify(['retorno']), score: 64 },
    { id: 4, companyId: 1, name: 'Patrícia Almeida', phone: '+55 48 96644-5566', channel: 'whatsapp', tags: JSON.stringify(['cliente']), score: 78 },
    { id: 5, companyId: 1, name: 'Fernanda Rocha', phone: '+55 49 95555-6677', channel: 'email', tags: JSON.stringify([]), score: 41 },
    { id: 6, companyId: 2, name: 'Diego Martins', phone: '+55 48 94466-7788', channel: 'whatsapp', tags: JSON.stringify(['lead-quente']), score: 88 },
    { id: 7, companyId: 2, name: 'Aline Souza', phone: '+55 47 93377-8899', channel: 'instagram', tags: JSON.stringify([]), score: 57 },
  ];

  // Horários pensados para a fila de follow-ups já nascer com casos reais:
  // cliente esperando resposta (1 e 6), cliente que sumiu após a oferta
  // (2, 4 e 7), conversa recente fora da fila (3) e encerrada fora (5).
  const conversations: ConversationRow[] = [
    { id: 1, companyId: 1, contactId: 1, agentId: 1, channel: 'whatsapp', status: 'ia', phase: 'objecao', score: 92, unread: 1, updatedAt: hoursAgo(6), followUpSnoozedUntil: null },
    { id: 2, companyId: 1, contactId: 2, agentId: 1, channel: 'whatsapp', status: 'ia', phase: 'oferta', score: 90, unread: 0, updatedAt: hoursAgo(9), followUpSnoozedUntil: null },
    { id: 3, companyId: 1, contactId: 3, agentId: 3, channel: 'instagram', status: 'humano', phase: 'necessidade', score: 64, unread: 0, updatedAt: hoursAgo(1), followUpSnoozedUntil: null },
    { id: 4, companyId: 1, contactId: 4, agentId: 1, channel: 'whatsapp', status: 'ia', phase: 'fechamento', score: 78, unread: 0, updatedAt: hoursAgo(26), followUpSnoozedUntil: null },
    { id: 5, companyId: 1, contactId: 5, agentId: 2, channel: 'email', status: 'encerrada', phase: 'abertura', score: 41, unread: 0, updatedAt: daysAgo(2), followUpSnoozedUntil: null },
    { id: 6, companyId: 2, contactId: 6, agentId: 4, channel: 'whatsapp', status: 'ia', phase: 'objecao', score: 88, unread: 1, updatedAt: hoursAgo(5), followUpSnoozedUntil: null },
    { id: 7, companyId: 2, contactId: 7, agentId: 4, channel: 'instagram', status: 'ia', phase: 'necessidade', score: 57, unread: 0, updatedAt: hoursAgo(30), followUpSnoozedUntil: null },
  ];

  const messages: MessageRow[] = [
    { id: 1, conversationId: 1, from: 'cliente', text: 'Oi! Vi o kit cronograma no anúncio, meu cabelo tá muito ressecado depois da descoloração', at: hoursAgo(8) },
    { id: 2, conversationId: 1, from: 'ia', text: 'Oi, Mariana! Que bom te ver por aqui. Para cabelo descolorido e ressecado, o Kit Cronograma Capilar Completo é perfeito: hidratação, nutrição e reconstrução em 3 máscaras. Me conta: você usa chapinha ou secador com frequência?', at: hoursAgo(7) },
    { id: 3, conversationId: 1, from: 'cliente', text: 'Uso secador quase todo dia. E quanto custa?', at: hoursAgo(6) },
    { id: 4, conversationId: 2, from: 'cliente', text: 'O kit serve pra cabelo cacheado?', at: hoursAgo(10) },
    { id: 5, conversationId: 2, from: 'ia', text: 'Serve sim, Camila! O cronograma foi feito para todos os tipos de cabelo, inclusive cacheados. Quer que eu te mostre como montar a rotina da semana?', at: hoursAgo(9) },
    { id: 6, conversationId: 3, from: 'cliente', text: 'O óleo reparador pesa no cabelo fino?', at: hoursAgo(2) },
    { id: 7, conversationId: 3, from: 'humano', text: 'Oi, Vanessa! Sou o Rafael. Não pesa: são 2 gotinhas nas pontas e ele tem proteção térmica. Quer que eu monte um combo com a máscara?', at: hoursAgo(1) },
    { id: 8, conversationId: 4, from: 'cliente', text: 'Quero fechar o kit! Como pago?', at: hoursAgo(27) },
    { id: 9, conversationId: 4, from: 'ia', text: 'Que ótimo, Patrícia! O Kit Cronograma sai por R$ 149,90 em até 3x sem juros, com frete grátis e cupom BELA10. Me passa seu CEP que eu já gero o link de pagamento?', at: hoursAgo(26) },
    { id: 10, conversationId: 6, from: 'cliente', text: 'O curso tem certificado? Achei o preço meio alto', at: hoursAgo(5) },
    { id: 11, conversationId: 7, from: 'cliente', text: 'Quero saber mais do curso de vendas no WhatsApp', at: hoursAgo(31) },
    { id: 12, conversationId: 7, from: 'ia', text: 'Oi, Aline! O Curso Vendas no WhatsApp é uma formação completa, com certificado. Me conta: hoje você já vende pelo WhatsApp ou está começando?', at: hoursAgo(30) },
  ];

  const stages: StageRow[] = [
    { id: 1, companyId: 1, name: 'Novo lead', order: 1 },
    { id: 2, companyId: 1, name: 'Em conversa', order: 2 },
    { id: 3, companyId: 1, name: 'Oferta enviada', order: 3 },
    { id: 4, companyId: 1, name: 'Negociação', order: 4 },
    { id: 5, companyId: 1, name: 'Fechado', order: 5 },
    { id: 6, companyId: 2, name: 'Novo lead', order: 1 },
    { id: 7, companyId: 2, name: 'Em conversa', order: 2 },
    { id: 8, companyId: 2, name: 'Oferta enviada', order: 3 },
    { id: 9, companyId: 2, name: 'Negociação', order: 4 },
    { id: 10, companyId: 2, name: 'Fechado', order: 5 },
  ];

  const deals: DealRow[] = [
    { id: 1, companyId: 1, contactId: 1, productId: 1, agentId: 1, stageId: 4, title: 'Kit Cronograma — Mariana', value: 149.9, score: 92, channel: 'whatsapp', owner: 'ia', movedByAi: true, createdAt: daysAgo(0) },
    { id: 2, companyId: 1, contactId: 2, productId: 1, agentId: 1, stageId: 3, title: 'Kit Cronograma — Camila', value: 149.9, score: 90, channel: 'whatsapp', owner: 'ia', movedByAi: true, createdAt: daysAgo(0) },
    { id: 3, companyId: 1, contactId: 3, productId: 2, agentId: 3, stageId: 2, title: 'Óleo Reparador — Vanessa', value: 59.9, score: 64, channel: 'instagram', owner: 'humano', movedByAi: false, createdAt: daysAgo(1) },
    { id: 4, companyId: 1, contactId: 4, productId: 1, agentId: 1, stageId: 5, title: 'Kit Cronograma — Patrícia', value: 149.9, score: 78, channel: 'whatsapp', owner: 'ia', movedByAi: true, createdAt: daysAgo(1) },
    { id: 5, companyId: 1, contactId: 5, productId: 3, agentId: 2, stageId: 1, title: 'Máscara Hidratação — Fernanda', value: 89.9, score: 41, channel: 'email', owner: 'ia', movedByAi: false, createdAt: daysAgo(2) },
    { id: 6, companyId: 2, contactId: 6, productId: 4, agentId: 4, stageId: 4, title: 'Curso WhatsApp — Diego', value: 297, score: 88, channel: 'whatsapp', owner: 'ia', movedByAi: true, createdAt: daysAgo(0) },
    { id: 7, companyId: 2, contactId: 7, productId: 4, agentId: 4, stageId: 2, title: 'Curso WhatsApp — Aline', value: 297, score: 57, channel: 'instagram', owner: 'ia', movedByAi: true, createdAt: daysAgo(1) },
  ];

  const automations: AutomationRow[] = [
    { id: 1, companyId: 1, name: 'Lead quente sem resposta', trigger: 'Conversa sem resposta há 2 horas', action: 'Avisar humano e marcar lead quente', active: true },
    { id: 2, companyId: 1, name: 'Boas-vindas automática', trigger: 'Novo lead no WhatsApp', action: 'IA do produto inicia a conversa', active: true },
    { id: 3, companyId: 1, name: 'Pagamento aprovado', trigger: 'Pix ou cartão aprovado', action: 'Mover negócio para Fechado e enviar confirmação', active: true },
    { id: 4, companyId: 1, name: 'Recuperar carrinho', trigger: 'Oferta enviada sem resposta há 24 horas', action: 'Enviar mensagem de retorno com cupom', active: false },
    { id: 5, companyId: 2, name: 'Matrícula confirmada', trigger: 'Pagamento aprovado', action: 'Enviar acesso do curso e mover para Fechado', active: true },
    { id: 6, companyId: 1, name: 'Follow-up automático', trigger: 'Conversa parada há 4 horas', action: 'Entrar na fila de follow-ups com mensagem sugerida', active: true },
  ];

  const integrationTypes = [
    ['whatsapp', 'WhatsApp API oficial', 'conectado'],
    ['instagram', 'Instagram Direct', 'conectado'],
    ['email', 'E-mail', 'desconectado'],
    ['pix', 'Pix e pagamentos', 'conectado'],
    ['webhooks', 'Webhooks', 'desconectado'],
    ['zapier', 'Zapier / Make', 'desconectado'],
    ['checkout', 'Checkout externo', 'desconectado'],
  ];
  const integrations: IntegrationRow[] = [];
  let integrationId = 1;
  for (const company of companies) {
    for (const [type, name, status] of integrationTypes as [string, string, string][]) {
      integrations.push({
        id: integrationId++, companyId: company.id, type, name,
        status: company.id === 1 ? status : 'desconectado',
        config: '',
      });
    }
  }

  const dailyMetrics: DailyMetricRow[] = [];
  let dailyMetricId = 1;
  const base1 = [62, 58, 71, 66, 80, 74, 69, 83, 78, 88, 84, 92, 89, 94];
  const sales1 = [19, 17, 23, 21, 27, 24, 22, 29, 26, 31, 29, 34, 32, 33];
  const base2 = [30, 34, 28, 39, 42, 38, 45, 41, 47, 44, 50, 48, 52, 55];
  const sales2 = [9, 11, 8, 13, 15, 12, 16, 14, 17, 15, 18, 17, 19, 20];
  for (let i = 0; i < 14; i++) {
    const date = daysAgo(13 - i).toISOString().slice(0, 10);
    dailyMetrics.push({ id: dailyMetricId++, companyId: 1, date, conversations: base1[i], sales: sales1[i], revenue: +(sales1[i] * 104.9).toFixed(2) });
    dailyMetrics.push({ id: dailyMetricId++, companyId: 2, date, conversations: base2[i], sales: sales2[i], revenue: +(sales2[i] * 297).toFixed(2) });
  }

  return {
    companies, users, products, agents, agentVersions, contacts, conversations,
    messages, stages, deals, automations, integrations, dailyMetrics,
    followUps: [] as FollowUpRow[],
  };
}

