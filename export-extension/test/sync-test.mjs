// Prüft, dass die eigenständige Export-Erweiterung dieselben Seitenfunktionen
// benutzt wie das Control Panel. Start: node export-extension/test/sync-test.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
let failures = 0;
for (const file of ["page-actions.js", "export.js"]) {
  const main = fs.readFileSync(path.join(ROOT, "extension", file));
  const copy = fs.readFileSync(path.join(ROOT, "export-extension", file));
  const same = main.equals(copy);
  if (!same) failures++;
  console.log(`${same ? "OK  " : "FEHL"} ${file} ${same ? "identisch" : "weicht ab: extension/" + file + " nach export-extension/ kopieren"}`);
}
console.log(failures ? `${failures} Prüfung(en) fehlgeschlagen.` : "ALLES GRÜN.");
process.exit(failures ? 1 : 0);
