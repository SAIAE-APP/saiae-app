# Gerar o .aab (3.3 / versionCode 27) e instalar num celular sem Play Store

Branch: `feat/mesa-a-receber`. Tipos e `npm test` passam (2523 testes). O build assinado precisa do
`.env` de PRODUÇÃO e do keystore, que só existem no PC do João (nunca vão pro git).

## 1. Preparar o PC (uma vez)
- Node 22 (`node -v`), JDK 17 ou 21 (`java -version`), Android Studio (traz o SDK; abrir uma vez e aceitar licenças).
- `ANDROID_HOME` apontando pro SDK (Windows: `%LOCALAPPDATA%\Android\Sdk`) e `platform-tools` no PATH (`adb`).
- Bundletool: baixar `bundletool-all-*.jar` em https://github.com/google/bundletool/releases.
- Celular: Opções do desenvolvedor > Depuração USB ligada; cabo; aceitar a chave RSA no aparelho. `adb devices` deve listá-lo.

## 2. Gerar o .aab
```bash
git clone https://github.com/SAIAE-APP/saiae-app.git && cd saiae-app
git checkout feat/mesa-a-receber
npm ci
# copiar o env de PRODUÇÃO (projeto vimjwzumjggrlvlxdejr) para .env.local
npm run android:sync          # aborta se faltar URL/chave do Supabase
# conferir: dist/assets/index-*.js contém vimjwzumjggrlvlxdejr
cd android && ./gradlew bundleRelease     # Windows: gradlew.bat bundleRelease
```
Saída: `android/app/build/outputs/bundle/release/app-release.aab`. Precisa do `keystore.properties`
(fora do git) com a MESMA chave de upload da Play. `versionCode 27` ainda não foi usado; a Play não aceita repetir.

## 3. Subir na Play
Play Console > Teste fechado > Criar versão > enviar o `.aab`. Validar em Android 7–11 e 12+ antes de liberar.

## 4. Celular que NÃO consegue atualizar pela Play
.aab não instala direto. Duas formas:

**A) Melhor: APK assinado pela própria Play (atualiza por cima, sem perder dados).**
Depois de subir o .aab: Play Console > Qualidade/Pacote do app > Explorador de pacotes do app > versão 27 >
aba Downloads > "APK universal" (ou "APK derivado" do modelo do aparelho). Copiar pro celular e instalar,
ou `adb install -r app.apk`. Mesma assinatura da Play, então substitui o app instalado.

**B) Direto do PC com bundletool (assinado pela chave de upload).**
```bash
java -jar bundletool-all.jar build-apks --bundle=app-release.aab --output=saiae.apks --mode=universal \
  --ks=CAMINHO/keystore.jks --ks-alias=ALIAS --ks-pass=pass:SENHA --key-pass=pass:SENHA
java -jar bundletool-all.jar install-apks --apks=saiae.apks
```
ATENÇÃO: se o celular tem o app da Play (assinado pela chave da Play), a assinatura difere e o Android recusa
(`INSTALL_FAILED_UPDATE_INCOMPATIBLE`). Desinstalar apaga a fila offline de pedidos ainda não sincronizados:
só desinstale com a fila vazia (sem pedidos pendentes) e depois faça login de novo. Prefira a opção A.

## 5. Conferir no aparelho
Versão 3.3 em Ajustes; Cozinha > aba "A receber"; Relatório com o bloco das mesas a receber
(roteiro: `docs/roteiro-mesa-a-receber.md`). Impressão Bluetooth em Android 7–11 e 12+ segue sem validação em aparelho.
