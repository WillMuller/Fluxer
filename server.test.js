// Testes da API do Fluxer — rodam com o test runner do próprio Node.
// Para rodar: npm test
// Os testes sobem o servidor numa porta de teste, com um arquivo de dados
// temporário, e apagam tudo no final.

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3102;
const BASE = `http://localhost:${PORT}`;
const TEST_DATA = path.join(__dirname, 'data.test.json');

let server;

async function req(method, route, body, headers = {}) {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

before(async () => {
  try { fs.unlinkSync(TEST_DATA); } catch { /* arquivo novo */ }
  server = spawn('node', ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(PORT), DATA_FILE: TEST_DATA },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Servidor de teste não subiu.');
});

after(() => {
  if (server) server.kill();
  try { fs.unlinkSync(TEST_DATA); } catch { /* já apagado */ }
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
