// Testes da API do Fluxer — rodam com o test runner do próprio Node.
// Para rodar: npm test
// Os testes sobem a API numa porta livre, com um banco SQLite temporário
// (prisma/schema.test.prisma, preparado pelo script "pretest") e a
// demonstração fictícia gravada, então não precisam de PostgreSQL.

import assert from 'node:assert';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import { PrismaClient } from '.prisma/client-test';
import { createApp } from '../src/app';
import { adaptDb } from '../src/db';
import { seedDemo } from '../src/seed-demo';

let server: Server;
let prisma: PrismaClient;
let BASE = '';

interface ReqResult {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

async function req(
  method: string,
  route: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<ReqResult> {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

before(async () => {
  prisma = new PrismaClient({
    datasources: { db: { url: 'file:./test.db' } },
  });
  const db = adaptDb(prisma);
  await seedDemo(db);
  const app = createApp(db);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        BASE = `http://localhost:${address.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  server.close();
  await prisma.$disconnect();
});

test('primeira execução nasce com a demonstração (2 empresas)', async () => {
  const { status, data } = await req('GET', '/api/companies');
  assert.equal(status, 200);
  assert.equal(data.length, 2);
  assert.equal(data[0].demo, true);
});

test('dashboard traz KPIs, série, alertas e ranking de agentes', async () => {
  const { status, data } = await req('GET', '/api/dashboard?companyId=1');
  assert.equal(status, 200);
  assert.ok(data.kpis.revenue > 0);
  assert.equal(data.series.length, 14);
  assert.ok(data.kpis.aiConversion > 0);
  assert.ok(Array.isArray(data.alerts));
  assert.equal(data.ranking[0].name, 'Bia');
});

test('agentes: listar, criar e editar prompt gera nova versão', async () => {
  const list = await req('GET', '/api/agents?companyId=1');
  assert.equal(list.data.length, 3);

  const created = await req('POST', '/api/agents', {
    companyId: 1, name: 'Teste', productId: 2,
    prompt: { papel: 'Você é a Teste.', objetivo: 'Vender.', fatos: '', regras: '', fluxo: '', exemplos: '', formato: '', humano: '' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.version, 1);

  const edited = await req('PUT', `/api/agents/${created.data.id}?companyId=1`, {
    prompt: { regras: 'Nunca invente desconto.' },
    note: 'Regra nova de desconto',
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.version, 2);
  assert.equal(edited.data.prompt.regras, 'Nunca invente desconto.');
  assert.equal(edited.data.prompt.papel, 'Você é a Teste.');

  const versions = await req('GET', `/api/agents/${created.data.id}/versions?companyId=1`);
  assert.equal(versions.data.length, 2);
  assert.equal(versions.data[0].note, 'Regra nova de desconto');
});

test('simulador responde objeção de preço com parcelamento e garantia', async () => {
  const { status, data } = await req('POST', '/api/agents/1/simulate?companyId=1', {
    message: 'Achei caro, tem desconto?',
  });
  assert.equal(status, 200);
  assert.match(data.reply, /149,90/);
  assert.match(data.reply, /3x/);
  assert.match(data.reply, /garantia/);
  assert.equal(data.phase, 'objecao');
});

test('funil: mover negócio de etapa e rejeitar etapa de outra empresa', async () => {
  const moved = await req('POST', '/api/deals/5/move?companyId=1', { stageId: 2, byAi: true });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.stageId, 2);
  assert.equal(moved.data.movedByAi, true);

  const wrong = await req('POST', '/api/deals/5/move?companyId=1', { stageId: 7 });
  assert.equal(wrong.status, 400);
});

test('inbox: IA responde na conversa e atualiza fase e score', async () => {
  const beforeConv = await req('GET', '/api/conversations/1?companyId=1');
  const scoreBefore = beforeConv.data.score;

  const reply = await req('POST', '/api/conversations/1/ai-reply?companyId=1', {
    message: 'E quanto custa o kit?',
  });
  assert.equal(reply.status, 201);
  assert.match(reply.data.message.text, /149,90/);
  assert.equal(reply.data.phase, 'oferta');
  assert.ok(reply.data.score > scoreBefore);

  const afterConv = await req('GET', '/api/conversations/1?companyId=1');
  const last = afterConv.data.messages[afterConv.data.messages.length - 1];
  assert.equal(last.from, 'ia');
});

test('inbox: agente pausado não responde', async () => {
  const reply = await req('POST', '/api/conversations/5/ai-reply?companyId=1', {
    message: 'Oi, ainda tem a máscara?',
  });
  assert.equal(reply.status, 409);
});

test('inbox: transferência IA ↔ humano registra no histórico', async () => {
  const taken = await req('POST', '/api/conversations/2/takeover?companyId=1', { owner: 'humano' });
  assert.equal(taken.status, 200);
  assert.equal(taken.data.status, 'humano');

  const conv = await req('GET', '/api/conversations/2?companyId=1');
  const system = conv.data.messages.filter((m) => m.from === 'sistema');
  assert.ok(system.length >= 1);
});

test('automações: criar e ligar/desligar', async () => {
  const created = await req('POST', '/api/automations', {
    companyId: 1, name: 'Pós-venda', trigger: 'Pedido entregue', action: 'Pedir avaliação',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.active, true);

  const toggled = await req('POST', `/api/automations/${created.data.id}/toggle?companyId=1`);
  assert.equal(toggled.data.active, false);
});

test('permissões: atendente não acessa o Estúdio de Agentes', async () => {
  // Usuária 3 é atendente na empresa 1.
  const denied = await req('GET', '/api/agents?companyId=1', null, { 'x-user-id': '3' });
  assert.equal(denied.status, 403);

  const allowed = await req('GET', '/api/conversations?companyId=1', null, { 'x-user-id': '3' });
  assert.equal(allowed.status, 200);
});

test('isolamento multi-empresa: recurso de outra empresa retorna 404', async () => {
  // Agente 4 é da empresa 2; pedindo como empresa 1, não existe.
  const cross = await req('GET', '/api/agents/4/versions?companyId=1');
  assert.equal(cross.status, 404);

  const own = await req('GET', '/api/agents/4/versions?companyId=2');
  assert.equal(own.status, 200);
});

test('conversão da IA: funil da conversa, ranking e custo por venda', async () => {
  const { status, data } = await req('GET', '/api/conversion?companyId=1');
  assert.equal(status, 200);
  assert.equal(data.phases.length, 5);
  assert.equal(data.phases[0].label, 'Abertura');
  assert.ok(data.totals.costPerSale > 0);
  assert.equal(data.ranking[0].name, 'Bia');
});

test('planos por nicho: Essencial, Profissional e Escala', async () => {
  const { status, data } = await req('GET', '/api/plans');
  assert.equal(status, 200);
  assert.deepEqual(data.map((p) => p.price), [149, 349, 799]);
});

test('integrações e chave de API pública', async () => {
  const list = await req('GET', '/api/integrations?companyId=1');
  assert.equal(list.status, 200);
  assert.ok(list.data.integrations.length >= 7);
  assert.ok(list.data.apiKey.startsWith('fx_'));

  const regenerated = await req('POST', '/api/api-key/regenerate', { companyId: 1 });
  assert.equal(regenerated.status, 200);
  assert.notEqual(regenerated.data.apiKey, list.data.apiKey);
});

test('follow-ups: fila separa quem espera resposta de quem sumiu', async () => {
  // Empresa 2: Diego espera resposta há 5h; Aline sumiu há 30h.
  const { status, data } = await req('GET', '/api/followups?companyId=2');
  assert.equal(status, 200);
  assert.equal(data.settings.hours, 4);
  assert.equal(data.summary.pending, 2);
  assert.equal(data.summary.waitingReply, 1);
  assert.equal(data.summary.goneQuiet, 1);
  assert.equal(data.summary.valueAtRisk, 594);
  // Quem espera resposta vem primeiro na fila.
  assert.equal(data.queue[0].conversationId, 6);
  assert.equal(data.queue[0].type, 'aguardando-resposta');
  assert.match(data.queue[0].suggestedMessage, /Diego/);
  assert.match(data.queue[0].suggestedMessage, /297,00/);
  assert.equal(data.queue[1].conversationId, 7);
  assert.equal(data.queue[1].type, 'cliente-sumiu');

  // Empresa 1: conversa recente (3) e encerrada (5) ficam fora da fila.
  const other = await req('GET', '/api/followups?companyId=1');
  const ids = other.data.queue.map((q) => q.conversationId);
  assert.ok(!ids.includes(3));
  assert.ok(!ids.includes(5));

  const dash = await req('GET', '/api/dashboard?companyId=2');
  assert.equal(dash.data.kpis.followUpsPending, 2);
  assert.ok(dash.data.alerts.some((a) => a.type === 'follow-up'));
});

test('follow-ups: regra de prazo e liga/desliga por empresa', async () => {
  const longer = await req('PUT', '/api/followups/settings?companyId=2', { hours: 48 });
  assert.equal(longer.status, 200);
  assert.equal(longer.data.hours, 48);
  const empty = await req('GET', '/api/followups?companyId=2');
  assert.equal(empty.data.summary.pending, 0);

  const invalid = await req('PUT', '/api/followups/settings?companyId=2', { hours: 0 });
  assert.equal(invalid.status, 400);

  await req('PUT', '/api/followups/settings?companyId=2', { hours: 4, enabled: false });
  const off = await req('GET', '/api/followups?companyId=2');
  assert.equal(off.data.summary.pending, 0);

  await req('PUT', '/api/followups/settings?companyId=2', { enabled: true });
  const back = await req('GET', '/api/followups?companyId=2');
  assert.equal(back.data.summary.pending, 2);
});

test('follow-ups: enviar tira da fila e adiar esconde por 24h', async () => {
  const sent = await req('POST', '/api/followups/7/send?companyId=2', {});
  assert.equal(sent.status, 201);
  assert.equal(sent.data.message.from, 'ia');
  assert.match(sent.data.message.text, /Aline/);

  const afterSend = await req('GET', '/api/followups?companyId=2');
  assert.ok(!afterSend.data.queue.some((q) => q.conversationId === 7));
  assert.equal(afterSend.data.history.length, 1);
  assert.equal(afterSend.data.history[0].conversationId, 7);

  const conv = await req('GET', '/api/conversations/7?companyId=2');
  assert.equal(conv.data.messages[conv.data.messages.length - 1].from, 'ia');

  const snoozed = await req('POST', '/api/followups/6/snooze?companyId=2', { hours: 24 });
  assert.equal(snoozed.status, 200);
  const afterSnooze = await req('GET', '/api/followups?companyId=2');
  assert.equal(afterSnooze.data.summary.pending, 0);

  const invalid = await req('POST', '/api/followups/6/snooze?companyId=2', { hours: 0 });
  assert.equal(invalid.status, 400);
});

test('follow-ups: isolamento entre empresas e permissão da atendente', async () => {
  // Conversa 6 é da empresa 2; pedindo como empresa 1, não existe.
  const cross = await req('POST', '/api/followups/6/send?companyId=1', {});
  assert.equal(cross.status, 404);

  // Usuária 3 é atendente: follow-up é operação de venda, ela acessa.
  const allowed = await req('GET', '/api/followups?companyId=1', null, { 'x-user-id': '3' });
  assert.equal(allowed.status, 200);
});

test('começar do zero apaga a demonstração', async () => {
  const reset = await req('POST', '/api/reset', { demo: false });
  assert.equal(reset.status, 200);
  const companies = await req('GET', '/api/companies');
  assert.equal(companies.data.length, 0);

  const back = await req('POST', '/api/reset', { demo: true });
  assert.equal(back.status, 200);
  const again = await req('GET', '/api/companies');
  assert.equal(again.data.length, 2);
});

test('empresa: rejeita nome vazio ou que não é texto', async () => {
  const blank = await req('POST', '/api/companies', { name: '   ' });
  assert.equal(blank.status, 400);

  const notText = await req('POST', '/api/companies', { name: 123 });
  assert.equal(notText.status, 400);

  const badNiche = await req('POST', '/api/companies', { name: 'Loja Teste', niche: 42 });
  assert.equal(badNiche.status, 400);
});
