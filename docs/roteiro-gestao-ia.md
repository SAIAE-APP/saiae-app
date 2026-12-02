# Roteiro de teste: Gestão por IA (MCP)

Spec: `docs/superpowers/specs/2026-11-27-mcp-gestao-ia-design.md`. Fazer só no STAGING, com uma barraca de teste.
Nada abaixo foi validado em banco, Storage ou cliente de IA reais.

## 1. Preparação
1. Aplicar as migrations em ordem: `20261127100000`, `20261127110000`, `20261128100000`, `20261129100000`, `20261202100000`.
2. Publicar a function: `supabase functions deploy mcp-saiae --no-verify-jwt`. Ela exige a `20261129100000` já aplicada.
3. Publicar o app.
5. Em Ajustes > Conta > Gestão por IA, criar uma chave (aparece uma vez) e copiar o endereço do conector.

## 2. Conexão
- [ ] ChatGPT: conector personalizado com o endereço e a chave como Bearer. Verificar se aceita token fixo; se não aceitar, o plano B é OAuth (não implementado).
- [ ] Claude: mesmo teste.
- [ ] A lista de ferramentas aparece e as de escrita pedem aprovação do cliente de IA.

- [ ] Pelo assistente de configuração: conta nova chega em "Conecte sua IA" depois da tela final, cria a chave, copia endereço e chave e a conexão "Onboarding" aparece em Ajustes > Gestão por IA. "Pular, conecto depois" não cria nada. Roteiro completo na seção 11 de `docs/onboarding-roteiro-e2e.md`.
- [ ] Conferir que o endereço mostrado no assistente é o mesmo da tela de Ajustes e é `https://mcp.saiae.com.br/mcp` em produção (no staging aparece o do Supabase, porque o repasse do domínio aponta para a produção).
- [ ] Ao adicionar o conector com esse endereço, o ChatGPT/Claude mostram o ícone do Sai aê (o favicon vem de `mcp.saiae.com.br/favicon.ico`).

## 3. Segurança (devem falhar)
- [ ] Chave revogada: 401.
- [ ] Mais de 60 chamadas em 1 minuto: 429.
- [ ] Item de outra barraca: "não encontrado".
- [ ] `definir_foto_item` com `http://`, IP interno, `localhost`, redirect para IP interno e arquivo acima de 5 MB: recusado.
- [ ] Sem a aprovação do dono, aplicar devolve "aguardando aprovação".

## 4. Fluxos (cada um: IA propõe, dono aprova em Ajustes, IA aplica)
- [ ] `alterar_preco_item`: aplicar muda o preço; preço mudado entre proposta e aplicar recusa.
- [ ] `marcar_esgotado` e voltar a vender.
- [ ] `ajustar_estoque`: +5, -2, item sem controle liga o controle.
- [ ] `resumo_vendas_dia`: bate com o Faturamento do dia.
- [ ] `criar_cupom`: nasce pausado; ativar manualmente em Ajustes.
- [ ] `definir_foto_item`: foto aparece no item; a antiga some do Storage.
- [ ] `importar_cardapio_de_foto`: foto de cardápio de papel, conferir a prévia, aprovar, repetir (não duplica).
- [ ] Recusar e deixar vencer (15 min): aplicar responde recusada/expirada.
- [ ] Histórico "Últimas ações da IA" mostra tudo.

## 4b. Modo direto (por chave)
- [ ] Chave nova: o interruptor "Aplicar direto, sem aprovar aqui" vem desligado e a IA continua só propondo.
- [ ] Ligar: o aviso aparece antes; "Cancelar" não liga; "Ligar modo direto" liga e o histórico registra "dono ligou o modo direto".
- [ ] Com a chave direta, pedir uma mudança de preço: a IA mostra a mudança, espera o "sim" no chat e aplica na mesma chamada, sem nada em "Esperando sua aprovação".
- [ ] Repetir para esgotado, estoque, cupom (nasce pausado), foto e cardápio por foto. O histórico mostra "aprovada direto (chave em modo direto)".
- [ ] Desligar: a IA volta a só propor. Revogar a chave: 401.
- [ ] Outra chave da mesma barraca, desligada, continua exigindo a aprovação no app.

## 5. Concorrência (manual)
- [ ] Aplicar a mesma proposta duas vezes ao mesmo tempo: uma aplica, a outra devolve `ja_aplicada`.
- [ ] Revogar a chave durante a aplicação.

## 6. Depois
- Agendar a purga `mcp_auditoria_purgar(90)` (Integrations > Cron ou `pg_cron`).
- Política de Privacidade: citar que a IA externa lê dados da barraca.
- Limites conhecidos: DNS rebinding residual, foto sem redimensionar, sem unicidade de nome em itens (ver spec).
