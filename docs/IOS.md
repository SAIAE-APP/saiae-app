# Sai aê no iPhone (build híbrido)

Mesma base de código do Android: o app web (`dist/`) embrulhado pelo Capacitor.
`appId` / Bundle Identifier = `com.aia.mesaagil` (igual ao Android). App no App Store Connect: ID `6822988902`
(o mesmo número está fixo em `.github/workflows/ios-testflight.yml`).

Versão atual do projeto: **3.2** (`MARKETING_VERSION`), alinhada com o Android 3.2 (`versionCode 26`). O número de
build (`CURRENT_PROJECT_VERSION`) do arquivo é só o ponto de partida: o workflow usa o número da execução, e quem
compila à mão sobe a cada envio. A Apple recusa um build com número igual ou menor que o último enviado da mesma versão.

## O que quem for gerar o arquivo precisa receber

| Item | Quem entrega | Para quê |
| --- | --- | --- |
| Acesso de escrita ao repositório `SAIAE-APP/saiae-app` | João | Rodar o workflow ou clonar o código (branch `main`) |
| URL e chave anônima do Supabase de **produção** (projeto `vimjwzumjggrlvlxdejr`) | João, em canal privado, nunca no git | O Vite grava os dois dentro do app. Sem eles o app abre em tela branca. Use os mesmos do `.aab` Android |
| Conta Apple Developer paga, com o app "Sai aê" já criado no App Store Connect | João | Assinar e enviar ao TestFlight |
| Caminho A: Team ID, chave de API do App Store Connect (`.p8`, Key ID e Issuer ID, papel App Manager ou Admin) | João | Assinatura automática e envio sem Mac |
| Conta de demonstração com assinatura **ativa** (e-mail e senha) | João | Campo "App Review Information" da revisão da Apple. O app no iPhone não cria conta nem vende plano, então o revisor precisa entrar com uma conta pronta |

## Caminho A: pelo GitHub, sem Mac (recomendado)

O workflow `iOS → TestFlight` (`.github/workflows/ios-testflight.yml`) usa um Mac do GitHub (`macos-26`, Xcode 26),
compila, assina e envia o build ao App Store Connect. Só roda quando alguém dispara à mão.

1. Quem administra o repositório cadastra os segredos em Settings > Secrets and variables > Actions:
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (produção), `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID` e `ASC_KEY_P8`
   (conteúdo inteiro do arquivo `AuthKey_XXXX.p8`). Só o administrador enxerga essa tela.
2. Actions > **iOS → TestFlight** > Run workflow, branch `main`. Campo "Versão": `3.2` (vazio usa a do projeto, que também é 3.2).
3. Esperar a execução terminar (até 45 minutos). O build aparece no App Store Connect > TestFlight depois de a Apple processar (alguns minutos).
4. No TestFlight: responder a pergunta de exportação (o app só usa criptografia padrão: `ITSAppUsesNonExemptEncryption = false`),
   preencher "O que testar" (texto abaixo) e liberar para os testadores.

Se a execução falhar:
- `Build BLOQUEADO: VITE_SUPABASE_URL ausente`: faltam os segredos do passo 1.
- `ASC_KEY_P8 não é uma chave .p8 válida`: colar de novo o conteúdo inteiro do `.p8`.
- Erro 90725 no envio: a Apple exige o SDK mais novo; o workflow já usa o Mac mais novo do GitHub, então só mudar o `runs-on` se a Apple subir a exigência de novo.
- Limite de certificados da conta Apple: o workflow já revoga os que ele mesmo cria (`scripts/certificados-asc.mjs`), mas
  certificados antigos criados à mão podem precisar ser removidos em developer.apple.com.

## Screenshots da App Store

O app atende iPhone e iPad (`TARGETED_DEVICE_FAMILY = "1,2"`), então a página da versão pede os dois tamanhos.
A Apple reduz sozinha para os aparelhos menores.

| Aparelho | Tamanho (px) | Quantos |
| --- | --- | --- |
| iPhone 6,9" | 1320 x 2868 (retrato) | até 10 (os da 3.2 são 8) |
| iPad 13" | 2064 x 2752 (retrato) | até 10 (os da 3.2 são 6) |

