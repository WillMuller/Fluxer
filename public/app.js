// Fluxer — painel web
// Página única que conversa com a API REST do server.js.

const $ = (sel) => document.querySelector(sel);
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const state = { companyId: 1, companies: [], view: 'dashboard', conversationId: null, agentId: null };

const MENU = [
  ['dashboard', 'Dashboard'], ['funil', 'Funil de vendas'], ['inbox', 'Caixa de entrada'],
  ['followups', 'Follow-ups'], ['agentes', 'Estúdio de Agentes'],
  ['contatos', 'Contatos'], ['produtos', 'Produtos'],
  ['automacoes', 'Automações'], ['conversao', 'Conversão da IA'],
  ['empresas', 'Empresas e equipe'], ['integracoes', 'Integrações'], ['planos', 'Planos e preços'],
];
const BOTTOM = [
  ['dashboard', 'Início'], ['funil', 'Funil'], ['inbox', 'Caixa'],
  ['followups', 'Retornos'], ['mais', 'Mais'],
];

async function api(method, route, body) {
  const sep = route.includes('?') ? '&' : '?';
  const res = await fetch(`${route}${sep}companyId=${state.companyId}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo deu errado.');
  return data;
}

function renderMenu() {
  $('#menu').innerHTML = MENU.map(([key, label]) =>
    `<button class="${state.view === key ? 'active' : ''}" data-view="${key}">${label}</button>`).join('');
  $('#bottomnav').innerHTML = BOTTOM.map(([key, label]) =>
    `<button class="${state.view === key ? 'active' : ''}" data-view="${key}">${label}</button>`).join('');
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.onclick = () => {
      if (btn.dataset.view === 'mais') { state.view = 'mais'; }
      else state.view = btn.dataset.view;
      render();
    };
  });
}

async function loadCompanies() {
  state.companies = await api('GET', '/api/companies');
  if (!state.companies.find((c) => c.id === state.companyId) && state.companies[0]) {
    state.companyId = state.companies[0].id;
  }
  const select = $('#company-select');
  select.innerHTML = state.companies.map((c) =>
    `<option value="${c.id}" ${c.id === state.companyId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')
    || '<option>Nenhuma empresa</option>';
  const current = state.companies.find((c) => c.id === state.companyId);
  $('#demo-badge').hidden = !(current && current.demo);
  select.onchange = () => { state.companyId = Number(select.value); state.conversationId = null; render(); };
}

$('#reset-btn').onclick = async () => {
  if (!confirm('Apagar a demonstração e começar do zero com a sua empresa?')) return;
  await api('POST', '/api/reset', { demo: false });
  const name = prompt('Nome da sua empresa:');
  if (name) {
    const company = await api('POST', '/api/companies', { name });
    state.companyId = company.id;
  }
  await loadCompanies();
  render();
};

// ---------- Dashboard ----------

function chartSvg(series) {
  if (!series.length) return '<p class="sub">Sem dados ainda.</p>';
  const w = 640; const h = 220; const pad = 28;
  const max = Math.max(...series.map((s) => s.conversations), 10);
  const x = (i) => pad + (i * (w - pad * 2)) / Math.max(1, series.length - 1);
  const y = (v) => h - pad - (v / max) * (h - pad * 2);
  const line = (key) => series.map((s, i) => `${i ? 'L' : 'M'}${x(i)},${y(s[key])}`).join(' ');
  const area = `${line('conversations')} L${x(series.length - 1)},${h - pad} L${x(0)},${h - pad} Z`;
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Gráfico de conversas e vendas">
    <path d="${area}" fill="rgba(232,38,45,.18)"></path>
    <path d="${line('conversations')}" fill="none" stroke="#ff4d4d" stroke-width="2.5"></path>
    <path d="${line('sales')}" fill="none" stroke="#2ee59d" stroke-width="2.5"></path>
    <text x="${pad}" y="${h - 6}" fill="#b99a9e" font-size="11">${series[0].date.slice(5).split('-').reverse().join('/')}</text>
    <text x="${w - pad - 34}" y="${h - 6}" fill="#b99a9e" font-size="11">${series[series.length - 1].date.slice(5).split('-').reverse().join('/')}</text>
  </svg>
  <p class="sub"><span style="color:#ff4d4d">—</span> conversas &nbsp; <span style="color:#2ee59d">—</span> vendas</p>`;
}

async function viewDashboard() {
  const d = await api('GET', '/api/dashboard');
  if (d.empty) return '<h1>Bem-vindo ao Fluxer</h1><p class="sub">Crie sua empresa para começar.</p>';
  const k = d.kpis;
  return `
    <p class="sub" style="color:var(--green)">● Operação ao vivo · ${esc(d.company.name)}</p>
    <h1>Suas IAs venderam <span class="hl">${brl(k.revenue)}</span> em 14 dias</h1>
    <div class="grid-kpis">
      <div class="card kpi"><small>RECEITA (14 DIAS)</small><strong>${brl(k.revenue)}</strong><span>${k.sales} vendas fechadas</span></div>
      <div class="card kpi"><small>CONVERSAS HOJE</small><strong>${k.conversationsToday}</strong><span>${k.conversationsTotal} nos últimos 14 dias</span></div>
      <div class="card kpi"><small>CONVERSÃO DA IA</small><strong>${String(k.aiConversion).replace('.', ',')}%</strong><span>${k.aiSales} vendas em ${k.aiConversations} conversas</span></div>
      <div class="card kpi"><small>LEADS QUENTES</small><strong>${k.hotLeads}</strong><span>${k.hotWaiting} esperando resposta agora</span></div>
    </div>
    <div class="grid-2">
      <div class="card"><h2>Conversas × vendas</h2><p class="sub">Volume diário atendido pelas IAs e vendas fechadas</p>
        ${chartSvg(d.series)}
        <p class="sub">Funil aberto: <strong>${brl(k.openPipeline)}</strong> em ${k.openDeals} negócios · Ticket médio: <strong>${brl(k.avgTicket)}</strong></p>
      </div>
      <div class="card"><h2>Precisa de você</h2><p class="sub">Alertas da operação</p>
        ${d.alerts.length ? d.alerts.map((a) => `<div class="alert">${esc(a.text)}<br>
          <a href="#" data-goto="${a.type === 'follow-up' ? 'followups' : a.conversationId ? 'inbox' : 'agentes'}">${a.type === 'follow-up' ? 'Abrir fila de follow-ups →' : a.conversationId ? 'Abrir conversa →' : 'Abrir estúdio →'}</a></div>`).join('')
          : '<p class="sub">Nenhum alerta. A operação está redonda.</p>'}
      </div>
    </div>
    <div class="card followup-banner" style="margin-top:14px">
      <div>
        <h2>Follow-ups automáticos</h2>
        <p class="sub" style="margin-bottom:0">${k.followUpsPending
          ? `<strong style="color:var(--red-2)">${k.followUpsPending} conversa(s) parada(s)</strong> — ${k.followUpsWaitingReply} cliente(s) esperando resposta · ${brl(k.followUpValueAtRisk)} em risco no funil. Mensagem de retorno já sugerida para cada uma.`
          : 'Nenhuma conversa parada além do prazo. A fila está limpa.'}</p>
      </div>
      <button class="btn" data-goto="followups">Abrir fila de follow-ups</button>
    </div>
    <div class="card" style="margin-top:14px"><h2>Ranking de agentes</h2>
      <p class="sub">Conversão e receita no histórico de cada IA de produto</p>
      <table><tr><th>Agente</th><th>Produto</th><th>Conversas</th><th>Vendas</th><th>Conversão</th><th>Status</th></tr>
      ${d.ranking.map((a) => `<tr><td><strong>${esc(a.name)}</strong></td><td>${esc(a.product)}</td>
        <td>${a.conversations}</td><td>${a.sales}</td><td>${String(a.conversion).replace('.', ',')}%</td>
        <td><span class="pill ${a.status === 'ativo' ? 'on' : 'off'}">${a.status}</span></td></tr>`).join('')}
      </table>
    </div>`;
}

// ---------- Funil ----------

async function viewFunil() {
  const [stages, deals] = await Promise.all([api('GET', '/api/stages'), api('GET', '/api/deals')]);
  const columns = stages.map((stage) => {
    const items = deals.filter((d) => d.stageId === stage.id);
    const total = items.reduce((s, d) => s + d.value, 0);
    return `<div class="column" data-stage="${stage.id}">
      <h3>${esc(stage.name)}</h3><span class="total">${items.length} negócios · ${brl(total)}</span>
      ${items.map((d) => `<div class="deal" draggable="true" data-deal="${d.id}">
        <strong>${esc(d.title)}</strong>
        <span>${esc(d.contact)} · ${esc(d.channel)} · score ${d.score}</span>
        <span>${d.owner === 'ia' ? `IA ${esc(d.agent)} atendendo` : 'Humano atendendo'}${d.movedByAi ? ' · <span class="pill red">funil vivo</span>' : ''}</span>
        <div class="row"><span class="value">${brl(d.value)}</span>
          <span>
            <button class="btn-ghost" data-move="${d.id}|-1" title="Voltar etapa">←</button>
            <button class="btn-ghost" data-move="${d.id}|1" title="Avançar etapa">→</button>
          </span></div>
      </div>`).join('') || '<p class="sub">Nenhum negócio aqui.</p>'}
    </div>`;
  }).join('');
  setTimeout(() => {
    document.querySelectorAll('[data-move]').forEach((btn) => {
      btn.onclick = async () => {
        const [dealId, dir] = btn.dataset.move.split('|');
        const deal = deals.find((d) => d.id === Number(dealId));
        const idx = stages.findIndex((s) => s.id === deal.stageId);
        const target = stages[idx + Number(dir)];
        if (!target) return;
        await api('POST', `/api/deals/${dealId}/move`, { stageId: target.id });
        render();
      };
    });
    document.querySelectorAll('.deal').forEach((el) => {
      el.ondragstart = (e) => e.dataTransfer.setData('text/plain', el.dataset.deal);
    });
    document.querySelectorAll('.column').forEach((col) => {
      col.ondragover = (e) => e.preventDefault();
      col.ondrop = async (e) => {
        e.preventDefault();
        const dealId = e.dataTransfer.getData('text/plain');
        await api('POST', `/api/deals/${dealId}/move`, { stageId: Number(col.dataset.stage) });
        render();
      };
    });
  });
  return `<h1>Funil de vendas</h1>
    <p class="sub">Arraste os cards ou use as setas. O selo "funil vivo" marca negócios que a IA moveu conforme a conversa.</p>
    <div class="kanban">${columns}</div>`;
}

// ---------- Caixa de entrada ----------

async function viewInbox() {
  const conversations = await api('GET', '/api/conversations');
  if (!state.conversationId && conversations[0]) state.conversationId = conversations[0].id;
  const list = conversations.map((c) => `
    <button class="conv-item ${c.id === state.conversationId ? 'active' : ''}" data-conv="${c.id}">
      <strong>${esc(c.contact)}</strong> ${c.unread ? '<span class="pill red">novo</span>' : ''}
      <span>${esc(c.channel)} · ${c.status === 'ia' ? `IA ${esc(c.agent)}` : c.status} · score ${c.score} · fase ${esc(c.phase)}</span>
      <span>${esc(c.lastMessage ? c.lastMessage.text.slice(0, 70) : '')}</span>
    </button>`).join('') || '<p class="sub">Nenhuma conversa ainda.</p>';

  let chatHtml = '<div class="card"><p class="sub">Selecione uma conversa.</p></div>';
  if (state.conversationId) {
    const conv = await api('GET', `/api/conversations/${state.conversationId}`);
    chatHtml = `<div class="card">
      <h2>${esc(conv.contact)}</h2>
      <p class="sub">${esc(conv.channel)} · ${conv.status === 'ia' ? `IA ${esc(conv.agent)} atendendo` : conv.status === 'humano' ? 'Humano atendendo' : 'Encerrada'} · score ${conv.score} · fase ${esc(conv.phase)}</p>
      <div class="chat">${conv.messages.map((m) =>
        `<div class="msg ${esc(m.from)}">${esc(m.text)}</div>`).join('')}</div>
      <div class="chat-actions">
        <input id="chat-input" placeholder="Escreva como humano ou simule o cliente...">
        <button class="btn-ghost" id="chat-send">Enviar</button>
        <button class="btn" id="chat-ai">IA responder</button>
        <button class="btn-ghost" id="chat-takeover">${conv.status === 'humano' ? 'Devolver para IA' : 'Assumir conversa'}</button>
      </div>
    </div>`;
    setTimeout(() => {
      const input = $('#chat-input');
      $('#chat-send').onclick = async () => {
        if (!input.value.trim()) return;
        await api('POST', `/api/conversations/${conv.id}/messages`, { text: input.value, from: 'humano' });
        render();
      };
      $('#chat-ai').onclick = async () => {
        try {
          await api('POST', `/api/conversations/${conv.id}/ai-reply`, { message: input.value || undefined });
          render();
        } catch (err) { alert(err.message); }
      };
      $('#chat-takeover').onclick = async () => {
        await api('POST', `/api/conversations/${conv.id}/takeover`, {
          owner: conv.status === 'humano' ? 'ia' : 'humano',
        });
        render();
      };
    });
  }
  setTimeout(() => {
    document.querySelectorAll('[data-conv]').forEach((btn) => {
      btn.onclick = () => { state.conversationId = Number(btn.dataset.conv); render(); };
    });
  });
  return `<h1>Caixa de entrada</h1>
    <p class="sub">WhatsApp, Instagram e e-mail na mesma caixa, com transferência IA ↔ humano sem perder o histórico.</p>
    <div class="inbox"><div>${list}</div>${chatHtml}</div>`;
}

// ---------- Follow-ups automáticos ----------

function waitingLabel(hours) {
  if (hours < 24) return `há ${Math.max(1, Math.round(hours))}h`;
  const days = hours / 24;
  return `há ${days.toFixed(1).replace('.', ',')} dia${days >= 2 ? 's' : ''}`;
}

async function viewFollowups() {
  const d = await api('GET', '/api/followups');
  const s = d.summary;
  setTimeout(() => {
    $('#fu-save').onclick = async () => {
      try {
        await api('PUT', '/api/followups/settings', {
          enabled: $('#fu-enabled').checked,
          hours: Number($('#fu-hours').value),
        });
        render();
      } catch (err) { alert(err.message); }
    };
    document.querySelectorAll('[data-fu-send]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.fuSend;
        btn.disabled = true;
        try {
          await api('POST', `/api/followups/${id}/send`, {
            text: $(`#fu-text-${id}`).value,
            from: $(`#fu-from-${id}`).value,
          });
          render();
        } catch (err) { alert(err.message); btn.disabled = false; }
      };
    });
    document.querySelectorAll('[data-fu-snooze]').forEach((btn) => {
      btn.onclick = async () => {
        await api('POST', `/api/followups/${btn.dataset.fuSnooze}/snooze`, { hours: 24 });
        render();
      };
    });
    document.querySelectorAll('[data-fu-open]').forEach((btn) => {
      btn.onclick = () => {
        state.conversationId = Number(btn.dataset.fuOpen);
        state.view = 'inbox';
        render();
      };
    });
  });

  const queue = d.queue.map((q) => `
    <div class="card followup-card">
      <div class="followup-head">
        <div>
          <strong>${esc(q.contact)}</strong>
          <span class="pill ${q.type === 'aguardando-resposta' ? 'red' : 'amber'}">
            ${q.type === 'aguardando-resposta' ? 'ESPERANDO RESPOSTA' : 'CLIENTE SUMIU'}</span>
          <span class="sub" style="display:block;margin:4px 0 0">
            ${esc(q.channel)} · parada ${waitingLabel(q.waitingHours)} · score ${q.score} · fase ${esc(q.phase)}
            ${q.agent ? ` · IA ${esc(q.agent)}${q.agentStatus === 'pausado' ? ' (pausada)' : ''}` : ''}
            ${q.product ? ` · ${esc(q.product)}` : ''}
            ${q.valueAtRisk ? ` · <strong style="color:var(--green)">${brl(q.valueAtRisk)} no funil</strong>` : ''}
          </span>
        </div>
        <button class="btn-ghost" data-fu-open="${q.conversationId}">Abrir conversa</button>
      </div>
      <p class="sub" style="margin:10px 0 6px">Última mensagem (${q.lastFrom === 'cliente' ? 'cliente' : 'nossa'}): “${esc(q.lastMessage.slice(0, 140))}”</p>
      <label>Mensagem de retorno sugerida — edite se quiser</label>
      <textarea id="fu-text-${q.conversationId}" class="followup-text">${esc(q.suggestedMessage)}</textarea>
      <div class="chat-actions">
        <select id="fu-from-${q.conversationId}" aria-label="Enviar como">
          <option value="ia" ${q.agentStatus === 'pausado' ? '' : 'selected'}>Enviar como IA</option>
          <option value="humano" ${q.agentStatus === 'pausado' ? 'selected' : ''}>Enviar como humano</option>
        </select>
        <button class="btn" data-fu-send="${q.conversationId}">Enviar follow-up</button>
        <button class="btn-ghost" data-fu-snooze="${q.conversationId}">Adiar 24h</button>
      </div>
    </div>`).join('');

  return `<h1>Follow-ups automáticos</h1>
    <p class="sub">Conversas paradas há ${d.settings.hours}h ou mais entram nesta fila: cliente esperando
      resposta ou que sumiu depois da oferta. A mensagem sugerida usa só os fatos do produto — revise e envie em um clique.</p>
    <div class="grid-kpis">
      <div class="card kpi"><small>NA FILA AGORA</small><strong>${s.pending}</strong><span>conversas paradas</span></div>
      <div class="card kpi"><small>ESPERANDO RESPOSTA</small><strong>${s.waitingReply}</strong><span>última mensagem do cliente</span></div>
      <div class="card kpi"><small>CLIENTE SUMIU</small><strong>${s.goneQuiet}</strong><span>sem retorno após a oferta</span></div>
      <div class="card kpi"><small>VALOR EM RISCO</small><strong>${brl(s.valueAtRisk)}</strong><span>negócios abertos dessas conversas</span></div>
    </div>
    <div class="card" style="margin-bottom:14px"><h2>Regra do follow-up</h2>
      <div class="form-grid">
        <div class="field"><label><input type="checkbox" id="fu-enabled" ${d.settings.enabled ? 'checked' : ''}>
          Follow-up automático ativado</label></div>
        <div class="field"><label>Entrar na fila após (horas sem movimento)</label>
          <input id="fu-hours" type="number" min="1" max="168" value="${d.settings.hours}"></div>
      </div>
      <div class="chat-actions"><button class="btn" id="fu-save">Salvar regra</button></div>
      ${d.settings.enabled ? '' : '<p class="sub" style="margin-top:10px">A regra está desligada: nenhuma conversa entra na fila.</p>'}
    </div>
    ${queue || '<div class="card"><h2>Fila limpa</h2><p class="sub">Nenhuma conversa parada além do prazo. Quando um cliente ficar sem resposta ou sumir após a oferta, ele aparece aqui com a mensagem pronta.</p></div>'}
    ${d.history && d.history.length ? `<div class="card" style="margin-top:14px"><h2>Follow-ups enviados</h2>
      ${d.history.map((h) => `<div class="list-item"><div><strong>${esc(h.contact)}</strong>
        <span>${h.type === 'aguardando-resposta' ? 'Resposta atrasada' : 'Recuperação'} · enviado como ${esc(h.from)} · ${esc(String(h.sentAt).slice(0, 16).replace('T', ' '))}</span>
        <span>“${esc(h.text.slice(0, 120))}”</span></div></div>`).join('')}
    </div>` : ''}`;
}

