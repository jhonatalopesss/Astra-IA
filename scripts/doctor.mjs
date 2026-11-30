// Verifica se o computador tem o necessário. Uso: node scripts/doctor.mjs [--build]
import { execSync } from "node:child_process";
import fs from "node:fs";

export function check({ build = false } = {}) {
  const errors = [], warns = [];
  const nodeMajor = +process.versions.node.split(".")[0];
  if (nodeMajor < 22) errors.push(`Node ${process.versions.node} é antigo. Instale o Node 22 ou mais novo (https://nodejs.org).`);

  if (build) {
    let javaOut = "";
    try { javaOut = execSync("java -version 2>&1", { encoding: "utf8" }); } catch {}
    const m = javaOut.match(/version "(\d+)/);
    if (!m) errors.push("Java (JDK) não encontrado. Instale o JDK 21 ou aponte JAVA_HOME para a pasta 'jbr' do Android Studio.");
    else if (+m[1] < 21) errors.push(`Java ${m[1]} encontrado, mas é preciso JDK 21 ou mais novo (use o JDK do Android Studio).`);

    const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    const lp = "android/local.properties";
    const hasLocal = fs.existsSync(lp) && /sdk\.dir\s*=/.test(fs.readFileSync(lp, "utf8"));
    if (!hasLocal && !(sdk && fs.existsSync(sdk)))
      errors.push("Android SDK não encontrado. Instale pelo Android Studio e defina ANDROID_HOME (ou abra o projeto uma vez no Android Studio, que cria android/local.properties).");
    if (!fs.existsSync("android")) errors.push("Pasta android/ não existe. Rode primeiro: npm run android:setup");
  }
  return { errors, warns };
}

export function report(opts) {
  const { errors } = check(opts);
  errors.forEach((e) => console.error("✗ " + e));
  if (errors.length) process.exit(1);
  console.log("✓ Ambiente OK");
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("doctor.mjs")) report({ build: process.argv.includes("--build") });
