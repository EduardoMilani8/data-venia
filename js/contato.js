// Canal de correção: o único lugar do código com o e-mail.
// Enquanto estiver vazio, o site não mostra nenhum convite para escrever (nem na ficha, nem no Sobre).
// Para ligar: ponha o endereço aqui, commit e push.
export const EMAIL_CORRECOES = "";

// mailto com assunto e corpo prontos: quem escreve só marca o que está errado e explica.
// O código da loja e o CNPJ vão junto para achar a ficha sem perguntar de volta.
export function linkCorrecao(emp) {
  if (!EMAIL_CORRECOES) return null;
  const assunto = `Correção: ${emp.nome}`;
  const corpo = [
    `Loja no mapa: ${emp.nome}`,
    `CNPJ mostrado: ${emp.cnpj}`,
    `Código da loja: ${emp.id}`,
    "",
    "O que está errado (marque com X):",
    "( ) Esta loja não é desta empresa",
    "( ) Um processo da lista não é desta empresa",
    "( ) A loja fechou ou mudou de lugar",
    "( ) Outro",
    "",
    "Conte um pouco mais:",
    "",
  ].join("\n");
  return `mailto:${EMAIL_CORRECOES}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
}
