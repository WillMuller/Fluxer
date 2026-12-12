// Fluxer — CRM de vendas com IA
// API REST em Node.js + Express com painel web.
// Funil visual, caixa de entrada unificada, fila de follow-ups automáticos,
// agentes de IA treináveis por produto, automações, conversão da IA,
// multi-empresa com permissões, integrações e planos. Os dados ficam
// salvos em data.json, na mesma pasta.

const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { buildDemoData, emptyData, permissionsFor } = require('./seed');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Persistência (arquivo JSON) ----------

function loadData() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    const base = emptyData();
    for (const key of Object.keys(base)) {
      if (data[key] === undefined) data[key] = base[key];
    }
    // Compatibilidade com data.json antigo (sem follow-ups).
    data.next = { ...base.next, ...(data.next || {}) };
    for (const company of data.companies) {
      if (company.followUpEnabled === undefined) company.followUpEnabled = true;
      if (!company.followUpHours) company.followUpHours = 4;
    }
    return data;
  } catch {
    // Primeira execução: nasce com a demonstração fictícia.
    const demo = buildDemoData();
    saveData(demo);
    return demo;
  }
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

let db = loadData();
const save = () => saveData(db);

// ---------- Ajudantes ----------

const money = (v) => Number(v || 0).toFixed(2).replace('.', ',');
const byId = (list, id) => list.find((item) => item.id === Number(id));

function companyOf(req) {
  const id = Number(req.query.companyId || req.body?.companyId || 1);
  return byId(db.companies, id) || db.companies[0] || null;
}

// Isolamento multi-empresa: recurso de outra empresa "não existe" aqui.
function scoped(req, list, id) {
  const company = companyOf(req);
  const item = byId(list, id);
  if (!item || (company && item.companyId !== company.id)) return null;
  return item;
}

// Permissão por módulo: se o cliente manda x-user-id, o papel manda.
function requireModule(module) {
  return (req, res, next) => {
    const userId = req.headers['x-user-id'];
    if (!userId) return next();
    const user = byId(db.users, userId);
    if (!user) return res.status(401).json({ error: 'Usuário não encontrado.' });
    if (user.permissions && user.permissions[module] === false) {
      return res.status(403).json({ error: `Sem permissão para o módulo ${module}.` });
    }
    req.user = user;
    next();
  };
}

// ---------- Resposta simulada da IA (regras + fatos do produto) ----------
// Nesta versão em código a resposta é gerada por regras usando os fatos
// cadastrados no produto — o mesmo princípio do prompt: só afirma o que
// está no cadastro. Em produção, aqui entra a chamada ao modelo de IA.

function aiReply(agent, product, text) {
  const t = String(text || '').toLowerCase();
  const nome = agent ? agent.name : 'Assistente';
  if (!product) {
    return { text: 'Oi! Me conta o que você procura que eu te ajudo por aqui.', phase: 'necessidade', scoreDelta: 5 };
  }
  const preco = `R$ ${money(product.price)}`;
  const parcelas = product.installments > 1
    ? ` em até ${product.installments}x de R$ ${money(product.price / product.installments)} sem juros`
    : '';
  const cupom = product.coupon ? ` E usando o cupom ${product.coupon} você ainda ganha desconto.` : '';
  const frete = product.freeShipping ? ' O frete é grátis.' : '';

  if (/(caro|desconto|cupom|promo|barato)/.test(t)) {
    return {
      text: `Entendo! O ${product.name} sai por ${preco}${parcelas}.${cupom}${frete} E você tem ${product.warrantyDays} dias de garantia: se não amar, devolvemos seu dinheiro. Quer que eu reserve o seu?`,
      phase: 'objecao', scoreDelta: 10,
    };
  }
  if (/(preço|preco|quanto custa|valor)/.test(t)) {
    return {
      text: `O ${product.name} custa ${preco}${parcelas}.${frete} Quer que eu te mostre como ele funciona no seu caso?`,
      phase: 'oferta', scoreDelta: 12,
    };
  }
  if (/(frete|entrega|prazo|chega)/.test(t)) {
    return {
      text: product.freeShipping
        ? `A entrega do ${product.name} tem frete grátis para todo o Brasil. Me passa seu CEP que eu confirmo o prazo certinho?`
        : `Me passa seu CEP que eu calculo o frete e o prazo do ${product.name} para você?`,
      phase: 'oferta', scoreDelta: 8,
    };
  }
  if (/(garantia|troca|devol)/.test(t)) {
    return {
      text: `Você tem ${product.warrantyDays} dias de garantia no ${product.name}: se não for para você, devolvemos o valor. Sem burocracia. Posso separar o seu?`,
      phase: 'objecao', scoreDelta: 8,
    };
  }
  if (/(parcel|cartão|cartao|pix|pagar|pagamento)/.test(t)) {
    return {
      text: `Dá para pagar no Pix ou no cartão${parcelas}. Assim que você confirmar, eu gero o link de pagamento aqui mesmo. Fechamos?`,
      phase: 'fechamento', scoreDelta: 15,
    };
  }
  if (/(quero|fechar|comprar|fechado|pode mandar)/.test(t)) {
    return {
      text: `Perfeito! Vou separar o seu ${product.name} por ${preco}${parcelas}.${frete} Me passa seu nome completo e CEP que eu gero o link de pagamento?`,
      phase: 'fechamento', scoreDelta: 20,
    };
  }
  if (/(oi|olá|ola|bom dia|boa tarde|boa noite)/.test(t)) {
    return {
      text: `Oi! Sou ${nome === 'Rafa' ? 'o' : 'a'} ${nome}, da equipe de vendas. Que bom te ver por aqui. Me conta: o que você procura hoje?`,
      phase: 'abertura', scoreDelta: 5,
    };
  }
  return {
    text: `Boa pergunta! O ${product.name} foi feito exatamente para isso: ${product.description} Quer que eu te passe o preço e as condições?`,
    phase: 'necessidade', scoreDelta: 6,
  };
}