PNG sem transparência. Não pode aparecer aparelho de outra marca (diretriz 2.3.10) nem tela de compra ou cadastro,
que não existe no app iOS (diretriz 3.1.1). Envio: App Store Connect > app > versão > Pré-visualizações e capturas
de tela, arrastando os arquivos na ordem.

## Caminho B: num Mac com Xcode

Precisa de Mac, Xcode 16 ou mais novo para compilar e a versão que a Apple exigir na data do envio (hoje o SDK do iOS 26,
Xcode 26), Node 24 e a conta Apple já logada no Xcode.

```bash
git clone https://github.com/SAIAE-APP/saiae-app.git && cd saiae-app   # branch main
npm ci                 # instala e aplica os patches
# criar o arquivo .env.local na raiz com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY de PRODUÇÃO (o mesmo do Android)
npm run ios:sync       # confere o env, gera dist/ e copia para o projeto iOS (Swift Package Manager)
npm run ios:open       # abre no Xcode
```

`npm run ios:sync` para com "Build BLOQUEADO" se faltar uma das duas variáveis. Antes de abrir o Xcode, conferir que o app
leva a produção e não o staging:

```bash
grep -l vimjwzumjggrlvlxdejr dist/assets/*.js    # deve listar arquivos
grep -l qzcqwovbbylqxljcrqhk dist/assets/*.js    # não pode listar nenhum
```

No Xcode (scheme `App`):
1. Signing & Capabilities: escolher o Team; deixar "Automatically manage signing"; conferir o Bundle Identifier `com.aia.mesaagil`.
2. General: Version `3.2`; Build: um número maior que o último enviado.
3. Destino "Any iOS Device (arm64)" > Product > Archive > Distribute App > App Store Connect > Upload.
4. Seguir os passos 3 e 4 do Caminho A no App Store Connect.

## O que muda no iPhone
- `viewport-fit=cover` + `env(safe-area-inset-*)` (já usado nas telas) respeitam notch e barra home.
- Diretriz 3.1.1 da Apple (`ehAppIOS`, `src/lib/plataforma.ts`): o app no iPhone só serve quem já tem conta. Somem "Criar conta",
  nova barraca, assistente de configuração, planos, assinatura e avisos de trial. Acesso vencido mostra um aviso neutro
  (`AcessoIndisponivelIOS`), sem preço nem botão de compra.
- Impressora térmica: só Android (Bluetooth SPP). `impressoraSuportada()` já esconde no iOS.
- Biometria usa WebAuthn; dentro do WKWebView pode não estar disponível, e aí o recurso some sozinho.
- Orientação: só retrato no iPhone.
- Permissões declaradas no `Info.plist`: câmera e galeria (foto de item, logo e capa) e biometria.
- Novidades do 2.8 que o iPhone também recebe, por serem do app web: modo direto da Gestão por IA (interruptor por conexão em
  Ajustes > Gestão por IA) e o endereço do conector `https://mcp.saiae.com.br/mcp`.

## O que testar no TestFlight (texto sugerido para o campo "O que testar")
```
Versão 3.2. Entre com uma conta existente e confira:
1. Lançar um pedido, enviar para a cozinha e entregar. Repita no modo avião e depois volte a conexão.
2. Tirar foto e escolher da galeria ao editar um item do cardápio.
3. Teclado não cobre os campos em Confirmar Pedido e no formulário de Entrega.
4. Barra inferior e cabeçalhos corretos no iPhone com notch/Dynamic Island e no iPhone SE.
5. Ajustes > Gestão por IA: criar uma conexão e ver o interruptor "Aplicar direto, sem aprovar aqui" (desligado por padrão).
```

## Pontos a validar em aparelho (nada disso foi testado, o desenvolvimento foi em Windows)
1. O plugin `@devlas/capacitor-thermal-printer` tem Package.swift pra iOS: confirmar que compila.
2. Teclado cobrindo campos nos formulários de Confirmar Pedido e Entrega.
3. Barra inferior e cabeçalhos com notch (iPhone com Dynamic Island e iPhone SE).
4. Toast e rolagem elástica.
5. Retorno ao app depois de conectar o Mercado Pago (OAuth abre o navegador).