// ---------- Estúdio de Agentes ----------

const PROMPT_PARTS = [
  ['papel', '1. Papel — quem a IA é'],
  ['objetivo', '2. Objetivo único'],
  ['fatos', '3. Contexto e fatos do produto'],
  ['regras', '4. Regras e limites'],
  ['fluxo', '5. Fluxo da conversa'],
  ['exemplos', '6. Exemplos bons e ruins'],
  ['formato', '7. Formato de saída'],
  ['humano', '8. Passagem para humano'],
];

async function viewAgentes() {
  const [agents, products] = await Promise.all([api('GET', '/api/agents'), api('GET', '/api/products')]);
  if (!state.agentId && agents[0]) state.agentId = agents[0].id;
  const agent = agents.find((a) => a.id === state.agentId);
  const versions = agent ? await api('GET', `/api/agents/${agent.id}/versions`) : [];

  const list = agents.map((a) => `
    <div class="list-item">
      <div><strong>${esc(a.name)}</strong> <span class="pill ${a.status === 'ativo' ? 'on' : 'off'}">${a.status}</span>
        <span>${esc(a.product)} · conversão ${String(a.conversion).replace('.', ',')}% · prompt v${a.version}</span></div>
      <button class="btn-ghost" data-agent="${a.id}">Abrir</button>
    </div>`).join('') || '<p class="sub">Nenhum agente ainda.</p>';

  const editor = agent ? `
    <div class="card" style="margin-top:14px">
      <h2>Agente ${esc(agent.name)} — prompt v${agent.version}</h2>
      <p class="sub">Editar o prompt cria uma nova versão. Compare a conversão de cada versão no histórico (teste A/B).</p>
      <div class="form-grid">
        ${PROMPT_PARTS.map(([key, label]) => `
          <div class="field"><label>${label}</label>
            <textarea id="prompt-${key}">${esc(agent.prompt[key] || '')}</textarea></div>`).join('')}
      </div>
      <div class="chat-actions">
        <button class="btn" id="agent-save">Salvar nova versão</button>
        <button class="btn-ghost" id="agent-toggle">${agent.status === 'ativo' ? 'Pausar agente' : 'Reativar agente'}</button>
      </div>
      <h2 style="margin-top:22px">Simulador de conversa</h2>
      <p class="sub">Teste o agente antes de publicar: mande uma mensagem como cliente.</p>
      <div class="chat" id="sim-chat"></div>
      <div class="chat-actions">
        <input id="sim-input" placeholder="Ex.: achei caro, tem desconto?">
        <button class="btn" id="sim-send">Testar</button>
      </div>
      <h2 style="margin-top:22px">Histórico de versões</h2>
      <table><tr><th>Versão</th><th>Nota</th><th>Conversão</th><th>Data</th></tr>
      ${versions.map((v) => `<tr><td>v${v.version}</td><td>${esc(v.note)}</td>
        <td>${String(v.conversion).replace('.', ',')}%</td><td>${esc(v.createdAt.slice(0, 10))}</td></tr>`).join('')}
      </table>
    </div>` : '';

  setTimeout(() => {
    document.querySelectorAll('[data-agent]').forEach((btn) => {
      btn.onclick = () => { state.agentId = Number(btn.dataset.agent); render(); };
    });
    $('#new-agent-btn').onclick = async () => {
      const name = $('#new-agent-name').value.trim();
      if (!name) return alert('Informe o nome do agente.');
      const created = await api('POST', '/api/agents', {
        name, productId: Number($('#new-agent-product').value),
      });
      state.agentId = created.id;
      render();
    };
    if (!agent) return;
    $('#agent-save').onclick = async () => {
      const prompt = {};
      for (const [key] of PROMPT_PARTS) prompt[key] = $(`#prompt-${key}`).value;
      await api('PUT', `/api/agents/${agent.id}`, { prompt, note: 'Edição pelo Estúdio' });
      render();
    };
    $('#agent-toggle').onclick = async () => {
      await api('PUT', `/api/agents/${agent.id}`, {
        status: agent.status === 'ativo' ? 'pausado' : 'ativo',
      });
      render();
    };
    $('#sim-send').onclick = async () => {
      const input = $('#sim-input');
      if (!input.value.trim()) return;
      const chat = $('#sim-chat');
      chat.innerHTML += `<div class="msg cliente">${esc(input.value)}</div>`;
      const res = await api('POST', `/api/agents/${agent.id}/simulate`, { message: input.value });
      chat.innerHTML += `<div class="msg ia">${esc(res.reply)}</div>
        <div class="msg sistema">fase: ${esc(res.phase)} · score ${res.score}</div>`;
      input.value = '';
      chat.scrollTop = chat.scrollHeight;
    };
  });

  return `<h1>Estúdio de Agentes</h1>
    <p class="sub">Uma IA treinável por produto, com prompt estruturado, versionamento e simulador.</p>
    ${list}
    <div class="card" style="margin-top:14px"><h2>Novo agente</h2>
      <div class="form-grid">
        <div class="field"><label>Nome do agente</label><input id="new-agent-name" placeholder="Ex.: Bia"></div>
        <div class="field"><label>Produto</label><select id="new-agent-product">
          ${products.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
        </select></div>
      </div>
      <div class="chat-actions"><button class="btn" id="new-agent-btn">Criar agente</button></div>
    </div>
    ${editor}`;
}

