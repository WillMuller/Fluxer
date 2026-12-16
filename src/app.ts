// Fluxer — CRM de vendas com IA
// API REST em TypeScript + Express com painel web.
// Funil visual, caixa de entrada unificada, fila de follow-ups automáticos,
// agentes de IA treináveis por produto, automações, conversão da IA,
// multi-empresa com permissões, integrações e planos. Os dados ficam no
// PostgreSQL via Prisma (nos testes, SQLite).

import crypto from 'node:crypto';
import path from 'node:path';
import express, {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { aiReply, money, suggestedFollowUp } from './ai';
import type { Db } from './db';
import { permissionsFor } from './seed-data';
import { resetData } from './seed-demo';
import {
  agentToApi,
  agentVersionToApi,
  contactToApi,
  emptyPrompt,
  parsePermissions,
  parsePrompt,
  userToApi,
  type AgentPrompt,
  type CompanyRow,
  type MessageRow,
  type UserRow,
} from './types';

type Handler = (req: Request, res: Response) => Promise<unknown>;

// Express 4 não captura erro de handler async; este invólucro manda
// qualquer falha para o middleware de erro no fim do arquivo.
const h = (fn: Handler): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

const byId = <T extends { id: number }>(list: T[], id: number): T | null =>
  list.find((item) => item.id === Number(id)) || null;

export function createApp(db: Db): express.Express {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // ---------- Ajudantes ----------

  async function companyOf(req: Request): Promise<CompanyRow | null> {
    const body = (req.body || {}) as { companyId?: unknown };
    const id = Number(req.query.companyId || body.companyId || 1);
    const found = await db.company.findUnique({ where: { id } });
    if (found) return found;
    const all = await db.company.findMany({ orderBy: { id: 'asc' } });
    return all[0] || null;
  }

  // Isolamento multi-empresa: recurso de outra empresa "não existe" aqui.
  async function scoped<T extends { id: number; companyId: number }>(
    req: Request,
    delegate: {
      findUnique: (args: { where: { id: number } }) => Promise<T | null>;
    },
    id: string,
  ): Promise<T | null> {
    const company = await companyOf(req);
    const item = await delegate.findUnique({ where: { id: Number(id) } });
    if (!item || (company && item.companyId !== company.id)) return null;
    return item;
  }

  // Permissão por módulo: se o cliente manda x-user-id, o papel manda.
  // (Autenticação de verdade entra na próxima fase; aqui o comportamento
  // é o mesmo da versão anterior.)
  function requireModule(module: string): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
      const userId = req.headers['x-user-id'];
      if (!userId) return next();
      db.user
        .findUnique({ where: { id: Number(userId) } })
        .then((user: UserRow | null) => {
          if (!user) {
            return res.status(401).json({ error: 'Usuário não encontrado.' });
          }
          const permissions = parsePermissions(user.permissions);
          if (permissions[module] === false) {
            return res
              .status(403)
              .json({ error: `Sem permissão para o módulo ${module}.` });
          }
          return next();
        })
        .catch(next);
    };
  }

  // ---------- Follow-up automático ----------
  // Conversa parada há X horas entra na fila, em dois casos:
  // - "aguardando-resposta": a última mensagem é do cliente (devemos resposta);
  // - "cliente-sumiu": a última é nossa e o cliente não respondeu à oferta.

  function followUpSettings(company: CompanyRow | null) {
    return {
      enabled: !company || company.followUpEnabled !== false,
      hours: Number((company && company.followUpHours) || 4),
    };
  }

  interface FollowUpQueueItem {
    conversationId: number;
    contact: string;
    phone: string;
    channel: string;
    status: string;
    phase: string;
    score: number;
    agent: string;
    agentStatus: string;
    product: string;
    type: string;
    waitingHours: number;
    lastMessage: string;
    lastFrom: string;
    lastAt: Date;
    valueAtRisk: number;
    suggestedMessage: string;
  }

  async function followUpQueue(
    company: CompanyRow | null,
    hoursOverride?: unknown,
  ) {
    const settings = followUpSettings(company);
    const hours =
      Number(hoursOverride) > 0 ? Number(hoursOverride) : settings.hours;
    const empty = {
      settings: { ...settings, hours },
      summary: { pending: 0, waitingReply: 0, goneQuiet: 0, valueAtRisk: 0 },
      queue: [] as FollowUpQueueItem[],
    };
    if (!company || (!settings.enabled && !(Number(hoursOverride) > 0))) {
      return empty;
    }

    const [conversations, messages, contacts, agents, products, deals, stages] =
      await Promise.all([
        db.conversation.findMany({ where: { companyId: company.id } }),
        db.message.findMany({ orderBy: { id: 'asc' } }),
        db.contact.findMany({ where: { companyId: company.id } }),
        db.agent.findMany({ where: { companyId: company.id } }),
        db.product.findMany({ where: { companyId: company.id } }),
        db.deal.findMany({ where: { companyId: company.id } }),
        db.stage.findMany(),
      ]);

    const lastRealMessage = (conversationId: number): MessageRow | null =>
      messages
        .filter((m) => m.conversationId === conversationId && m.from !== 'sistema')
        .slice(-1)[0] || null;

    const now = Date.now();
    const queue: FollowUpQueueItem[] = [];
    for (const conversation of conversations) {
      if (conversation.status === 'encerrada') continue;
      if (
        conversation.followUpSnoozedUntil &&
        new Date(conversation.followUpSnoozedUntil).getTime() > now
      ) {
        continue;
      }
      const last = lastRealMessage(conversation.id);
      if (!last) continue;
      const waitingHours =
        (now - new Date(last.at).getTime()) / (60 * 60 * 1000);
      if (waitingHours < hours) continue;

      const contact = byId(contacts, conversation.contactId);
      const agent = byId(agents, conversation.agentId);
      const product = agent ? byId(products, agent.productId) : null;
      const type =
        last.from === 'cliente' ? 'aguardando-resposta' : 'cliente-sumiu';
      const openDeals = deals.filter((d) => {
        const stage = byId(stages, d.stageId);
        return (
          d.contactId === conversation.contactId &&
          stage &&
          stage.name !== 'Fechado'
        );
      });
      queue.push({
        conversationId: conversation.id,
        contact: (contact && contact.name) || 'Contato',
        phone: (contact && contact.phone) || '',
        channel: conversation.channel,
        status: conversation.status,
        phase: conversation.phase,
        score: conversation.score,
        agent: (agent && agent.name) || '',
        agentStatus: (agent && agent.status) || '',
        product: (product && product.name) || '',
        type,
        waitingHours: +waitingHours.toFixed(1),
        lastMessage: last.text,
        lastFrom: last.from,
        lastAt: last.at,
        valueAtRisk: +openDeals.reduce((s, d) => s + d.value, 0).toFixed(2),
        suggestedMessage: suggestedFollowUp(conversation, contact, product, type),
      });
    }
    // Prioridade: quem espera resposta primeiro, depois maior score e espera.
    queue.sort(
      (a, b) =>
        (a.type === b.type ? 0 : a.type === 'aguardando-resposta' ? -1 : 1) ||
        b.score - a.score ||
        b.waitingHours - a.waitingHours,
    );
    return {
      settings: { ...settings, hours },
      summary: {
        pending: queue.length,
        waitingReply: queue.filter((q) => q.type === 'aguardando-resposta')
          .length,
        goneQuiet: queue.filter((q) => q.type === 'cliente-sumiu').length,
        valueAtRisk: +queue.reduce((s, q) => s + q.valueAtRisk, 0).toFixed(2),
      },
      queue,
    };
  }

  // ---------- Empresas ----------

  app.get(
    '/api/companies',
    h(async (_req, res) => {
      res.json(await db.company.findMany({ orderBy: { id: 'asc' } }));
    }),
  );

  app.post(
    '/api/companies',
    h(async (req, res) => {
      const { name, niche } = (req.body || {}) as {
        name?: unknown;
        niche?: unknown;
      };
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Informe o nome da empresa.' });
      }
      if (niche !== undefined && typeof niche !== 'string') {
        return res.status(400).json({ error: 'O nicho precisa ser um texto.' });
      }
      const company = await db.company.create({
        data: {
          name: name.trim(),
          niche: (niche || '').trim(),
          demo: false,
          apiKey: 'fx_' + crypto.randomBytes(8).toString('hex'),
          followUpEnabled: true,
          followUpHours: 4,
        },
      });
      const stageNames = [
        'Novo lead', 'Em conversa', 'Oferta enviada', 'Negociação', 'Fechado',
      ];
      await db.stage.createMany({
        data: stageNames.map((stageName, i) => ({
          companyId: company.id,
          name: stageName,
          order: i + 1,
        })),
      });
      return res.status(201).json(company);
    }),
  );

  app.post(
    '/api/reset',
    h(async (req, res) => {
      const demo = Boolean((req.body as { demo?: unknown } | undefined)?.demo);
      await resetData(db, demo);
      res.json({ ok: true, demo });
    }),
  );

  // ---------- Dashboard ----------

  app.get(
    '/api/dashboard',
    requireModule('dashboard'),
    h(async (req, res) => {
      const company = await companyOf(req);
      if (!company) return res.json({ empty: true });
      const [metrics, agents, conversations, contacts, deals, stages, products] =
        await Promise.all([
          db.dailyMetric.findMany({
            where: { companyId: company.id },
            orderBy: { id: 'asc' },
          }),
          db.agent.findMany({ where: { companyId: company.id } }),
          db.conversation.findMany({ where: { companyId: company.id } }),
          db.contact.findMany({ where: { companyId: company.id } }),
          db.deal.findMany({ where: { companyId: company.id } }),
          db.stage.findMany(),
          db.product.findMany({ where: { companyId: company.id } }),
        ]);
      const revenue = metrics.reduce((s, m) => s + m.revenue, 0);
      const sales = metrics.reduce((s, m) => s + m.sales, 0);
      const conversationsTotal = metrics.reduce(
        (s, m) => s + m.conversations,
        0,
      );
      const today = metrics[metrics.length - 1] || { conversations: 0, sales: 0 };
      const agentConv = agents.reduce((s, a) => s + a.metricsConversations, 0);
      const agentSales = agents.reduce((s, a) => s + a.metricsSales, 0);
      const hot = conversations.filter(
        (c) => c.score >= 85 && c.status !== 'encerrada',
      );
      const alerts: {
        type: string;
        text: string;
        conversationId?: number;
        agentId?: number;
      }[] = hot
        .filter((c) => c.unread > 0)
        .map((c) => ({
          type: 'lead-quente',
          text: `Lead quente esperando: ${(byId(contacts, c.contactId) || { name: 'contato' }).name} (score ${c.score}) no ${c.channel}.`,
          conversationId: c.id,
        }));
      const followUps = await followUpQueue(company);
      if (followUps.summary.pending > 0) {
        alerts.unshift({
          type: 'follow-up',
          text: `${followUps.summary.pending} follow-up(s) pendente(s): ${followUps.summary.waitingReply} cliente(s) esperando resposta e ${followUps.summary.goneQuiet} que sumiram após a oferta (R$ ${money(followUps.summary.valueAtRisk)} em risco no funil).`,
        });
      }
      for (const agent of agents.filter((a) => a.status === 'pausado')) {
        const conv = agent.metricsConversations
          ? ((agent.metricsSales / agent.metricsConversations) * 100)
              .toFixed(1)
              .replace('.', ',')
          : '0,0';
        alerts.push({
          type: 'agente-pausado',
          text: `Agente ${agent.name} está pausado (conversão ${conv}%). Revise o prompt e reative.`,
          agentId: agent.id,
        });
      }
      const openDeals = deals.filter((d) => {
        const stage = byId(stages, d.stageId);
        return stage && stage.name !== 'Fechado';
      });
      return res.json({
        company,
        kpis: {
          revenue: +revenue.toFixed(2),
          sales,
          conversationsToday: today.conversations,
          conversationsTotal,
          aiConversion: agentConv
            ? +((agentSales / agentConv) * 100).toFixed(1)
            : 0,
          aiSales: agentSales,
          aiConversations: agentConv,
          hotLeads: hot.length,
          hotWaiting: hot.filter((c) => c.unread > 0).length,
          openPipeline: +openDeals.reduce((s, d) => s + d.value, 0).toFixed(2),
          openDeals: openDeals.length,
          avgTicket: sales ? +(revenue / sales).toFixed(2) : 0,
          followUpsPending: followUps.summary.pending,
          followUpsWaitingReply: followUps.summary.waitingReply,
          followUpValueAtRisk: followUps.summary.valueAtRisk,
        },
        followUps: followUps.summary,
        series: metrics.map((m) => ({
          date: m.date,
          conversations: m.conversations,
          sales: m.sales,
        })),
        alerts,
        ranking: agents
          .map((a) => ({
            agentId: a.id,
            name: a.name,
            status: a.status,
            product: (byId(products, a.productId) || { name: '' }).name,
            conversations: a.metricsConversations,
            sales: a.metricsSales,
            conversion: a.metricsConversations
              ? +((a.metricsSales / a.metricsConversations) * 100).toFixed(1)
              : 0,
          }))
          .sort((a, b) => b.conversion - a.conversion),
      });
    }),
  );

  // ---------- Produtos ----------

  app.get(
    '/api/products',
    requireModule('produtos'),
    h(async (req, res) => {
      const company = await companyOf(req);
      res.json(
        await db.product.findMany({
          where: company ? { companyId: company.id } : undefined,
          orderBy: { id: 'asc' },
        }),
      );
    }),
  );

  app.post(
    '/api/products',
    requireModule('produtos'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const { name, price } = body;
      if (!company || !name || price === undefined) {
        return res
          .status(400)
          .json({ error: 'Informe empresa, nome e preço.' });
      }
      const product = await db.product.create({
        data: {
          companyId: company.id,
          name: String(name),
          price: Number(price),
          installments: Number(body.installments || 1),
          coupon: String(body.coupon || ''),
          freeShipping: Boolean(body.freeShipping),
          warrantyDays: Number(body.warrantyDays || 7),
          description: String(body.description || ''),
        },
      });
      return res.status(201).json(product);
    }),
  );

  app.put(
    '/api/products/:id',
    requireModule('produtos'),
    h(async (req, res) => {
      const product = await scoped(req, db.product, req.params.id);
      if (!product) {
        return res.status(404).json({ error: 'Produto não encontrado.' });
      }
      const body = { ...((req.body || {}) as Record<string, unknown>) };
      delete body.id;
      delete body.companyId;
      const updated = await db.product.update({
        where: { id: product.id },
        data: body,
      });
      return res.json(updated);
    }),
  );

  app.delete(
    '/api/products/:id',
    requireModule('produtos'),
    h(async (req, res) => {
      const product = await scoped(req, db.product, req.params.id);
      if (!product) {
        return res.status(404).json({ error: 'Produto não encontrado.' });
      }
      await db.product.delete({ where: { id: product.id } });
      return res.json({ ok: true });
    }),
  );

  // ---------- Agentes de IA (Estúdio) ----------

  app.get(
    '/api/agents',
    requireModule('agentes'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const [agents, products] = await Promise.all([
        db.agent.findMany({
          where: company ? { companyId: company.id } : undefined,
          orderBy: { id: 'asc' },
        }),
        db.product.findMany(),
      ]);
      res.json(
        agents.map((a) => ({
          ...agentToApi(a),
          product: (byId(products, a.productId) || { name: '' }).name,
          conversion: a.metricsConversations
            ? +((a.metricsSales / a.metricsConversations) * 100).toFixed(1)
            : 0,
        })),
      );
    }),
  );

  app.post(
    '/api/agents',
    requireModule('agentes'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const { name, productId, prompt } = (req.body || {}) as {
        name?: string;
        productId?: number;
        prompt?: Partial<AgentPrompt>;
      };
      if (!company || !name || !productId) {
        return res.status(400).json({
          error: 'Informe empresa, nome do agente e produto.',
        });
      }
      const fullPrompt: AgentPrompt = { ...emptyPrompt(), ...(prompt || {}) };
      const agent = await db.agent.create({
        data: {
          companyId: company.id,
          productId: Number(productId),
          name,
          status: 'ativo',
          version: 1,
          prompt: JSON.stringify(fullPrompt),
          metricsConversations: 0,
          metricsSales: 0,
        },
      });
      await db.agentVersion.create({
        data: {
          agentId: agent.id,
          version: 1,
          note: 'Versão inicial',
          conversion: 0,
          createdAt: new Date(),
          prompt: agent.prompt,
        },
      });
      return res.status(201).json(agentToApi(agent));
    }),
  );

  // Editar o prompt cria uma nova versão (histórico + teste A/B).
  app.put(
    '/api/agents/:id',
    requireModule('agentes'),
    h(async (req, res) => {
      const agent = await scoped(req, db.agent, req.params.id);
      if (!agent) {
        return res.status(404).json({ error: 'Agente não encontrado.' });
      }
      const { prompt, status, name, note } = (req.body || {}) as {
        prompt?: Partial<AgentPrompt>;
        status?: string;
        name?: string;
        note?: string;
      };
      const data: Record<string, unknown> = {};
      if (status) data.status = status;
      if (name) data.name = name;
      if (prompt) {
        const merged: AgentPrompt = { ...parsePrompt(agent.prompt), ...prompt };
        data.prompt = JSON.stringify(merged);
        data.version = agent.version + 1;
      }
      const updated = Object.keys(data).length
        ? await db.agent.update({ where: { id: agent.id }, data })
        : agent;
      if (prompt) {
        await db.agentVersion.create({
          data: {
            agentId: agent.id,
            version: updated.version,
            note: note || `Versão ${updated.version}`,
            conversion: agent.metricsConversations
              ? +(
                  (agent.metricsSales / agent.metricsConversations) *
                  100
                ).toFixed(1)
              : 0,
            createdAt: new Date(),
            prompt: updated.prompt,
          },
        });
      }
      return res.json(agentToApi(updated));
    }),
  );

  app.get(
    '/api/agents/:id/versions',
    requireModule('agentes'),
    h(async (req, res) => {
      const agent = await scoped(req, db.agent, req.params.id);
      if (!agent) {
        return res.status(404).json({ error: 'Agente não encontrado.' });
      }
      const versions = await db.agentVersion.findMany({
        where: { agentId: agent.id },
        orderBy: { version: 'desc' },
      });
      return res.json(versions.map(agentVersionToApi));
    }),
  );

  // Simulador do Estúdio: testa o agente sem afetar conversas reais.
  app.post(
    '/api/agents/:id/simulate',
    requireModule('agentes'),
    h(async (req, res) => {
      const agent = await scoped(req, db.agent, req.params.id);
      if (!agent) {
        return res.status(404).json({ error: 'Agente não encontrado.' });
      }
      const product = await db.product.findUnique({
        where: { id: agent.productId },
      });
      const reply = aiReply(
        agent,
        product,
        (req.body as { message?: unknown } | undefined)?.message,
      );
      return res.json({
        reply: reply.text,
        phase: reply.phase,
        score: Math.min(100, 45 + reply.scoreDelta),
      });
    }),
  );

  // ---------- Contatos ----------

  app.get(
    '/api/contacts',
    requireModule('contatos'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const q = String(req.query.q || '').toLowerCase();
      const contacts = await db.contact.findMany({
        where: company ? { companyId: company.id } : undefined,
        orderBy: { id: 'desc' },
      });
      res.json(
        contacts
          .filter(
            (c) =>
              !q ||
              c.name.toLowerCase().includes(q) ||
              c.phone.includes(q),
          )
          .map(contactToApi),
      );
    }),
  );

  app.post(
    '/api/contacts',
    requireModule('contatos'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const { name, phone } = body;
      if (!company || !name) {
        return res.status(400).json({ error: 'Informe empresa e nome.' });
      }
      const contact = await db.contact.create({
        data: {
          companyId: company.id,
          name: String(name),
          phone: String(phone || ''),
          channel: String(body.channel || 'whatsapp'),
          tags: JSON.stringify(body.tags || []),
          score: Number(body.score || 50),
        },
      });
      return res.status(201).json(contactToApi(contact));
    }),
  );

  // ---------- Caixa de entrada ----------

  app.get(
    '/api/conversations',
    requireModule('inbox'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const [conversations, contacts, agents, messages] = await Promise.all([
        db.conversation.findMany({
          where: company ? { companyId: company.id } : undefined,
        }),
        db.contact.findMany(),
        db.agent.findMany(),
        db.message.findMany({ orderBy: { id: 'asc' } }),
      ]);
      res.json(
        conversations
          .map((c) => ({
            ...c,
            contact: (byId(contacts, c.contactId) || { name: 'Contato' }).name,
            agent: (byId(agents, c.agentId) || { name: '' }).name,
            lastMessage:
              messages.filter((m) => m.conversationId === c.id).slice(-1)[0] ||
              null,
          }))
          .sort((a, b) => b.score - a.score),
      );
    }),
  );

  app.get(
    '/api/conversations/:id',
    requireModule('inbox'),
    h(async (req, res) => {
      const conversation = await scoped(req, db.conversation, req.params.id);
      if (!conversation) {
        return res.status(404).json({ error: 'Conversa não encontrada.' });
      }
      const updated =
        conversation.unread === 0
          ? conversation
          : await db.conversation.update({
              where: { id: conversation.id },
              data: { unread: 0 },
            });
      const [contact, agent, messages] = await Promise.all([
        db.contact.findUnique({ where: { id: conversation.contactId } }),
        db.agent.findUnique({ where: { id: conversation.agentId } }),
        db.message.findMany({
          where: { conversationId: conversation.id },
          orderBy: { id: 'asc' },
        }),
      ]);
      return res.json({
        ...updated,
        contact: (contact || { name: 'Contato' }).name,
        agent: (agent || { name: '' }).name,
        messages,
      });
    }),
  );

  app.post(
    '/api/conversations/:id/messages',
    requireModule('inbox'),
    h(async (req, res) => {
      const conversation = await scoped(req, db.conversation, req.params.id);
      if (!conversation) {
        return res.status(404).json({ error: 'Conversa não encontrada.' });
      }
      const { text, from } = (req.body || {}) as {
        text?: string;
        from?: string;
      };
      if (!text) {
        return res
          .status(400)
          .json({ error: 'Informe o texto da mensagem.' });
      }
      const message = await db.message.create({
        data: {
          conversationId: conversation.id,
          from: from || 'humano',
          text,
          at: new Date(),
        },
      });
      await db.conversation.update({
        where: { id: conversation.id },
        data: { updatedAt: message.at },
      });
      return res.status(201).json(message);
    }),
  );

  // IA responde na conversa usando o agente treinado do produto.
  app.post(
    '/api/conversations/:id/ai-reply',
    requireModule('inbox'),
    h(async (req, res) => {
      const conversation = await scoped(req, db.conversation, req.params.id);
      if (!conversation) {
        return res.status(404).json({ error: 'Conversa não encontrada.' });
      }
      const agent = await db.agent.findUnique({
        where: { id: conversation.agentId },
      });
      if (agent && agent.status === 'pausado') {
        return res.status(409).json({
          error: `Agente ${agent.name} está pausado. Reative no Estúdio de Agentes.`,
        });
      }
      const product = agent
        ? await db.product.findUnique({ where: { id: agent.productId } })
        : null;
      const messages = await db.message.findMany({
        where: { conversationId: conversation.id },
        orderBy: { id: 'asc' },
      });
      const lastClient = messages
        .filter((m) => m.from === 'cliente')
        .slice(-1)[0];
      const reply = aiReply(
        agent,
        product,
        (req.body as { message?: unknown } | undefined)?.message ||
          lastClient?.text ||
          '',
      );
      const message = await db.message.create({
        data: {
          conversationId: conversation.id,
          from: 'ia',
          text: reply.text,
          at: new Date(),
        },
      });
      const updated = await db.conversation.update({
        where: { id: conversation.id },
        data: {
          phase: reply.phase,
          score: Math.min(100, conversation.score + reply.scoreDelta),
          status: 'ia',
          updatedAt: message.at,
        },
      });
      return res.status(201).json({
        message,
        phase: updated.phase,
        score: updated.score,
      });
    }),
  );

  // Transferência IA ↔ humano sem perder o histórico.
  app.post(
    '/api/conversations/:id/takeover',
    requireModule('inbox'),
    h(async (req, res) => {
      const conversation = await scoped(req, db.conversation, req.params.id);
      if (!conversation) {
        return res.status(404).json({ error: 'Conversa não encontrada.' });
      }
      const owner =
        (req.body as { owner?: string } | undefined)?.owner === 'ia'
          ? 'ia'
          : 'humano';
      const updated = await db.conversation.update({
        where: { id: conversation.id },
        data: { status: owner },
      });
      await db.message.create({
        data: {
          conversationId: conversation.id,
          from: 'sistema',
          text:
            owner === 'humano'
              ? 'Atendimento assumido por uma pessoa da equipe.'
              : 'Atendimento devolvido para a IA.',
          at: new Date(),
        },
      });
      return res.json(updated);
    }),
  );

  // ---------- Fila de follow-ups ----------

  app.get(
    '/api/followups',
    requireModule('followups'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const result = await followUpQueue(company, req.query.hours);
      const history = await db.followUp.findMany({
        where: company ? { companyId: company.id } : undefined,
        orderBy: { id: 'desc' },
      });
      res.json({ ...result, history: history.slice(0, 10) });
    }),
  );

  app.put(
    '/api/followups/settings',
    requireModule('followups'),
    h(async (req, res) => {
      const company = await companyOf(req);
      if (!company) {
        return res.status(404).json({ error: 'Empresa não encontrada.' });
      }
      const { enabled, hours } = (req.body || {}) as {
        enabled?: boolean;
        hours?: number;
      };
      if (hours !== undefined && (Number(hours) < 1 || Number(hours) > 168)) {
        return res.status(400).json({
          error: 'O prazo do follow-up deve ser entre 1 e 168 horas.',
        });
      }
      const data: Record<string, unknown> = {};
      if (enabled !== undefined) data.followUpEnabled = Boolean(enabled);
      if (hours !== undefined) data.followUpHours = Number(hours);
      const updated = Object.keys(data).length
        ? await db.company.update({ where: { id: company.id }, data })
        : company;
      return res.json(followUpSettings(updated));
    }),
  );

  // Envia o follow-up (mensagem sugerida ou texto editado) e tira da fila.
  app.post(
    '/api/followups/:id/send',
    requireModule('followups'),
    h(async (req, res) => {
      const conversation = await scoped(req, db.conversation, req.params.id);
      if (!conversation) {
        return res.status(404).json({ error: 'Conversa não encontrada.' });
      }
      if (conversation.status === 'encerrada') {
        return res.status(409).json({
          error: 'Conversa encerrada não entra na fila de follow-ups.',
        });
      }
      const body = (req.body || {}) as { from?: string; text?: string };
      const agent = await db.agent.findUnique({
        where: { id: conversation.agentId },
      });
      const sender = body.from === 'humano' ? 'humano' : 'ia';
      if (sender === 'ia' && agent && agent.status === 'pausado') {
        return res.status(409).json({
          error: `Agente ${agent.name} está pausado. Envie como humano ou reative no Estúdio de Agentes.`,
        });
      }
      const [contact, messages] = await Promise.all([
        db.contact.findUnique({ where: { id: conversation.contactId } }),
        db.message.findMany({
          where: { conversationId: conversation.id },
          orderBy: { id: 'asc' },
        }),
      ]);
      const product = agent
        ? await db.product.findUnique({ where: { id: agent.productId } })
        : null;
      const last =
        messages.filter((m) => m.from !== 'sistema').slice(-1)[0] || null;
      const type =
        last && last.from === 'cliente'
          ? 'aguardando-resposta'
          : 'cliente-sumiu';
      const text =
        String(body.text || '').trim() ||
        suggestedFollowUp(conversation, contact, product, type);
      const message = await db.message.create({
        data: {
          conversationId: conversation.id,
          from: sender,
          text,
          at: new Date(),
        },
      });
      await db.conversation.update({
        where: { id: conversation.id },
        data: {
          status: sender,
          unread: 0,
          updatedAt: message.at,
          followUpSnoozedUntil: null,
        },
      });
      const log = await db.followUp.create({
        data: {
          companyId: conversation.companyId,
          conversationId: conversation.id,
          contact: (contact && contact.name) || 'Contato',
          type,
          from: sender,
          text,
          sentAt: message.at,
        },
      });
      return res.status(201).json({ message, followUp: log });
    }),
  );

  // Adia o follow-up: a conversa sai da fila até o prazo escolhido.
  app.post(
    '/api/followups/:id/snooze',
    requireModule('followups'),
    h(async (req, res) => {
      const conversation = await scoped(req, db.conversation, req.params.id);
      if (!conversation) {
        return res.status(404).json({ error: 'Conversa não encontrada.' });
      }
      const rawHours = (req.body as { hours?: unknown } | undefined)?.hours;
      const hours = rawHours === undefined ? 24 : Number(rawHours);
      if (hours < 1 || hours > 720) {
        return res.status(400).json({
          error: 'O adiamento deve ser entre 1 e 720 horas.',
        });
      }
      const snoozedUntil = new Date(Date.now() + hours * 60 * 60 * 1000);
      await db.conversation.update({
        where: { id: conversation.id },
        data: { followUpSnoozedUntil: snoozedUntil },
      });
      return res.json({
        ok: true,
        conversationId: conversation.id,
        snoozedUntil: snoozedUntil.toISOString(),
      });
    }),
  );

  // ---------- Funil de vendas ----------

  app.get(
    '/api/stages',
    requireModule('funil'),
    h(async (req, res) => {
      const company = await companyOf(req);
      res.json(
        await db.stage.findMany({
          where: company ? { companyId: company.id } : undefined,
          orderBy: { order: 'asc' },
        }),
      );
    }),
  );

  app.get(
    '/api/deals',
    requireModule('funil'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const [deals, contacts, products, agents] = await Promise.all([
        db.deal.findMany({
          where: company ? { companyId: company.id } : undefined,
          orderBy: { id: 'asc' },
        }),
        db.contact.findMany(),
        db.product.findMany(),
        db.agent.findMany(),
      ]);
      res.json(
        deals.map((d) => ({
          ...d,
          contact: (byId(contacts, d.contactId) || { name: '' }).name,
          product: (byId(products, d.productId) || { name: '' }).name,
          agent: (byId(agents, d.agentId) || { name: '' }).name,
        })),
      );
    }),
  );

  app.post(
    '/api/deals',
    requireModule('funil'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const { title, value, contactId, productId } = body;
      if (!company || !title) {
        return res
          .status(400)
          .json({ error: 'Informe empresa e título.' });
      }
      const stages = await db.stage.findMany({
        where: { companyId: company.id },
        orderBy: { order: 'asc' },
      });
      const firstStage = stages[0];
      const deal = await db.deal.create({
        data: {
          companyId: company.id,
          title: String(title),
          value: Number(value || 0),
          contactId: Number(contactId || 0),
          productId: Number(productId || 0),
          agentId: Number(body.agentId || 0),
          stageId: Number(body.stageId || (firstStage && firstStage.id) || 0),
          score: Number(body.score || 50),
          channel: String(body.channel || 'whatsapp'),
          owner: String(body.owner || 'ia'),
          movedByAi: false,
          createdAt: new Date(),
        },
      });
      return res.status(201).json(deal);
    }),
  );

  app.post(
    '/api/deals/:id/move',
    requireModule('funil'),
    h(async (req, res) => {
      const deal = await scoped(req, db.deal, req.params.id);
      if (!deal) {
        return res.status(404).json({ error: 'Negócio não encontrado.' });
      }
      const body = (req.body || {}) as { stageId?: unknown; byAi?: unknown };
      const stage = await scoped(req, db.stage, String(body.stageId));
      if (!stage) {
        return res
          .status(400)
          .json({ error: 'Etapa inválida para esta empresa.' });
      }
      const updated = await db.deal.update({
        where: { id: deal.id },
        data: { stageId: stage.id, movedByAi: Boolean(body.byAi) },
      });
      return res.json(updated);
    }),
  );

  // ---------- Automações ----------

  app.get(
    '/api/automations',
    requireModule('automacoes'),
    h(async (req, res) => {
      const company = await companyOf(req);
      res.json(
        await db.automation.findMany({
          where: company ? { companyId: company.id } : undefined,
          orderBy: { id: 'asc' },
        }),
      );
    }),
  );

  app.post(
    '/api/automations',
    requireModule('automacoes'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const { name, trigger, action } = (req.body || {}) as {
        name?: string;
        trigger?: string;
        action?: string;
      };
      if (!company || !name || !trigger || !action) {
        return res
          .status(400)
          .json({ error: 'Informe nome, gatilho e ação.' });
      }
      const automation = await db.automation.create({
        data: { companyId: company.id, name, trigger, action, active: true },
      });
      return res.status(201).json(automation);
    }),
  );

  app.post(
    '/api/automations/:id/toggle',
    requireModule('automacoes'),
    h(async (req, res) => {
      const automation = await scoped(req, db.automation, req.params.id);
      if (!automation) {
        return res.status(404).json({ error: 'Automação não encontrada.' });
      }
      const updated = await db.automation.update({
        where: { id: automation.id },
        data: { active: !automation.active },
      });
      return res.json(updated);
    }),
  );

  // ---------- Conversão da IA ----------

  app.get(
    '/api/conversion',
    requireModule('conversao'),
    h(async (req, res) => {
      const company = await companyOf(req);
      if (!company) return res.json({ empty: true });
      const [agents, products] = await Promise.all([
        db.agent.findMany({ where: { companyId: company.id } }),
        db.product.findMany({ where: { companyId: company.id } }),
      ]);
      const conversations = agents.reduce(
        (s, a) => s + a.metricsConversations,
        0,
      );
      const sales = agents.reduce((s, a) => s + a.metricsSales, 0);
      // Funil da conversa: onde as conversas morrem (estimativa sobre o histórico).
      const phases = (
        [
          ['abertura', 'Abertura', 1],
          ['necessidade', 'Necessidade', 0.82],
          ['oferta', 'Oferta', 0.64],
          ['objecao', 'Objeção', 0.47],
          ['fechamento', 'Fechamento', sales / Math.max(1, conversations)],
        ] as [string, string, number][]
      ).map(([key, label, rate]) => ({
        key,
        label,
        count: Math.round(conversations * rate),
        rate: +(rate * 100).toFixed(1),
      }));
      const costPerMessage = 0.035; // tabela da API oficial (mensagem de serviço)
      const avgMessages = 14;
      return res.json({
        phases,
        ranking: agents
          .map((a) => ({
            agentId: a.id,
            name: a.name,
            status: a.status,
            product: (byId(products, a.productId) || { name: '' }).name,
            conversations: a.metricsConversations,
            sales: a.metricsSales,
            conversion: a.metricsConversations
              ? +((a.metricsSales / a.metricsConversations) * 100).toFixed(1)
              : 0,
            costPerSale: a.metricsSales
              ? +(
                  (a.metricsConversations * avgMessages * costPerMessage) /
                  a.metricsSales
                ).toFixed(2)
              : 0,
          }))
          .sort((a, b) => b.conversion - a.conversion),
        totals: {
          conversations,
          sales,
          conversion: conversations
            ? +((sales / conversations) * 100).toFixed(1)
            : 0,
          costPerMessage,
          avgMessages,
          costPerSale: sales
            ? +(
                (conversations * avgMessages * costPerMessage) /
                sales
              ).toFixed(2)
            : 0,
        },
      });
    }),
  );

  // ---------- Empresas e equipe ----------

  app.get(
    '/api/users',
    requireModule('empresas'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const users = await db.user.findMany({
        where: company ? { companyId: company.id } : undefined,
        orderBy: { id: 'asc' },
      });
      res.json(users.map(userToApi));
    }),
  );

  app.post(
    '/api/users',
    requireModule('empresas'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const { name, email, role } = (req.body || {}) as {
        name?: string;
        email?: string;
        role?: string;
      };
      if (!company || !name || !role) {
        return res
          .status(400)
          .json({ error: 'Informe empresa, nome e papel.' });
      }
      const user = await db.user.create({
        data: {
          companyId: company.id,
          name,
          email: email || '',
          role,
          permissions: JSON.stringify(permissionsFor(role)),
        },
      });
      return res.status(201).json(userToApi(user));
    }),
  );

  app.put(
    '/api/users/:id',
    requireModule('empresas'),
    h(async (req, res) => {
      const user = await scoped(req, db.user, req.params.id);
      if (!user) {
        return res.status(404).json({ error: 'Usuário não encontrado.' });
      }
      const body = (req.body || {}) as {
        role?: string;
        permissions?: Record<string, boolean>;
        name?: string;
      };
      const data: Record<string, unknown> = {};
      let permissions = parsePermissions(user.permissions);
      if (body.role) {
        data.role = body.role;
        permissions = permissionsFor(body.role);
      }
      if (body.permissions) {
        permissions = { ...permissions, ...body.permissions };
      }
      if (body.role || body.permissions) {
        data.permissions = JSON.stringify(permissions);
      }
      if (body.name) data.name = body.name;
      const updated = Object.keys(data).length
        ? await db.user.update({ where: { id: user.id }, data })
        : user;
      return res.json(userToApi(updated));
    }),
  );

  // ---------- Integrações e API pública ----------

  app.get(
    '/api/integrations',
    requireModule('integracoes'),
    h(async (req, res) => {
      const company = await companyOf(req);
      const integrations = await db.integration.findMany({
        where: company ? { companyId: company.id } : undefined,
        orderBy: { id: 'asc' },
      });
      res.json({
        integrations,
        apiKey: company ? company.apiKey : null,
      });
    }),
  );

  app.put(
    '/api/integrations/:id',
    requireModule('integracoes'),
    h(async (req, res) => {
      const integration = await scoped(req, db.integration, req.params.id);
      if (!integration) {
        return res.status(404).json({ error: 'Integração não encontrada.' });
      }
      const body = (req.body || {}) as { status?: string; config?: string };
      const data: Record<string, unknown> = {};
      if (body.status) data.status = body.status;
      if (body.config !== undefined) data.config = body.config;
      const updated = Object.keys(data).length
        ? await db.integration.update({ where: { id: integration.id }, data })
        : integration;
      return res.json(updated);
    }),
  );

  app.post(
    '/api/api-key/regenerate',
    requireModule('integracoes'),
    h(async (req, res) => {
      const company = await companyOf(req);
      if (!company) {
        return res.status(404).json({ error: 'Empresa não encontrada.' });
      }
      const updated = await db.company.update({
        where: { id: company.id },
        data: { apiKey: 'fx_' + crypto.randomBytes(12).toString('hex') },
      });
      return res.json({ apiKey: updated.apiKey });
    }),
  );

  // ---------- Planos e preços (por nicho) ----------

  const PLANS = [
    {
      id: 'essencial', name: 'Essencial', price: 149,
      for: 'Quem está começando a vender pelo WhatsApp',
      features: ['1 número de WhatsApp', '2 agentes de IA', 'Funil de vendas', 'Caixa de entrada unificada', 'Até 1.000 conversas/mês', '3 usuários'],
    },
    {
      id: 'profissional', name: 'Profissional', price: 349, highlight: true,
      for: 'Operações com vários produtos e IAs',
      features: ['3 números de WhatsApp + Instagram', '10 agentes de IA', 'Estúdio de Agentes com teste A/B', 'Automações, follow-up automático e copiloto', 'Painel de conversão da IA', 'Até 5.000 conversas/mês', '10 usuários'],
    },
    {
      id: 'escala', name: 'Escala', price: 799,
      for: 'Times e multi-empresa em crescimento',
      features: ['Números ilimitados', 'Agentes ilimitados', 'Multi-empresa e permissões avançadas', 'API pública e webhooks', 'Pix dentro da conversa', 'Conversas ilimitadas', 'Usuários ilimitados'],
    },
  ];

  app.get('/api/plans', (_req, res) => res.json(PLANS));

  // ---------- Relatórios ----------

  app.get(
    '/api/reports/sales.csv',
    h(async (req, res) => {
      const company = await companyOf(req);
      const metrics = await db.dailyMetric.findMany({
        where: company ? { companyId: company.id } : undefined,
        orderBy: { id: 'asc' },
      });
      const rows: (string | number)[][] = [
        ['data', 'conversas', 'vendas', 'receita'],
      ];
      for (const m of metrics) {
        rows.push([
          m.date,
          m.conversations,
          m.sales,
          String(m.revenue).replace('.', ','),
        ]);
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="fluxer-vendas.csv"',
      );
      res.send(rows.map((r) => r.join(';')).join('\n'));
    }),
  );

  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'fluxer' }));

  // Erro inesperado vira 500 em JSON (o painel mostra a mensagem).
  app.use(
    (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      console.error(error);
      res.status(500).json({ error: 'Erro interno do servidor.' });
    },
  );

  return app;
}
