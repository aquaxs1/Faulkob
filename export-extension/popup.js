// Faulkob Export – Popup.
// Exportiert die offene Aufgabe mit export.js. Steckt die Übung in Frames einer
// fremden Domain, bietet das Popup an, genau diese Domains freizugeben
// (optionale Berechtigung, jederzeit zurücknehmbar).

const $ = (id) => document.getElementById(id);
let pendingOrigins = [];

function setState(text, tone = "") {
  $("state").textContent = text;
  $("state").dataset.tone = tone;
  $("state").hidden = !text;
}

function showRows(rows) {
  const children = rows.map((row) => {
    const div = document.createElement("div");
    div.className = "row";
    div.dataset.tone = row.tone || "ok";
    const span = document.createElement("span");
    span.textContent = row.label;
    const b = document.createElement("b");
    b.textContent = row.value;
    div.append(span, b);
    return div;
  });
  $("rows").replaceChildren(...children);
  $("report").hidden = !children.length;
}

function showAccess(origins) {
  pendingOrigins = origins;
  $("access").hidden = !origins.length;
  $("origins").replaceChildren(
    ...origins.map((origin) => {
      const li = document.createElement("li");
      li.textContent = origin.replace(/\/\*$/, "");
      return li;
    }),
  );
}

async function showGranted() {
  let origins = [];
  try {
    origins = (await chrome.permissions.getAll())?.origins || [];
  } catch {
    origins = [];
  }
  $("granted").hidden = !origins.length;
  $("granted").textContent = origins.length
    ? `Freigegeben: ${origins.map((origin) => origin.replace(/\/\*$/, "")).join(", ")}`
    : "";
  $("revoke").hidden = !origins.length;
}

async function runExport() {
  const button = $("export");
  button.disabled = true;
  $("grant").disabled = true;
  try {
    const { filename, rows, data } = await window.FaulkobExport.run({ onStep: (text) => setState(text) });
    showRows(rows);
    showAccess(window.FaulkobExport.missingOrigins(data));
    setState(`Gespeichert: Downloads/${filename}`, "ok");
  } catch (error) {
    setState(error.message, "bad");
  } finally {
    button.disabled = false;
    $("grant").disabled = false;
    showGranted();
  }
}

$("export").addEventListener("click", runExport);

$("grant").addEventListener("click", async () => {
  if (!pendingOrigins.length) return;
  let granted = false;
  try {
    granted = await chrome.permissions.request({ origins: pendingOrigins });
  } catch (error) {
    setState(`Freigabe fehlgeschlagen: ${error.message}`, "bad");
    return;
  }
  if (!granted) {
    setState("Freigabe abgelehnt. Ohne sie fehlen die Frames im Export.", "bad");
    return;
  }
  await runExport();
});

$("revoke").addEventListener("click", async () => {
  try {
    const origins = (await chrome.permissions.getAll())?.origins || [];
    if (origins.length) await chrome.permissions.remove({ origins });
    setState("Alle Frame-Freigaben zurückgenommen.", "ok");
  } catch (error) {
    setState(error.message, "bad");
  }
  showGranted();
});

try {
  $("version").textContent = `v${chrome.runtime.getManifest().version}`;
} catch {
  // Prüfstand ohne Manifest
}
showGranted();
