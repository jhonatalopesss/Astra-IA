# ASTRA AI: gerar o APK e o AAB (passo a passo)

Faça as etapas **na ordem**. Cada etapa termina com uma verificação. Se ela falhar, não avance.

## Etapa 1. Instalar as ferramentas (uma vez)

1. **Node.js 22 ou mais novo**: https://nodejs.org (versão LTS). Verifique: `node -v` mostra `v22...` ou maior.
2. **Android Studio** (versão 2025.2.1 ou mais nova): https://developer.android.com/studio. Abra uma vez e conclua o assistente inicial.
3. No Android Studio: **More Actions > SDK Manager** (ou *Settings > Languages & Frameworks > Android SDK*).
   - Aba **SDK Platforms**: marque a versão mais recente do Android (API 36 ou a mais alta listada).
   - Aba **SDK Tools**: marque *Android SDK Build-Tools*, *Android SDK Platform-Tools* e *Android SDK Command-line Tools*. Clique **Apply**.
   - Anote o caminho em **Android SDK Location**.
4. **Defina `ANDROID_HOME`** com esse caminho.
   - Windows (PowerShell): `setx ANDROID_HOME "C:\Users\SEU_USUARIO\AppData\Local\Android\Sdk"`
   - Mac: `echo 'export ANDROID_HOME=$HOME/Library/Android/sdk' >> ~/.zshrc`
   - Linux: `echo 'export ANDROID_HOME=$HOME/Android/Sdk' >> ~/.bashrc`
   - Feche e abra o terminal de novo.
5. **Java 21**: o Android Studio já traz um (pasta `jbr`). Se o terminal não achar o Java, defina `JAVA_HOME` para `.../Android Studio/jbr` (Windows: `C:\Program Files\Android\Android Studio\jbr`; Mac: `/Applications/Android Studio.app/Contents/jbr/Contents/Home`).

✔ Verificação: `java -version` mostra 21 ou mais, e `echo $ANDROID_HOME` (Windows: `echo %ANDROID_HOME%`) mostra o caminho.

## Etapa 2. Publicar o servidor (backend) com HTTPS

O app não guarda a chave da IA: ele chama o seu servidor. Sem isso o chat não funciona no celular.

1. Crie um repositório no GitHub e envie esta pasta (o `.gitignore` já protege `.env` e chaves).
2. No https://render.com: **New > Web Service**, escolha o repositório.
3. Preencha: Runtime **Node**, Build Command `npm install`, Start Command `npm start`.
4. Em **Environment**, crie `ANTHROPIC_API_KEY` com a sua chave (console.anthropic.com).
5. Publique e copie a URL, por exemplo `https://astra-ai.onrender.com`.

✔ Verificação: abra `SUA_URL/api/health` no navegador. Deve aparecer `{"ok":true,"configured":true}`. Abra também `SUA_URL` e converse com a IA.

Obs.: no plano gratuito do Render o servidor "dorme" e a primeira mensagem pode demorar cerca de um minuto.

## Etapa 3. Configurar o projeto

1. Abra o terminal **dentro da pasta `astra-ai`**.
2. Copie o modelo: `cp .env.example .env` (Windows: `copy .env.example .env`).
3. Edite o `.env` e preencha `ASTRA_API_URL=` com a URL da etapa 2 (HTTPS, sem `/` no final). A chave `ANTHROPIC_API_KEY` só é necessária no `.env` se você rodar o servidor no seu PC.

## Etapa 4. Criar o projeto Android (uma vez)

```bash
npm install
npm run android:setup
```
O script confere o ambiente, instala o Capacitor 8, cria a pasta `android/`, gera ícones e splash a partir de `assets/`, sincroniza a interface e liga a assinatura de release. Leva alguns minutos e precisa de internet.

✔ Verificação: aparece `✓ Projeto Android criado` e existe a pasta `android/`.

## Etapa 5. Gerar o APK de teste

```bash
npm run android:apk
```
Na primeira vez o Gradle baixa dependências (pode levar 5 a 15 minutos).

✔ Verificação: existe `android/app/build/outputs/apk/debug/app-debug.apk`.

**Instalar no celular:** ative *Opções do desenvolvedor > Depuração USB*, conecte o cabo e rode `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` (o `adb` fica em `$ANDROID_HOME/platform-tools`). Ou envie o arquivo para o celular, abra-o e permita *instalar de fontes desconhecidas*.

**Teste ao instalar:** splash aparece, ícone correto, tela cheia, envie uma mensagem e veja a resposta chegando, teste o botão voltar do Android.

## Etapa 6. Criar a chave de assinatura (uma vez)

**Guarde o arquivo e as senhas em mais de um lugar seguro. Sem eles você não atualiza o app na Play Store.**

1. `keytool -genkey -v -keystore android/astra-release.jks -alias astra -keyalg RSA -keysize 2048 -validity 10000`
2. Crie `android/keystore.properties` com:
```
storeFile=astra-release.jks
storePassword=SUA_SENHA
keyAlias=astra
keyPassword=SUA_SENHA
```

## Etapa 7. Gerar o AAB (Play Store) e o APK assinado

Antes do **primeiro** envio, troque `appId` em `capacitor.config.json` (hoje `com.astraai.app`) por um id seu. Ele não muda depois de publicado. Se já criou `android/`, apague a pasta e repita a Etapa 4.

```bash
npm run android:aab           # Play Store
npm run android:release-apk   # APK assinado para distribuir fora da loja
```
✔ Verificação:
- `android/app/build/outputs/bundle/release/app-release.aab`
- `android/app/build/outputs/apk/release/app-release.apk`

Se aparecer `app-release-unsigned`, o `keystore.properties` não foi lido: revise a Etapa 6. Alternativa: `npm run android:open` e **Build > Generate Signed Bundle / APK**.

## Etapa 8. Publicar na Google Play
1. Crie a conta no Google Play Console (taxa única) e um app novo.
2. Envie o `.aab` em *Produção* (ou *Teste interno* para começar).
3. Preencha: política de privacidade (as mensagens vão ao seu servidor e à API de IA), segurança dos dados, classificação de conteúdo e público-alvo. Apps de IA generativa também exigem meio in-app para denunciar respostas problemáticas; confira as regras atuais no Console.
4. Em atualizações, aumente `versionCode` e `versionName` em `android/app/build.gradle` e repita a Etapa 7.

## Atualizar depois
- Mudou a interface (`public/`): `npm run android:sync` e gere o APK/AAB de novo.
- Trocar ícone/splash: edite `scripts/make-icons.py` ou os PNGs de `assets/`, depois `npx capacitor-assets generate --android`.
- Tela cheia total (sem barra de status): `HIDE_STATUS_BAR = true` em `public/app.js`.

## Problemas comuns
- `Android SDK não encontrado`: refaça a Etapa 1, itens 3 e 4.
- `Java ... precisa de JDK 21`: Etapa 1, item 5.
- `Sem conexão com o servidor` no app: confira `ASTRA_API_URL` e rode `npm run android:sync`; o servidor precisa ser HTTPS.
- Chat funciona no navegador mas não no app: confira se o servidor tem a versão com CORS deste projeto (`server.js`).
