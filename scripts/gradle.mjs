// Executa o Gradle do projeto Android em qualquer sistema (Windows/Mac/Linux).
import { execSync } from "node:child_process";
import { report } from "./doctor.mjs";

report({ build: true });
const cmd = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
execSync(`${cmd} ${process.argv.slice(2).join(" ")}`, { cwd: "android", stdio: "inherit" });
