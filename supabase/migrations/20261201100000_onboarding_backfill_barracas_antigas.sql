-- Backfill único e idempotente: barracas criadas depois de 20261020100000 pelo fluxo antigo (SelecionarBarraca)
-- ficaram com onboarding_concluido_em NULL e etapa 0, porque criar_barraca nunca preenche isso. Com o assistente
-- ligado por padrão, a trava as mandaria para /configurar. Barraca criada pelo assistente nasce com etapa 0 e só
-- sobe para >= 3 quando o passo 3 é salvo, logo depois; a janela de 1 hora evita engolir uma barraca em criação agora.
-- Aditivo: só preenche NULL, nunca sobrescreve. Aplicar ANTES do deploy do app.
update public.barracas
   set onboarding_concluido_em = criada_em
 where onboarding_concluido_em is null
   and onboarding_etapa = 0
   and criada_em < now() - interval '1 hour';
