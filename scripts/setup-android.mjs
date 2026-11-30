// Configuração única: instala o Capacitor, cria o projeto Android, gera ícones/splash e prepara a assinatura.
import { execSync } from "node:child_process";
import fs from "node:fs";
import { report } from "./doctor.mjs";
import { patchGradle } from "./patch-gradle.mjs";

const run = (c) => { console.log("\n> " + c); execSync(c, { stdio: "inherit" }); };

report({ build: false });
if (!/^https:\/\//.test(process.env.ASTRA_API_URL || "")) {
  console.error("✗ Defina ASTRA_API_URL no .env (URL HTTPS do seu servidor) antes de continuar.");
  process.exit(1);
}

// Tudo como devDependency: o servidor publicado (npm install em produção) não baixa nada do Android.
run("npm install -D @capacitor/core@8 @capacitor/cli@8 @capacitor/android@8 @capacitor/splash-screen@8 @capacitor/status-bar@8 @capacitor/app@8 @capacitor/assets");
run("npm run web:build");
if (!fs.existsSync("android")) run("npx cap add android");
run("npx capacitor-assets generate --android");
run("npx cap sync android");

const f = "android/app/build.gradle";
const r = patchGradle(fs.readFileSync(f, "utf8"));
if (r.status === "patched") fs.writeFileSync(f, r.text);
if (r.status === "failed") console.warn("\nAviso: não consegui ajustar android/app/build.gradle. Assine pelo Android Studio (Build > Generate Signed Bundle / APK).");

console.log("\n✓ Projeto Android criado. Próximo passo: npm run android:apk");
