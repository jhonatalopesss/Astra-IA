// Liga a assinatura de release ao arquivo android/keystore.properties (se existir).
export function patchGradle(g) {
  if (g.includes("keystore.properties")) return { text: g, status: "already" };
  const load = `def keystoreFile = rootProject.file("keystore.properties")
def keystoreProps = new Properties()
if (keystoreFile.exists()) { keystoreProps.load(new FileInputStream(keystoreFile)) }

`;
  const signing = `android {
    signingConfigs {
        release {
            if (keystoreFile.exists()) {
                storeFile rootProject.file(keystoreProps['storeFile'])
                storePassword keystoreProps['storePassword']
                keyAlias keystoreProps['keyAlias']
                keyPassword keystoreProps['keyPassword']
            }
        }
    }`;
  const a = g.replace(/^android \{/m, load + signing);
  const b = a.replace(/(buildTypes \{\s*release \{)/, "$1\n            if (keystoreFile.exists()) { signingConfig signingConfigs.release }");
  if (a === g || b === a) return { text: g, status: "failed" };
  return { text: b, status: "patched" };
}
