// Copia public/ para www/ e grava a URL do servidor (backend) dentro do app.
import { cpSync, rmSync, writeFileSync } from "node:fs";

const url = (process.env.ASTRA_API_URL || "").trim().replace(/\/+$/, "");
if (!/^https:\/\/[^/]+/.test(url)) {
  console.error("\nDefina ASTRA_API_URL no arquivo .env com a URL HTTPS do seu servidor.\nEx.: ASTRA_API_URL=https://astra-ai.onrender.com\n");
  process.exit(1);
}
rmSync("www", { recursive: true, force: true });
cpSync("public", "www", { recursive: true });
writeFileSync("www/config.js", `window.ASTRA_API_BASE = ${JSON.stringify(url)};\n`);
console.log("www/ pronto. API:", url);
