# Gerar o APK pelo celular (GitHub Actions)

Tudo é feito pelo navegador do celular. Se o GitHub mostrar uma versão simplificada, abra o menu do navegador e ative **Site para computador** (Chrome) ou **Solicitar site para desktop** (Safari).

## Antes de começar
O app Android conversa com o seu servidor. Publique o servidor primeiro (Etapa 2 do `ANDROID.md`, no Render) e guarde a URL `https://...`.

## Passo 1. Baixar os dois arquivos deste chat
- `astra-ai.zip` (o projeto completo)
- o texto do `android.yml` (o workflow)

## Passo 2. Criar o repositório
1. Entre em https://github.com (crie a conta se precisar).
2. Toque no **+** (canto superior) > **New repository**.
3. Nome: `astra-ai`. Marque **Add a README file**. Pode ser Private. Toque **Create repository**.

## Passo 3. Enviar o projeto (um único arquivo)
1. No repositório: **Add file > Upload files**.
2. Escolha `astra-ai.zip` no seu celular.
3. Toque **Commit changes**.

(O workflow extrai o .zip sozinho, na primeira execução, e salva os arquivos no repositório.)

## Passo 4. Informar a URL do servidor
1. No repositório: **Settings > Secrets and variables > Actions**.
2. Aba **Variables** > **New repository variable**.
3. Name: `ASTRA_API_URL`. Value: a URL do seu servidor (ex.: `https://astra-ai.onrender.com`, com https e sem `/` no final). **Add variable**.

## Passo 5. Criar o workflow (isso inicia a compilação)
1. Volte à aba **Code** > **Add file > Create new file**.
2. No campo do nome digite exatamente `.github/workflows/android.yml` (ao digitar `/` o GitHub cria as pastas).
3. Cole todo o conteúdo do `android.yml`.
4. **Commit changes**.

## Passo 6. Acompanhar a compilação
1. Abra a aba **Actions** e toque na execução **Gerar APK (ASTRA AI)**.
2. Aguarde de 10 a 25 minutos. Ao terminar aparece um ✔ verde.
3. Se aparecer ✖ vermelho: abra a etapa que falhou, copie a mensagem de erro e me envie.

## Passo 7. Baixar o APK
1. Na página da execução concluída, role até **Artifacts**.
2. Toque em **ASTRA-AI-debug-apk**. Baixa um `.zip` (o GitHub sempre compacta artefatos). Você precisa estar logado.
3. Abra o .zip no app **Arquivos** e extraia. Dentro está o `app-debug.apk`.
4. Toque no APK e permita **instalar apps desconhecidos** para o app que o abriu. Se o Play Protect avisar, toque em **Instalar assim mesmo**.

O APK fica disponível por 30 dias. Para gerar outro: **Actions > Gerar APK (ASTRA AI) > Run workflow**.

## Observações
- Este APK é **debug**: serve para instalar e testar. Para a Play Store é preciso o `.aab` assinado (Etapas 6 e 7 do `ANDROID.md`), que exige computador ou um fluxo extra.
- Só funciona em Android. iPhone não instala APK.
- Se aparecer "app não instalado", desinstale a versão anterior do ASTRA AI e instale de novo.
- Repositório privado usa a cota gratuita de minutos do GitHub (2.000 por mês); cada compilação gasta cerca de 15.