// ---------- Contatos e Produtos ----------

async function viewContatos() {
  const contacts = await api('GET', '/api/contacts');
  setTimeout(() => {
    $('#contact-btn').onclick = async () => {
      const name = $('#contact-name').value.trim();
      if (!name) return alert('Informe o nome.');
      await api('POST', '/api/contacts', {
        name, phone: $('#contact-phone').value, channel: $('#contact-channel').value,
      });
      render();
    };
  });
  return `<h1>Contatos</h1><p class="sub">Leads e clientes com canal, tags e score de intenção.</p>
    <div class="card" style="margin-bottom:14px"><h2>Novo contato</h2>
      <div class="form-grid">
        <div class="field"><label>Nome</label><input id="contact-name"></div>
        <div class="field"><label>Telefone</label><input id="contact-phone" placeholder="+55 48 99999-0000"></div>
        <div class="field"><label>Canal</label><select id="contact-channel">
          <option value="whatsapp">WhatsApp</option><option value="instagram">Instagram</option>
          <option value="email">E-mail</option></select></div>
      </div>
      <div class="chat-actions"><button class="btn" id="contact-btn">Adicionar contato</button></div>
    </div>
    <div class="card"><table><tr><th>Nome</th><th>Telefone</th><th>Canal</th><th>Tags</th><th>Score</th></tr>
    ${contacts.map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td>${esc(c.phone)}</td>
      <td>${esc(c.channel)}</td><td>${(c.tags || []).map((t) => `<span class="pill red">${esc(t)}</span>`).join(' ')}</td>
      <td>${c.score}</td></tr>`).join('')}
    </table></div>`;
}

async function viewProdutos() {
  const products = await api('GET', '/api/products');
  setTimeout(() => {
    $('#product-btn').onclick = async () => {
      const name = $('#product-name').value.trim();
      const price = Number($('#product-price').value);
      if (!name || !price) return alert('Informe nome e preço.');
      await api('POST', '/api/products', {
        name, price, installments: Number($('#product-installments').value || 1),
        coupon: $('#product-coupon').value, freeShipping: $('#product-shipping').checked,
        warrantyDays: Number($('#product-warranty').value || 7),
        description: $('#product-description').value,
      });
      render();
    };
  });
  return `<h1>Produtos</h1>
    <p class="sub">Os fatos cadastrados aqui são o que a IA pode afirmar na conversa: preço, parcelamento, cupom, frete e garantia.</p>
    <div class="card" style="margin-bottom:14px"><h2>Novo produto</h2>
      <div class="form-grid">
        <div class="field"><label>Nome</label><input id="product-name"></div>
        <div class="field"><label>Preço (R$)</label><input id="product-price" type="number" step="0.01"></div>
        <div class="field"><label>Parcelas sem juros</label><input id="product-installments" type="number" value="1"></div>
        <div class="field"><label>Cupom</label><input id="product-coupon"></div>
        <div class="field"><label>Garantia (dias)</label><input id="product-warranty" type="number" value="7"></div>
        <div class="field"><label>Descrição</label><input id="product-description"></div>
        <div class="field"><label><input type="checkbox" id="product-shipping"> Frete grátis</label></div>
      </div>
      <div class="chat-actions"><button class="btn" id="product-btn">Adicionar produto</button></div>
    </div>
    ${products.map((p) => `<div class="list-item"><div><strong>${esc(p.name)}</strong>
      <span>${esc(p.description)}</span>
      <span>${brl(p.price)}${p.installments > 1 ? ` em até ${p.installments}x` : ''}${p.coupon ? ` · cupom ${esc(p.coupon)}` : ''}${p.freeShipping ? ' · frete grátis' : ''} · garantia de ${p.warrantyDays} dias</span></div></div>`).join('')}`;
}

// ---------- Automações ----------

async function viewAutomacoes() {
  const automations = await api('GET', '/api/automations');
  setTimeout(() => {
    document.querySelectorAll('[data-auto]').forEach((input) => {
      input.onchange = async () => {
        await api('POST', `/api/automations/${input.dataset.auto}/toggle`);
        render();
      };
    });
    $('#auto-btn').onclick = async () => {
      const name = $('#auto-name').value.trim();
      const trigger = $('#auto-trigger').value.trim();
      const action = $('#auto-action').value.trim();
      if (!name || !trigger || !action) return alert('Preencha nome, gatilho e ação.');
      await api('POST', '/api/automations', { name, trigger, action });
      render();
    };
  });
  return `<h1>Automações</h1><p class="sub">Regras gatilho → ação para a operação andar sozinha.</p>
    ${automations.map((a) => `<div class="list-item">
      <div><strong>${esc(a.name)}</strong><span>Quando: ${esc(a.trigger)} → ${esc(a.action)}</span></div>
      <label class="switch"><input type="checkbox" data-auto="${a.id}" ${a.active ? 'checked' : ''}><i></i></label>
    </div>`).join('')}
    <div class="card" style="margin-top:14px"><h2>Nova automação</h2>
      <div class="form-grid">
        <div class="field"><label>Nome</label><input id="auto-name"></div>
        <div class="field"><label>Gatilho</label><input id="auto-trigger" placeholder="Ex.: sem resposta há 2 horas"></div>
        <div class="field"><label>Ação</label><input id="auto-action" placeholder="Ex.: avisar humano"></div>
      </div>
      <div class="chat-actions"><button class="btn" id="auto-btn">Criar automação</button></div>
    </div>`;
}

// ---------- Conversão da IA ----------

async function viewConversao() {
  const d = await api('GET', '/api/conversion');
  if (d.empty) return '<h1>Conversão da IA</h1><p class="sub">Sem dados ainda.</p>';
  const max = Math.max(...d.phases.map((p) => p.count), 1);
  return `<h1>Conversão da IA</h1>
    <p class="sub">Onde as conversas morrem, ranking de agentes e custo por venda.
      Custo por mensagem de serviço: ${brl(d.totals.costPerMessage)} · média de ${d.totals.avgMessages} mensagens por conversa.</p>
    <div class="grid-kpis">
      <div class="card kpi"><small>CONVERSAS</small><strong>${d.totals.conversations}</strong><span>no histórico dos agentes</span></div>
      <div class="card kpi"><small>VENDAS DA IA</small><strong>${d.totals.sales}</strong><span>fechadas sem humano</span></div>
      <div class="card kpi"><small>CONVERSÃO</small><strong>${String(d.totals.conversion).replace('.', ',')}%</strong><span>meta: faixa de 60–70%</span></div>
      <div class="card kpi"><small>CUSTO POR VENDA</small><strong>${brl(d.totals.costPerSale)}</strong><span>em mensagens da API oficial</span></div>
    </div>
    <div class="card"><h2>Funil da conversa</h2><p class="sub">Quantas conversas chegam a cada fase</p>
      ${d.phases.map((p) => `<div style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;font-size:14px">
          <span>${esc(p.label)}</span><span>${p.count} · ${String(p.rate).replace('.', ',')}%</span></div>
        <div style="height:14px;background:#2a1115;border-radius:8px;overflow:hidden;margin-top:5px">
          <div style="height:100%;width:${(p.count / max) * 100}%;background:linear-gradient(90deg,#8f0f16,#ff4d4d);border-radius:8px"></div>
        </div></div>`).join('')}
    </div>
    <div class="card" style="margin-top:14px"><h2>Ranking de agentes</h2>
      <table><tr><th>Agente</th><th>Produto</th><th>Conversas</th><th>Vendas</th><th>Conversão</th><th>Custo/venda</th></tr>
      ${d.ranking.map((a) => `<tr><td><strong>${esc(a.name)}</strong></td><td>${esc(a.product)}</td>
        <td>${a.conversations}</td><td>${a.sales}</td>
        <td>${String(a.conversion).replace('.', ',')}%</td><td>${brl(a.costPerSale)}</td></tr>`).join('')}
      </table>
      <div class="chat-actions"><a class="btn-ghost" style="text-decoration:none"
        href="/api/reports/sales.csv?companyId=${state.companyId}">Exportar relatório CSV</a></div>
    </div>`;
}

// ---------- Empresas e equipe ----------

async function viewEmpresas() {
  const users = await api('GET', '/api/users');
  setTimeout(() => {
    $('#user-btn').onclick = async () => {
      const name = $('#user-name').value.trim();
      if (!name) return alert('Informe o nome.');
      await api('POST', '/api/users', {
        name, email: $('#user-email').value, role: $('#user-role').value,
      });
      render();
    };
    document.querySelectorAll('[data-role]').forEach((select) => {
      select.onchange = async () => {
        await api('PUT', `/api/users/${select.dataset.role}`, { role: select.value });
        render();
      };
    });
  });
  const roles = ['dono', 'gerente', 'vendedor', 'atendente'];
  return `<h1>Empresas e equipe</h1>
    <p class="sub">Multi-empresa com papéis e permissões por módulo. Troque de empresa no seletor do topo.</p>
    <div class="card" style="margin-bottom:14px"><h2>Suas empresas</h2>
      ${state.companies.map((c) => `<div class="list-item"><div><strong>${esc(c.name)}</strong>
        <span>${esc(c.niche)}${c.demo ? ' · demonstração' : ''}</span></div></div>`).join('')}
    </div>
    <div class="card"><h2>Equipe da empresa atual</h2>
      <table><tr><th>Nome</th><th>E-mail</th><th>Papel</th></tr>
      ${users.map((u) => `<tr><td><strong>${esc(u.name)}</strong></td><td>${esc(u.email)}</td>
        <td><select data-role="${u.id}">${roles.map((r) =>
          `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td></tr>`).join('')}
      </table>
      <div class="form-grid" style="margin-top:14px">
        <div class="field"><label>Nome</label><input id="user-name"></div>
        <div class="field"><label>E-mail</label><input id="user-email"></div>
        <div class="field"><label>Papel</label><select id="user-role">
          ${roles.map((r) => `<option value="${r}">${r}</option>`).join('')}</select></div>
      </div>
      <div class="chat-actions"><button class="btn" id="user-btn">Adicionar pessoa</button></div>
    </div>`;
}

// ---------- Integrações ----------

async function viewIntegracoes() {
  const d = await api('GET', '/api/integrations');
  setTimeout(() => {
    document.querySelectorAll('[data-integration]').forEach((input) => {
      input.onchange = async () => {
        await api('PUT', `/api/integrations/${input.dataset.integration}`, {
          status: input.checked ? 'conectado' : 'desconectado',
        });
        render();
      };
    });
    $('#api-key-btn').onclick = async () => {
      await api('POST', '/api/api-key/regenerate', {});
      render();
    };
  });
  return `<h1>Integrações</h1>
    <p class="sub">Conecte os canais e ferramentas da operação. Nesta versão, as telas são de configuração:
      a conexão real com cada serviço é feita com as credenciais da sua empresa.</p>
    ${d.integrations.map((i) => `<div class="list-item">
      <div><strong>${esc(i.name)}</strong>
        <span><span class="pill ${i.status === 'conectado' ? 'on' : 'off'}">${esc(i.status)}</span></span></div>
      <label class="switch"><input type="checkbox" data-integration="${i.id}" ${i.status === 'conectado' ? 'checked' : ''}><i></i></label>
    </div>`).join('')}
    <div class="card" style="margin-top:14px"><h2>API pública</h2>
      <p class="sub">Use a chave para conectar outros sistemas (webhooks, automações externas, seu site).</p>
      <p><code style="background:#2a1115;padding:8px 12px;border-radius:8px;display:inline-block">${esc(d.apiKey || '')}</code></p>
      <div class="chat-actions"><button class="btn-ghost" id="api-key-btn">Gerar nova chave</button></div>
    </div>`;
}

// ---------- Planos ----------

async function viewPlanos() {
  const plans = await api('GET', '/api/plans');
  return `<h1>Planos e preços</h1>
    <p class="sub">Preço por plano em real, pensado para o nicho de quem vende pelo WhatsApp — sem cobrança por usuário em dólar.</p>
    <div class="plans">
      ${plans.map((p) => `<div class="card plan ${p.highlight ? 'highlight' : ''}">
        ${p.highlight ? '<span class="pill red">MAIS ESCOLHIDO</span>' : ''}
        <h2 style="margin-top:8px">${esc(p.name)}</h2>
        <p class="sub">${esc(p.for)}</p>
        <div class="price">${brl(p.price)}<small style="font-size:14px;color:var(--muted)">/mês</small></div>
        <ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        <button class="${p.highlight ? 'btn' : 'btn-ghost'}" style="width:100%">Assinar ${esc(p.name)}</button>
      </div>`).join('')}
    </div>`;
}

// ---------- Mais (celular) ----------

function viewMais() {
  const rest = MENU.filter(([key]) => !BOTTOM.some(([b]) => b === key));
  setTimeout(() => {
    document.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.onclick = () => { state.view = btn.dataset.goto; render(); };
    });
  });
  return `<h1>Mais módulos</h1>
    ${rest.map(([key, label]) => `<div class="list-item"><strong>${label}</strong>
      <button class="btn-ghost" data-goto="${key}">Abrir</button></div>`).join('')}`;
}

const VIEWS = {
  dashboard: viewDashboard, funil: viewFunil, inbox: viewInbox, followups: viewFollowups,
  agentes: viewAgentes,
  contatos: viewContatos, produtos: viewProdutos, automacoes: viewAutomacoes,
  conversao: viewConversao, empresas: viewEmpresas, integracoes: viewIntegracoes,
  planos: viewPlanos, mais: viewMais,
};

async function render() {
  renderMenu();
  const view = VIEWS[state.view] || viewDashboard;
  try {
    $('#view').innerHTML = await view();
    document.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.onclick = (e) => { e.preventDefault(); state.view = btn.dataset.goto; render(); };
    });
  } catch (err) {
    $('#view').innerHTML = `<div class="card"><h2>Ops</h2><p class="sub">${esc(err.message)}</p></div>`;
  }
}

(async () => {
  await loadCompanies();
  render();
})();