// ---------- Follow-up automático ----------
// Conversa parada há X horas entra na fila, em dois casos:
// - "aguardando-resposta": a última mensagem é do cliente (devemos resposta);
// - "cliente-sumiu": a última é nossa e o cliente não respondeu à oferta.
// A mensagem sugerida usa só os fatos cadastrados no produto, igual à IA.

function followUpSettings(company) {
  return {
    enabled: !company || company.followUpEnabled !== false,
    hours: Number((company && company.followUpHours) || 4),
  };
}

function lastRealMessage(conversationId) {
  return db.messages
    .filter((m) => m.conversationId === conversationId && m.from !== 'sistema')
    .slice(-1)[0] || null;
}

function suggestedFollowUp(conversation, contact, product, type) {
  const first = String((contact && contact.name) || '').split(' ')[0] || 'tudo bem';
  if (!product) {
    return type === 'aguardando-resposta'
      ? `Oi, ${first}! Desculpa a demora para responder. Me conta de novo o que você procura que eu te ajudo por aqui?`
      : `Oi, ${first}! Passando para saber se ainda posso te ajudar com o que você procurava. Quer que eu te mostre as opções?`;
  }
  const preco = `R$ ${money(product.price)}`;
  const parcelas = product.installments > 1
    ? ` em até ${product.installments}x de R$ ${money(product.price / product.installments)} sem juros`
    : '';
  const cupom = product.coupon ? ` Com o cupom ${product.coupon} ainda sai mais barato.` : '';
  const frete = product.freeShipping ? ' E o frete é grátis.' : '';

  if (type === 'aguardando-resposta') {
    return `Oi, ${first}! Desculpa a demora para responder. Sobre o ${product.name}: ele sai por ${preco}${parcelas}.${cupom}${frete} Quer que eu te mostre como ele funciona no seu caso?`;
  }
  if (conversation.phase === 'fechamento') {
    return `Oi, ${first}! Passando para saber se você conseguiu finalizar o ${product.name}. Se quiser, eu gero o link de pagamento aqui mesmo: ${preco}${parcelas}.${cupom} Quer que eu reserve o seu?`;
  }
  if (conversation.phase === 'objecao') {
    return `Oi, ${first}! Ficou alguma dúvida sobre o ${product.name}? Ele sai por ${preco}${parcelas}, com ${product.warrantyDays} dias de garantia: se não amar, devolvemos seu dinheiro.${cupom} Posso separar o seu?`;
  }
  if (conversation.phase === 'oferta') {
    return `Oi, ${first}! Conseguiu pensar sobre o ${product.name}? Ele está por ${preco}${parcelas}.${frete}${cupom} Quer que eu reserve um para você?`;
  }
  return `Oi, ${first}! Ainda está procurando ${product.name}? Me conta o que você precisa que eu te mostro a melhor opção por aqui.`;
}

