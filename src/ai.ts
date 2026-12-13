// Resposta simulada da IA (regras + fatos do produto) e mensagem sugerida
// de follow-up. Nesta versão a resposta é gerada por regras usando os
// fatos cadastrados no produto — o mesmo princípio do prompt: só afirma
// o que está no cadastro. Em produção, aqui entra a chamada ao modelo
// de IA (Fase 2 do roteiro), com o prompt treinado no Estúdio de Agentes.

import type { AgentRow, ContactRow, ConversationRow, ProductRow } from './types';

export const money = (v: number): string =>
  Number(v || 0).toFixed(2).replace('.', ',');

export interface AiReply {
  text: string;
  phase: string;
  scoreDelta: number;
}

export function aiReply(
  agent: AgentRow | null,
  product: ProductRow | null,
  text: unknown,
): AiReply {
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

// Mensagem sugerida de follow-up: usa só os fatos cadastrados no produto,
// igual à IA. "aguardando-resposta" = última mensagem é do cliente;
// "cliente-sumiu" = última é nossa e o cliente não respondeu à oferta.
export function suggestedFollowUp(
  conversation: ConversationRow,
  contact: ContactRow | null,
  product: ProductRow | null,
  type: string,
): string {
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
