# 🔴 Fluxer — CRM de vendas com IA

CRM profissional para empresas que vendem pelo **WhatsApp**, com o coração no lugar certo: **agentes de IA de venda treináveis por produto**.

A maioria dos CRMs trata a IA como assistente do vendedor. O Fluxer coloca a IA vendedora no centro: cada produto tem seu agente, com prompt estruturado, versionamento, simulador de conversa e painel de conversão mostrando onde as conversas morrem.

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=flat&logo=express&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat&logo=postgresql&logoColor=white)
![Testes](https://img.shields.io/badge/testes-19%20passando-brightgreen?style=flat)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat&logo=docker&logoColor=white)

## O que tem

- **Dashboard** — receita, conversas do dia, conversão da IA, leads quentes, gráfico conversas × vendas, alertas da operação e ranking de agentes.
- **Funil de vendas visual** — kanban arrastável com etapas, score de intenção e selo de "funil vivo" nos negócios que a IA moveu conforme a conversa.
- **Caixa de entrada unificada** — WhatsApp, Instagram e e-mail na mesma caixa, com transferência IA ↔ humano sem perder o histórico e a IA respondendo com os fatos do produto.
- **Follow-up automático** — conversa parada há X horas (prazo configurável por empresa) entra numa fila priorizada: cliente esperando resposta primeiro, depois quem sumiu após a oferta, com score, tempo de espera, valor em risco no funil e mensagem de retorno já sugerida com os fatos do produto. Enviar (como IA ou humano) ou adiar por 24h em um clique, com histórico dos follow-ups enviados e alerta no dashboard.
- **Estúdio de Agentes** — uma IA por produto, prompt estruturado em 8 partes (papel, objetivo, fatos, regras, fluxo, exemplos, formato e passagem para humano), histórico de versões para teste A/B e simulador de conversa para testar antes de publicar.
- **Contatos e produtos** — leads com canal, tags e score; catálogo com preço, parcelamento, cupom, frete e garantia (os fatos que a IA pode afirmar).
- **Automações** — regras gatilho → ação (lead quente sem resposta, pagamento aprovado, recuperar carrinho...), com ligar/desligar.
- **Painel de conversão da IA** — funil da conversa (abertura → necessidade → oferta → objeção → fechamento), ranking de agentes e custo por venda em mensagens da API oficial.
- **Multi-empresa e permissões** — várias empresas no mesmo sistema, usuários com papéis (dono, gerente, vendedor, atendente) e permissão por módulo, com isolamento total entre empresas.
- **Integrações** — telas de configuração para WhatsApp API oficial, Instagram, e-mail, Pix, webhooks, Zapier/Make, checkout e chave de API pública.
- **Planos por nicho** — Essencial R$ 149, Profissional R$ 349 e Escala R$ 799/mês: preço por plano em real, sem cobrança por usuário em dólar.
- **Relatórios** — exportação CSV de conversas, vendas e receita por dia.

Com a demonstração gravada (`npm run seed` ou `FLUXER_SEED_DEMO=1`), o sistema abre com uma **operação fictícia** (duas empresas marcadas DEMONSTRAÇÃO: beleza e infoprodutos) para apresentar o CRM funcionando. O botão **"Começar do zero"** apaga a demonstração e cria a sua empresa.

## Como rodar

> Não há demo pública no GitHub Pages: o Fluxer precisa do servidor e do banco rodando. O caminho mais curto para ver funcionando é o Docker abaixo, que já sobe com a demonstração fictícia.

O jeito mais simples é com Docker (sobe o PostgreSQL e a API juntos, já com a demonstração):

```bash
docker compose up --build
```

Abra http://localhost:3000 no navegador.

Sem Docker, requer Node.js 18 ou superior e um PostgreSQL acessível:

```bash
cp .env.example .env   # ajuste a DATABASE_URL
npm install
npx prisma migrate deploy
npm run seed           # opcional: grava a demonstração fictícia
npm run build
npm start
```

Para desenvolvimento, com recarregamento automático:

```bash
npm run dev
```

Para rodar os testes automatizados (19 testes da API, em SQLite temporário, sem precisar de PostgreSQL):

```bash
npm test
```

## Roteiro rápido para conhecer

1. Suba com `docker compose up --build` e abra http://localhost:3000 — a demonstração fictícia já vem gravada.
2. No **Estúdio de Agentes**, abra um agente, veja o prompt em 8 partes e teste no simulador de conversa.
3. Na **Caixa de entrada**, transfira uma conversa da IA para humano e de volta, sem perder o histórico.
4. No **Painel de conversão**, veja em qual etapa as conversas param — é ali que o prompt é ajustado.

## Arquitetura

- **`src/app.ts`** — API REST em TypeScript + Express: empresas, dashboard, produtos, agentes (com versionamento de prompt), contatos, conversas, follow-ups, funil, automações, conversão, usuários/permissões, integrações, planos e relatórios.
- **`src/ai.ts`** — resposta simulada da IA por regras + mensagem sugerida de follow-up, usando só os fatos cadastrados no produto.
- **`src/seed-data.ts`** — gera a demonstração fictícia (beleza + infoprodutos).
- **`src/db.ts`** — contrato tipado do banco; em produção quem cumpre é o PrismaClient do PostgreSQL, nos testes o cliente SQLite.
- **`prisma/schema.prisma`** — modelos do PostgreSQL (empresas, usuários, produtos, agentes, versões, contatos, conversas, mensagens, etapas, negócios, automações, integrações, métricas diárias e follow-ups), com migration inicial em `prisma/migrations/`.
- **`public/`** — painel web em página única (HTML, CSS e JavaScript puro), tema vermelho e preto, responsivo: menu lateral no computador e navegação inferior no celular.
- **`test/server.test.ts`** — testes com o test runner do próprio Node (`node:test`), subindo a API numa porta livre com banco SQLite temporário.

A resposta da IA nesta versão é gerada por **regras usando os fatos cadastrados no produto** (preço, parcelamento, cupom, frete, garantia) — o mesmo princípio do prompt bem feito: a IA só afirma o que está no cadastro. Em produção, esse ponto é onde entra a chamada ao modelo de IA, com o prompt treinado no Estúdio de Agentes.

## Limites honestos desta versão

- As telas de **integrações são de configuração**: conectar de verdade no WhatsApp API oficial, Instagram e pagamentos exige as credenciais da empresa em cada serviço.
- A **resposta da IA é uma simulação por regras**, não um modelo de linguagem — ela demonstra o fluxo (intenção, fase da conversa, score) sem custo de API.
- Autenticação de usuários é simplificada (papéis e permissões por módulo já funcionam na API; login com senha é o próximo passo).

---

Feito por **Willian Muller** ([@WillMuller](https://github.com/WillMuller)) — desenvolvedor FullStack, IAs de vendas e automação. Palhoça, SC.