function followUpQueue(company, hoursOverride) {
  const settings = followUpSettings(company);
  const hours = Number(hoursOverride) > 0 ? Number(hoursOverride) : settings.hours;
  const empty = {
    settings: { ...settings, hours },
    summary: { pending: 0, waitingReply: 0, goneQuiet: 0, valueAtRisk: 0 },
    queue: [],
  };
  if (!company || (!settings.enabled && !(Number(hoursOverride) > 0))) return empty;

  const now = Date.now();
  const queue = [];
  for (const conversation of db.conversations) {
    if (conversation.companyId !== company.id || conversation.status === 'encerrada') continue;
    if (conversation.followUpSnoozedUntil
      && new Date(conversation.followUpSnoozedUntil).getTime() > now) continue;
    const last = lastRealMessage(conversation.id);
    if (!last) continue;
    const waitingHours = (now - new Date(last.at).getTime()) / (60 * 60 * 1000);
    if (waitingHours < hours) continue;

    const contact = byId(db.contacts, conversation.contactId);
    const agent = byId(db.agents, conversation.agentId);
    const product = agent ? byId(db.products, agent.productId) : null;
    const type = last.from === 'cliente' ? 'aguardando-resposta' : 'cliente-sumiu';
    const openDeals = db.deals.filter((d) => {
      const stage = byId(db.stages, d.stageId);
      return d.companyId === company.id && d.contactId === conversation.contactId
        && stage && stage.name !== 'Fechado';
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
  queue.sort((a, b) => (
    (a.type === b.type ? 0 : a.type === 'aguardando-resposta' ? -1 : 1)
    || b.score - a.score
    || b.waitingHours - a.waitingHours
  ));
  return {
    settings: { ...settings, hours },
    summary: {
      pending: queue.length,
      waitingReply: queue.filter((q) => q.type === 'aguardando-resposta').length,
      goneQuiet: queue.filter((q) => q.type === 'cliente-sumiu').length,
      valueAtRisk: +queue.reduce((s, q) => s + q.valueAtRisk, 0).toFixed(2),
    },
    queue,
  };
}

// ---------- Empresas ----------

app.get('/api/companies', (req, res) => res.json(db.companies));

app.post('/api/companies', (req, res) => {
  const { name, niche } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Informe o nome da empresa.' });
  const company = {
    id: db.next.company++, name, niche: niche || '', demo: false,
    apiKey: 'fx_' + crypto.randomBytes(8).toString('hex'),
    followUpEnabled: true, followUpHours: 4,
  };
  db.companies.push(company);
  ['Novo lead', 'Em conversa', 'Oferta enviada', 'Negociação', 'Fechado'].forEach((stageName, i) => {
    db.stages.push({ id: db.next.stage++, companyId: company.id, name: stageName, order: i + 1 });
  });
  save();
  res.status(201).json(company);
});

app.post('/api/reset', (req, res) => {
  db = req.body && req.body.demo ? buildDemoData() : emptyData();
  save();
  res.json({ ok: true, demo: Boolean(req.body && req.body.demo) });
});

// ---------- Dashboard ----------

app.get('/api/dashboard', requireModule('dashboard'), (req, res) => {
  const company = companyOf(req);
  if (!company) return res.json({ empty: true });
  const metrics = db.dailyMetrics.filter((m) => m.companyId === company.id);
  const revenue = metrics.reduce((s, m) => s + m.revenue, 0);
  const sales = metrics.reduce((s, m) => s + m.sales, 0);
  const conversations = metrics.reduce((s, m) => s + m.conversations, 0);
  const today = metrics[metrics.length - 1] || { conversations: 0, sales: 0 };
  const agents = db.agents.filter((a) => a.companyId === company.id);
  const agentConv = agents.reduce((s, a) => s + a.metrics.conversations, 0);
  const agentSales = agents.reduce((s, a) => s + a.metrics.sales, 0);
  const hot = db.conversations.filter((c) => c.companyId === company.id && c.score >= 85 && c.status !== 'encerrada');
  const alerts = hot
    .filter((c) => c.unread > 0)
    .map((c) => ({
      type: 'lead-quente',
      text: `Lead quente esperando: ${(byId(db.contacts, c.contactId) || {}).name || 'contato'} (score ${c.score}) no ${c.channel}.`,
      conversationId: c.id,
    }));
  const followUps = followUpQueue(company);
  if (followUps.summary.pending > 0) {
    alerts.unshift({
      type: 'follow-up',
      text: `${followUps.summary.pending} follow-up(s) pendente(s): ${followUps.summary.waitingReply} cliente(s) esperando resposta e ${followUps.summary.goneQuiet} que sumiram após a oferta (R$ ${money(followUps.summary.valueAtRisk)} em risco no funil).`,
    });
  }
  for (const agent of agents.filter((a) => a.status === 'pausado')) {
    const conv = agent.metrics.conversations
      ? ((agent.metrics.sales / agent.metrics.conversations) * 100).toFixed(1).replace('.', ',')
      : '0,0';
    alerts.push({
      type: 'agente-pausado',
      text: `Agente ${agent.name} está pausado (conversão ${conv}%). Revise o prompt e reative.`,
      agentId: agent.id,
    });
  }
  const openDeals = db.deals.filter((d) => {
    const stage = byId(db.stages, d.stageId);
    return d.companyId === company.id && stage && stage.name !== 'Fechado';
  });
  res.json({
    company,
    kpis: {
      revenue: +revenue.toFixed(2),
      sales,
      conversationsToday: today.conversations,
      conversationsTotal: conversations,
      aiConversion: agentConv ? +((agentSales / agentConv) * 100).toFixed(1) : 0,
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
    series: metrics.map((m) => ({ date: m.date, conversations: m.conversations, sales: m.sales })),
    alerts,
    ranking: agents
      .map((a) => ({
        agentId: a.id, name: a.name, status: a.status,
        product: (byId(db.products, a.productId) || {}).name || '',
        conversations: a.metrics.conversations, sales: a.metrics.sales,
        conversion: a.metrics.conversations
          ? +((a.metrics.sales / a.metrics.conversations) * 100).toFixed(1) : 0,
      }))
      .sort((a, b) => b.conversion - a.conversion),
  });
});

// ---------- Produtos ----------

app.get('/api/products', requireModule('produtos'), (req, res) => {
  const company = companyOf(req);
  res.json(db.products.filter((p) => !company || p.companyId === company.id));
});

app.post('/api/products', requireModule('produtos'), (req, res) => {
  const company = companyOf(req);
  const { name, price } = req.body || {};
  if (!company || !name || price === undefined) {
    return res.status(400).json({ error: 'Informe empresa, nome e preço.' });
  }
  const product = {
    id: db.next.product++, companyId: company.id, name,
    price: Number(price), installments: Number(req.body.installments || 1),
    coupon: req.body.coupon || '', freeShipping: Boolean(req.body.freeShipping),
    warrantyDays: Number(req.body.warrantyDays || 7),
    description: req.body.description || '',
  };
  db.products.push(product);
  save();
  res.status(201).json(product);
});

app.put('/api/products/:id', requireModule('produtos'), (req, res) => {
  const product = scoped(req, db.products, req.params.id);
  if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
  Object.assign(product, req.body, { id: product.id, companyId: product.companyId });
  save();
  res.json(product);
});

app.delete('/api/products/:id', requireModule('produtos'), (req, res) => {
  const product = scoped(req, db.products, req.params.id);
  if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
  db.products = db.products.filter((p) => p.id !== product.id);
  save();
  res.json({ ok: true });
});

// ---------- Agentes de IA (Estúdio) ----------

app.get('/api/agents', requireModule('agentes'), (req, res) => {
  const company = companyOf(req);
  res.json(
    db.agents
      .filter((a) => !company || a.companyId === company.id)
      .map((a) => ({
        ...a,
        product: (byId(db.products, a.productId) || {}).name || '',
        conversion: a.metrics.conversations
          ? +((a.metrics.sales / a.metrics.conversations) * 100).toFixed(1) : 0,
      })),
  );
});

app.post('/api/agents', requireModule('agentes'), (req, res) => {
  const company = companyOf(req);
  const { name, productId, prompt } = req.body || {};
  if (!company || !name || !productId) {
    return res.status(400).json({ error: 'Informe empresa, nome do agente e produto.' });
  }
  const agent = {
    id: db.next.agent++, companyId: company.id, productId: Number(productId),
    name, status: 'ativo', version: 1,
    prompt: prompt || { papel: '', objetivo: '', fatos: '', regras: '', fluxo: '', exemplos: '', formato: '', humano: '' },
    metrics: { conversations: 0, sales: 0 },
  };
  db.agents.push(agent);
  db.agentVersions.push({
    id: db.next.agentVersion++, agentId: agent.id, version: 1,
    note: 'Versão inicial', conversion: 0,
    createdAt: new Date().toISOString(), prompt: agent.prompt,
  });
  save();
  res.status(201).json(agent);
});

// Editar o prompt cria uma nova versão (histórico + teste A/B).
app.put('/api/agents/:id', requireModule('agentes'), (req, res) => {
  const agent = scoped(req, db.agents, req.params.id);
  if (!agent) return res.status(404).json({ error: 'Agente não encontrado.' });
  const { prompt, status, name, note } = req.body || {};
  if (status) agent.status = status;
  if (name) agent.name = name;
  if (prompt) {
    agent.prompt = { ...agent.prompt, ...prompt };
    agent.version += 1;
    db.agentVersions.push({
      id: db.next.agentVersion++, agentId: agent.id, version: agent.version,
      note: note || `Versão ${agent.version}`,
      conversion: agent.metrics.conversations
        ? +((agent.metrics.sales / agent.metrics.conversations) * 100).toFixed(1) : 0,
      createdAt: new Date().toISOString(), prompt: agent.prompt,
    });
  }
  save();
  res.json(agent);
});

app.get('/api/agents/:id/versions', requireModule('agentes'), (req, res) => {
  const agent = scoped(req, db.agents, req.params.id);
  if (!agent) return res.status(404).json({ error: 'Agente não encontrado.' });
  res.json(
    db.agentVersions
      .filter((v) => v.agentId === agent.id)
      .sort((a, b) => b.version - a.version),
  );
});

// Simulador do Estúdio: testa o agente sem afetar conversas reais.
app.post('/api/agents/:id/simulate', requireModule('agentes'), (req, res) => {
  const agent = scoped(req, db.agents, req.params.id);
  if (!agent) return res.status(404).json({ error: 'Agente não encontrado.' });
  const product = byId(db.products, agent.productId);
  const reply = aiReply(agent, product, req.body?.message);
  res.json({ reply: reply.text, phase: reply.phase, score: Math.min(100, 45 + reply.scoreDelta) });
});

// ---------- Contatos ----------

app.get('/api/contacts', requireModule('contatos'), (req, res) => {
  const company = companyOf(req);
  const q = String(req.query.q || '').toLowerCase();
  res.json(
    db.contacts.filter(
      (c) => (!company || c.companyId === company.id)
        && (!q || c.name.toLowerCase().includes(q) || c.phone.includes(q)),
    ),
  );
});

app.post('/api/contacts', requireModule('contatos'), (req, res) => {
  const company = companyOf(req);
  const { name, phone } = req.body || {};
  if (!company || !name) return res.status(400).json({ error: 'Informe empresa e nome.' });
  const contact = {
    id: db.next.contact++, companyId: company.id, name,
    phone: phone || '', channel: req.body.channel || 'whatsapp',
    tags: req.body.tags || [], score: Number(req.body.score || 50),
  };
  db.contacts.unshift(contact);
  save();
  res.status(201).json(contact);
});

// ---------- Caixa de entrada ----------

app.get('/api/conversations', requireModule('inbox'), (req, res) => {
  const company = companyOf(req);
  res.json(
    db.conversations
      .filter((c) => !company || c.companyId === company.id)
      .map((c) => ({
        ...c,
        contact: (byId(db.contacts, c.contactId) || {}).name || 'Contato',
        agent: (byId(db.agents, c.agentId) || {}).name || '',
        lastMessage: db.messages.filter((m) => m.conversationId === c.id).slice(-1)[0] || null,
      }))
      .sort((a, b) => b.score - a.score),
  );
});

app.get('/api/conversations/:id', requireModule('inbox'), (req, res) => {
  const conversation = scoped(req, db.conversations, req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversa não encontrada.' });
  conversation.unread = 0;
  save();
  res.json({
    ...conversation,
    contact: (byId(db.contacts, conversation.contactId) || {}).name || 'Contato',
    agent: (byId(db.agents, conversation.agentId) || {}).name || '',
    messages: db.messages.filter((m) => m.conversationId === conversation.id),
  });
});

app.post('/api/conversations/:id/messages', requireModule('inbox'), (req, res) => {
  const conversation = scoped(req, db.conversations, req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const { text, from } = req.body || {};
  if (!text) return res.status(400).json({ error: 'Informe o texto da mensagem.' });
  const message = {
    id: db.next.message++, conversationId: conversation.id,
    from: from || 'humano', text, at: new Date().toISOString(),
  };
  db.messages.push(message);
  conversation.updatedAt = message.at;
  save();
  res.status(201).json(message);
});

// IA responde na conversa usando o agente treinado do produto.
app.post('/api/conversations/:id/ai-reply', requireModule('inbox'), (req, res) => {
  const conversation = scoped(req, db.conversations, req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const agent = byId(db.agents, conversation.agentId);
  if (agent && agent.status === 'pausado') {
    return res.status(409).json({ error: `Agente ${agent.name} está pausado. Reative no Estúdio de Agentes.` });
  }
  const product = agent ? byId(db.products, agent.productId) : null;
  const lastClient = db.messages
    .filter((m) => m.conversationId === conversation.id && m.from === 'cliente')
    .slice(-1)[0];
  const reply = aiReply(agent, product, req.body?.message || lastClient?.text || '');
  const message = {
    id: db.next.message++, conversationId: conversation.id,
    from: 'ia', text: reply.text, at: new Date().toISOString(),
  };
  db.messages.push(message);
  conversation.phase = reply.phase;
  conversation.score = Math.min(100, conversation.score + reply.scoreDelta);
  conversation.status = 'ia';
  conversation.updatedAt = message.at;
  save();
  res.status(201).json({ message, phase: conversation.phase, score: conversation.score });
});

// Transferência IA ↔ humano sem perder o histórico.
app.post('/api/conversations/:id/takeover', requireModule('inbox'), (req, res) => {
  const conversation = scoped(req, db.conversations, req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const owner = req.body?.owner === 'ia' ? 'ia' : 'humano';
  conversation.status = owner;
  db.messages.push({
    id: db.next.message++, conversationId: conversation.id, from: 'sistema',
    text: owner === 'humano' ? 'Atendimento assumido por uma pessoa da equipe.' : 'Atendimento devolvido para a IA.',
    at: new Date().toISOString(),
  });
  save();
  res.json(conversation);
});

// ---------- Fila de follow-ups ----------

app.get('/api/followups', requireModule('followups'), (req, res) => {
  const company = companyOf(req);
  const result = followUpQueue(company, req.query.hours);
  res.json({
    ...result,
    history: (db.followUps || [])
      .filter((f) => !company || f.companyId === company.id)
      .slice(-10)
      .reverse(),
  });
});

app.put('/api/followups/settings', requireModule('followups'), (req, res) => {
  const company = companyOf(req);
  if (!company) return res.status(404).json({ error: 'Empresa não encontrada.' });
  const { enabled, hours } = req.body || {};
  if (hours !== undefined && (Number(hours) < 1 || Number(hours) > 168)) {
    return res.status(400).json({ error: 'O prazo do follow-up deve ser entre 1 e 168 horas.' });
  }
  if (enabled !== undefined) company.followUpEnabled = Boolean(enabled);
  if (hours !== undefined) company.followUpHours = Number(hours);
  save();
  res.json(followUpSettings(company));
});

// Envia o follow-up (mensagem sugerida ou texto editado) e tira da fila.
app.post('/api/followups/:id/send', requireModule('followups'), (req, res) => {
  const conversation = scoped(req, db.conversations, req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversa não encontrada.' });
  if (conversation.status === 'encerrada') {
    return res.status(409).json({ error: 'Conversa encerrada não entra na fila de follow-ups.' });
  }
  const agent = byId(db.agents, conversation.agentId);
  const sender = req.body?.from === 'humano' ? 'humano' : 'ia';
  if (sender === 'ia' && agent && agent.status === 'pausado') {
    return res.status(409).json({ error: `Agente ${agent.name} está pausado. Envie como humano ou reative no Estúdio de Agentes.` });
  }
  const contact = byId(db.contacts, conversation.contactId);
  const product = agent ? byId(db.products, agent.productId) : null;
  const last = lastRealMessage(conversation.id);
  const type = last && last.from === 'cliente' ? 'aguardando-resposta' : 'cliente-sumiu';
  const text = String(req.body?.text || '').trim()
    || suggestedFollowUp(conversation, contact, product, type);
  const message = {
    id: db.next.message++, conversationId: conversation.id,
    from: sender, text, at: new Date().toISOString(),
  };
  db.messages.push(message);
  conversation.status = sender;
  conversation.unread = 0;
  conversation.updatedAt = message.at;
  conversation.followUpSnoozedUntil = null;
  if (!db.followUps) db.followUps = [];
  if (!db.next.followUp) db.next.followUp = 1;
  const log = {
    id: db.next.followUp++, companyId: conversation.companyId,
    conversationId: conversation.id, contact: (contact && contact.name) || 'Contato',
    type, from: sender, text, sentAt: message.at,
  };
  db.followUps.push(log);
  save();
  res.status(201).json({ message, followUp: log });
});

// Adia o follow-up: a conversa sai da fila até o prazo escolhido.
app.post('/api/followups/:id/snooze', requireModule('followups'), (req, res) => {
  const conversation = scoped(req, db.conversations, req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const hours = req.body?.hours === undefined ? 24 : Number(req.body.hours);
  if (hours < 1 || hours > 720) {
    return res.status(400).json({ error: 'O adiamento deve ser entre 1 e 720 horas.' });
  }
  conversation.followUpSnoozedUntil = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  save();
  res.json({ ok: true, conversationId: conversation.id, snoozedUntil: conversation.followUpSnoozedUntil });
});

// ---------- Funil de vendas ----------

app.get('/api/stages', requireModule('funil'), (req, res) => {
  const company = companyOf(req);
  res.json(
    db.stages
      .filter((s) => !company || s.companyId === company.id)
      .sort((a, b) => a.order - b.order),
  );
});

app.get('/api/deals', requireModule('funil'), (req, res) => {
  const company = companyOf(req);
  res.json(
    db.deals
      .filter((d) => !company || d.companyId === company.id)
      .map((d) => ({
        ...d,
        contact: (byId(db.contacts, d.contactId) || {}).name || '',
        product: (byId(db.products, d.productId) || {}).name || '',
        agent: (byId(db.agents, d.agentId) || {}).name || '',
      })),
  );
});

app.post('/api/deals', requireModule('funil'), (req, res) => {
  const company = companyOf(req);
  const { title, value, contactId, productId } = req.body || {};
  if (!company || !title) return res.status(400).json({ error: 'Informe empresa e título.' });
  const firstStage = db.stages
    .filter((s) => s.companyId === company.id)
    .sort((a, b) => a.order - b.order)[0];
  const deal = {
    id: db.next.deal++, companyId: company.id, title,
    value: Number(value || 0), contactId: Number(contactId || 0),
    productId: Number(productId || 0), agentId: Number(req.body.agentId || 0),
    stageId: Number(req.body.stageId || (firstStage && firstStage.id) || 0),
    score: Number(req.body.score || 50), channel: req.body.channel || 'whatsapp',
    owner: req.body.owner || 'ia', movedByAi: false,
    createdAt: new Date().toISOString(),
  };
  db.deals.push(deal);
  save();
  res.status(201).json(deal);
});

app.post('/api/deals/:id/move', requireModule('funil'), (req, res) => {
  const deal = scoped(req, db.deals, req.params.id);
  if (!deal) return res.status(404).json({ error: 'Negócio não encontrado.' });
  const stage = scoped(req, db.stages, req.body?.stageId);
  if (!stage) return res.status(400).json({ error: 'Etapa inválida para esta empresa.' });
  deal.stageId = stage.id;
  deal.movedByAi = Boolean(req.body?.byAi);
  save();
  res.json(deal);
});

// ---------- Automações ----------

app.get('/api/automations', requireModule('automacoes'), (req, res) => {
  const company = companyOf(req);
  res.json(db.automations.filter((a) => !company || a.companyId === company.id));
});

app.post('/api/automations', requireModule('automacoes'), (req, res) => {
  const company = companyOf(req);
  const { name, trigger, action } = req.body || {};
  if (!company || !name || !trigger || !action) {
    return res.status(400).json({ error: 'Informe nome, gatilho e ação.' });
  }
  const automation = {
    id: db.next.automation++, companyId: company.id, name, trigger, action, active: true,
  };
  db.automations.push(automation);
  save();
  res.status(201).json(automation);
});

app.post('/api/automations/:id/toggle', requireModule('automacoes'), (req, res) => {
  const automation = scoped(req, db.automations, req.params.id);
  if (!automation) return res.status(404).json({ error: 'Automação não encontrada.' });
  automation.active = !automation.active;
  save();
  res.json(automation);
});

// ---------- Conversão da IA ----------

app.get('/api/conversion', requireModule('conversao'), (req, res) => {
  const company = companyOf(req);
  if (!company) return res.json({ empty: true });
  const agents = db.agents.filter((a) => a.companyId === company.id);
  const conversations = agents.reduce((s, a) => s + a.metrics.conversations, 0);
  const sales = agents.reduce((s, a) => s + a.metrics.sales, 0);
  // Funil da conversa: onde as conversas morrem (estimativa sobre o histórico).
  const phases = [
    ['abertura', 'Abertura', 1],
    ['necessidade', 'Necessidade', 0.82],
    ['oferta', 'Oferta', 0.64],
    ['objecao', 'Objeção', 0.47],
    ['fechamento', 'Fechamento', sales / Math.max(1, conversations)],
  ].map(([key, label, rate]) => ({
    key, label, count: Math.round(conversations * rate),
    rate: +(rate * 100).toFixed(1),
  }));
  const costPerMessage = 0.035; // tabela da API oficial (mensagem de serviço)
  const avgMessages = 14;
  res.json({
    phases,
    ranking: agents
      .map((a) => ({
        agentId: a.id, name: a.name, status: a.status,
        product: (byId(db.products, a.productId) || {}).name || '',
        conversations: a.metrics.conversations, sales: a.metrics.sales,
        conversion: a.metrics.conversations
          ? +((a.metrics.sales / a.metrics.conversations) * 100).toFixed(1) : 0,
        costPerSale: a.metrics.sales
          ? +(((a.metrics.conversations * avgMessages * costPerMessage)) / a.metrics.sales).toFixed(2)
          : 0,
      }))
      .sort((a, b) => b.conversion - a.conversion),
    totals: {
      conversations, sales,
      conversion: conversations ? +((sales / conversations) * 100).toFixed(1) : 0,
      costPerMessage, avgMessages,
      costPerSale: sales
        ? +(((conversations * avgMessages * costPerMessage)) / sales).toFixed(2) : 0,
    },
  });
});

// ---------- Empresas e equipe ----------

app.get('/api/users', requireModule('empresas'), (req, res) => {
  const company = companyOf(req);
  res.json(db.users.filter((u) => !company || u.companyId === company.id));
});

app.post('/api/users', requireModule('empresas'), (req, res) => {
  const company = companyOf(req);
  const { name, email, role } = req.body || {};
  if (!company || !name || !role) {
    return res.status(400).json({ error: 'Informe empresa, nome e papel.' });
  }
  const user = {
    id: db.next.user++, companyId: company.id, name, email: email || '',
    role, permissions: permissionsFor(role),
  };
  db.users.push(user);
  save();
  res.status(201).json(user);
});

app.put('/api/users/:id', requireModule('empresas'), (req, res) => {
  const user = scoped(req, db.users, req.params.id);
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
  if (req.body?.role) {
    user.role = req.body.role;
    user.permissions = permissionsFor(req.body.role);
  }
  if (req.body?.permissions) user.permissions = { ...user.permissions, ...req.body.permissions };
  if (req.body?.name) user.name = req.body.name;
  save();
  res.json(user);
});

// ---------- Integrações e API pública ----------

app.get('/api/integrations', requireModule('integracoes'), (req, res) => {
  const company = companyOf(req);
  res.json({
    integrations: db.integrations.filter((i) => !company || i.companyId === company.id),
    apiKey: company ? company.apiKey : null,
  });
});

app.put('/api/integrations/:id', requireModule('integracoes'), (req, res) => {
  const integration = scoped(req, db.integrations, req.params.id);
  if (!integration) return res.status(404).json({ error: 'Integração não encontrada.' });
  if (req.body?.status) integration.status = req.body.status;
  if (req.body?.config !== undefined) integration.config = req.body.config;
  save();
  res.json(integration);
});

app.post('/api/api-key/regenerate', requireModule('integracoes'), (req, res) => {
  const company = companyOf(req);
  if (!company) return res.status(404).json({ error: 'Empresa não encontrada.' });
  company.apiKey = 'fx_' + crypto.randomBytes(12).toString('hex');
  save();
  res.json({ apiKey: company.apiKey });
});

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

app.get('/api/plans', (req, res) => res.json(PLANS));

// ---------- Relatórios ----------

app.get('/api/reports/sales.csv', (req, res) => {
  const company = companyOf(req);
  const rows = [['data', 'conversas', 'vendas', 'receita']];
  for (const m of db.dailyMetrics.filter((x) => !company || x.companyId === company.id)) {
    rows.push([m.date, m.conversations, m.sales, String(m.revenue).replace('.', ',')]);
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="fluxer-vendas.csv"');
  res.send(rows.map((r) => r.join(';')).join('\n'));
});

app.get('/api/health', (req, res) => res.json({ ok: true, app: 'fluxer' }));

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Fluxer rodando em http://localhost:${PORT}`);
  });
}

module.exports = app;
