# ASTRA AI

Chat com IA real (API da Anthropic), com backend Node/Express que protege a chave da API.

## Rodar localmente
```bash
npm install
cp .env.example .env      # coloque sua ANTHROPIC_API_KEY (console.anthropic.com)
npm run dev               # http://localhost:3000
```
Requer Node 22+.

## Publicar (Render, Railway, Fly.io, etc.)
1. Suba esta pasta para um repositório GitHub (o `.env` já está no `.gitignore`).
2. Crie um **Web Service** Node: build `npm install`, start `npm start`.
3. Em *Environment*, defina `ANTHROPIC_API_KEY` (e opcionalmente `MODEL`).
4. Pronto: o HTTPS e o domínio são fornecidos pela plataforma.

## Estrutura
- `server.js`: proxy seguro `/api/chat` com streaming, limite de 20 msgs/min por IP
- `public/`: interface (HTML, CSS, JS puro, sem build)

O histórico fica no `localStorage` do navegador de cada usuário.
