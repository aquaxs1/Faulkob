// Faulkob Control Panel – Popup-Logik.
// Analyse, Modell-Start und Eingabe-Planung laufen als Jobs im lokalen Dienst.
// Das Eintragen, das Abgeben und das Öffnen der nächsten Aufgabe passieren im
// Popup, weil nur es Zugriff auf den Tab hat. Für die Automatik muss das Popup
// deshalb offen bleiben; ein fertiger Plan bleibt aber im Dienst erhalten und
// lässt sich später mit „Plan erneut eintragen“ anwenden.

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let config = null;
let status = null;
let pollTimer = null;
let lastStartMessage = "";
let lastRenderedAnalysis = "";
let lastRenderedSolve = "";
let lastPlan = null; // Letzter gültiger Plan, für „Plan erneut eintragen“.
let busyLocal = false; // Eintragen/Abgeben/Automatik läuft gerade im Tab.
let auto = null; // Laufende Automatik: { stop: boolean }.
let autoInfo = "";
let offline = false; // Testmodus: kein lokaler Dienst, nur Platzhalter.
let lastRead = null; // Was beim letzten Lesen der Seite gefunden wurde.

// ---------------------------------------------------------------------------
// Kommunikation mit dem lokalen Dienst
// ---------------------------------------------------------------------------

async function loadConfig() {
  const response = await fetch(chrome.runtime.getURL("config.json"));
  const data = await response.json();
  if (!data?.token) throw new Error("Kein Token in config.json.");
  return { port: Number(data.port) || 8787, token: String(data.token) };
}

async function api(path, { method = "GET", body } = {}) {
  if (!config) throw new Error("Testmodus ohne lokalen Dienst: dafür bitte Setup-Faulkob.bat ausführen.");
  const headers = { "X-Faulkob-Token": config.token };
  if (method !== "GET") headers["Content-Type"] = "application/json";
  const response = await fetch(`http://127.0.0.1:${config.port}${path}`, {
    method,
    headers,
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({ error: "Ungültige Antwort vom lokalen Dienst." }));
  if (!response.ok) throw Object.assign(new Error(data.error || `HTTP ${response.status}`), { status: response.status });
  return data;
}

// ---------------------------------------------------------------------------
// Darstellung
// ---------------------------------------------------------------------------

/** Hinweis unter der Statuskarte. tone: "" (neutral), "warn" oder "bad". */
function setMessage(text, tone = "") {
  const note = $("message");
  const changed = note.textContent !== text || note.dataset.tone !== tone;
  note.firstElementChild.textContent = text;
  note.dataset.tone = tone;
  note.className = `note${tone ? ` ${tone}` : ""}`;
  note.hidden = !text;
  if (changed && text) {
    // Kurz aufblinken lassen, damit neue Meldungen auffallen.
    note.classList.remove("flash");
    void note.offsetWidth;
    note.classList.add("flash");
  }
}

/** Laufende Meldung der Automatik, direkt in der Automatik-Karte. */
function setAutoState(text) {
  autoInfo = text;
  $("auto-state").textContent = text;
  $("auto-state").hidden = !text;
}

function setBusy(button, busy) {
  if (busy) button.dataset.busy = "true";
  else delete button.dataset.busy;
}

function formatBytes(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function formatTime(ms) {
  return new Date(ms).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" });
}

function setKv(id, text, on = false) {
  $(id).textContent = text;
  $(id).classList.toggle("on", on);
}

function paint(s) {
  // Testmodus: ohne lokalen Dienst gibt es nur den Platzhalter-Weg.
  const offlineMode = Boolean(s.offline);
  $("opt-dry").disabled = offlineMode;
  if (offlineMode) $("opt-dry").checked = true;

  const ready = Boolean(s.controller && s.ollama && s.modelReady);
  const startBusy = Boolean(s.start?.busy);
  const analysisRunning = s.analysis?.status === "running";
  const solveRunning = s.solve?.status === "running";
  const total = s.start?.total || 0;

  // Statuszeile
  let state;
  let tone;
  if (offlineMode) {
    state = auto ? "Automatik läuft · Testmodus" : "Testmodus ohne KI";
    tone = auto || busyLocal ? "busy" : "wait";
  } else if (!s.controller) {
    state = s.unauthorized ? "Zugriff verweigert" : "Dienst nicht erreichbar";
    tone = "bad";
  } else if (startBusy) {
    state = s.start.phase === "pulling" ? "Modell wird geladen" : "Starte …";
    tone = "busy";
  } else if (auto) {
    state = "Automatik läuft";
    tone = "busy";
  } else if (solveRunning) {
    state = "Plant Eingabe …";
    tone = "busy";
  } else if (analysisRunning) {
    state = "Analysiert …";
    tone = "busy";
  } else if (!s.ollama) {
    state = "Bereit zum Starten";
    tone = "wait";
  } else if (!s.modelReady) {
    state = "Modell fehlt";
    tone = "wait";
  } else {
    state = "Bereit";
    tone = "ok";
  }
  $("state").textContent = state;
  $("dot").dataset.tone = tone;

  if (offlineMode) {
    $("details").textContent =
      "Kein lokaler Dienst, kein Modell. Lesen, Ausfüllen, Abgeben und Automatik laufen mit Platzhaltern.";
  } else if (!s.controller) {
    $("details").textContent = s.unauthorized
      ? "Das Zugriffstoken passt nicht. Setup erneut ausführen und die Erweiterung in chrome://extensions neu laden."
      : "Setup ausführen oder Windows neu anmelden. Details in %LOCALAPPDATA%\\Faulkob\\server.log.";
  } else if (startBusy && total > 0) {
    const percent = Math.round((s.start.completed / total) * 100);
    $("details").textContent = `${percent} % · ${formatBytes(s.start.completed)} von ${formatBytes(total)}`;
  } else if (ready) {
    $("details").textContent = `${s.model} läuft lokal auf deinem PC.`;
  } else if (!s.ollama) {
    $("details").textContent = "Ollama ist aus. „Starten“ lädt das Modell.";
  } else {
    $("details").textContent = `${s.model} ist noch nicht installiert. „Starten“ lädt es herunter.`;
  }

  // Technische Details
  if (s.controller) {
    setKv("kv-model", s.model);
    setKv("kv-ollama", s.ollama ? (s.managed ? "läuft · von Faulkob" : "läuft") : "aus", s.ollama);
    setKv("kv-installed", s.modelReady ? "ja" : "nein", s.modelReady);
    setKv("kv-loaded", s.modelLoaded ? "geladen" : "frei", s.modelLoaded);
  }

  // Buttons
  const modelBusy = startBusy || analysisRunning || solveRunning;
  const dryRun = $("opt-dry").checked;
  const needsModel = dryRun ? false : !ready || modelBusy;

  $("start").disabled = offlineMode || !s.controller || startBusy || ready;
  setBusy($("start"), startBusy);
  $("stop").disabled = offlineMode || !s.controller || (!s.ollama && !startBusy);
  $("analyze").disabled = offlineMode || !ready || modelBusy || busyLocal;
  setBusy($("analyze"), analysisRunning);
  $("cancel").hidden = !analysisRunning;

  $("solve").disabled = busyLocal || needsModel;
  setBusy($("solve"), (solveRunning && !auto) || (busyLocal && !auto));
  $("solve-cancel").hidden = !solveRunning || Boolean(auto);
  $("submit").disabled = busyLocal;
  $("apply").hidden = !lastPlan || busyLocal;
  $("auto").disabled = busyLocal || needsModel;
  setBusy($("auto"), Boolean(auto));
  $("auto-stop").hidden = !auto;
  $("opt-rounds").disabled = Boolean(auto);
  $("export").disabled = busyLocal;

  // Download-Balken in der Karte
  $("progress").hidden = !startBusy;
  $("progress").classList.toggle("indeterminate", startBusy && total === 0);
  $("bar").style.width = startBusy && total > 0 ? `${Math.min(100, (s.start.completed / total) * 100).toFixed(1)}%` : "";

  // Haarlinie oben: Fortschritt beim Download, Lauflicht sonst
  const topline = $("topline");
  if (startBusy && total > 0) {
    delete topline.dataset.mode;
    topline.style.setProperty("--scroll", (s.start.completed / total).toFixed(4));
  } else if (modelBusy || busyLocal) {
    topline.dataset.mode = "run";
  } else {
    delete topline.dataset.mode;
    topline.style.setProperty("--scroll", "0");
  }

  // Meldungen des Start-Jobs nur anzeigen, wenn sie sich geändert haben,
  // damit sie eigene Meldungen des Popups nicht ständig überschreiben.
  const startMessage = startBusy && total > 0 ? "" : s.start?.message || "";
  if (startMessage && startMessage !== lastStartMessage) {
    setMessage(startMessage, s.start.phase === "error" ? "bad" : "");
  }
  lastStartMessage = startMessage;

  if (s.version) $("version").textContent = `v${s.version}`;
  paintAnalysis(s.analysis);
  paintSolve(s.solve);
}

function paintAnalysis(analysis) {
  if (!analysis) return;
  const key = `${analysis.id}|${analysis.status}|${analysis.answer.length}|${analysis.error || ""}`;
  if (key === lastRenderedAnalysis) return;
  const firstPaint = !lastRenderedAnalysis;
  lastRenderedAnalysis = key;

  $("answer").hidden = false;
  const result = $("result");
  const stickToBottom = result.scrollTop + result.clientHeight >= result.scrollHeight - 20;

  const states = {
    running: ["busy", "entsteht …"],
    done: ["ok", `fertig · ${formatTime(analysis.finishedAt)}`],
    cancelled: ["wait", "abgebrochen"],
    error: ["bad", "fehlgeschlagen"],
  };
  const [tone, label] = states[analysis.status] || ["wait", analysis.status];
  $("result-state").dataset.tone = tone;
  $("result-state").textContent = label;
  $("result-meta").textContent = analysis.title || "Unbenannte Seite";
  result.dataset.running = String(analysis.status === "running");

  if (analysis.answer) {
    window.renderMarkdown(result, analysis.answer);
  } else {
    const p = document.createElement("p");
    p.className = analysis.status === "error" ? "error" : "muted";
    p.textContent =
      analysis.status === "running"
        ? "Faulkob liest die Aufgabe und denkt nach"
        : analysis.status === "error"
          ? analysis.error
          : "Keine Antwort erhalten.";
    result.replaceChildren(p);
  }
  if (analysis.status === "error" && analysis.answer) {
    const p = document.createElement("p");
    p.className = "error";
    p.textContent = analysis.error;
    result.append(p);
  }
  if (analysis.status === "running" && stickToBottom) result.scrollTop = result.scrollHeight;

  $("copy").hidden = !(analysis.status === "done" && analysis.answer);
  if (analysis.status === "done" && !firstPaint) setMessage("Analyse fertig. Bitte Lösung prüfen und selbst übernehmen.");
  if (analysis.status === "error" && !firstPaint) setMessage(analysis.error, "bad");
}

// ---------------------------------------------------------------------------
// Plan-Fenster
// ---------------------------------------------------------------------------

/** rows = [{ label, value, tone }], tone: "ok" | "skip" | "bad" */
function showPlan({ title, tone, state, hint, rows }) {
  $("plan").hidden = false;
  $("plan-meta").textContent = title || "Eingabe";
  $("plan-state").dataset.tone = tone || "wait";
  $("plan-state").textContent = state || "";

  const body = $("plan-body");
  const children = [];
  if (hint) {
    const p = document.createElement("p");
    p.className = tone === "bad" ? "error" : "hint";
    p.textContent = hint;
    children.push(p);
  }
  for (const row of rows || []) {
    const div = document.createElement("div");
    div.className = "row";
    div.dataset.tone = row.tone || "ok";
    const span = document.createElement("span");
    span.textContent = row.label || "Feld";
    const b = document.createElement("b");
    b.textContent = row.value;
    div.append(span, b);
    children.push(div);
  }
  if (!children.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "Nichts eingetragen.";
    children.push(p);
  }
  body.replaceChildren(...children);
}

function paintSolve(solve) {
  if (!solve) return;
  const key = `${solve.id}|${solve.status}|${solve.error || ""}`;
  if (key === lastRenderedSolve) return;
  lastRenderedSolve = key;

  if (solve.status === "done" && solve.plan) {
    lastPlan = solve.plan;
    if (auto) return; // Die Automatik zeigt ihr Ergebnis nach dem Eintragen.
    showPlan({
      title: solve.title || "Eingabe",
      tone: "ok",
      state: `Plan fertig · ${formatTime(solve.finishedAt)}`,
      hint: planHint(solve.plan),
      rows: solve.plan.fills.map((fill) => ({ label: fill.label || fill.ref, value: fill.value, tone: "skip" })),
    });
    return;
  }

  if (solve.status === "running") {
    showPlan({ title: solve.title || "Eingabe", tone: "busy", state: "Plan entsteht …", rows: [] });
  } else if (solve.status === "error") {
    showPlan({ title: solve.title || "Eingabe", tone: "bad", state: "fehlgeschlagen", hint: solve.error, rows: [] });
  } else if (solve.status === "cancelled") {
    showPlan({ title: solve.title || "Eingabe", tone: "wait", state: "abgebrochen", rows: [] });
  }
}

function planHint(plan) {
  const parts = [];
  if (plan.note) parts.push(plan.note);
  if (lastRead) {
    parts.push(
      `Gelesen: ${lastRead.frames} Frame(s), ${lastRead.controls} Bedienelement(e), ${lastRead.chars} Zeichen Text.`,
    );
  }
  if (plan.dropped > 0) parts.push(`${plan.dropped} Vorschläge verworfen, weil die Referenz nicht zur Seite passt.`);
  if (plan.submitLabel) parts.push(`Abgabe laut Plan: „${plan.submitLabel}“.`);
  return parts.join(" ");
}

async function refresh() {
  clearTimeout(pollTimer);
  if (offline) {
    status = { offline: true, controller: false };
    paint(status);
    pollTimer = setTimeout(refresh, busyLocal ? 700 : 3000);
    return;
  }
  try {
    status = await api("/api/status");
  } catch (error) {
    status = { controller: false, unauthorized: error.status === 401 };
  }
  paint(status);
  const busy = status.start?.busy || status.analysis?.status === "running" || status.solve?.status === "running";
  pollTimer = setTimeout(refresh, busy || busyLocal ? 700 : 3000);
}

// ---------------------------------------------------------------------------
// Zugriff auf den aktiven Tab
// ---------------------------------------------------------------------------

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/.test(tab.url || "")) throw new Error("Bitte zuerst eine Übungsseite öffnen.");
  return tab;
}

/** Führt eine Funktion aus page-actions.js in allen Frames des Tabs aus. */
async function injectAll(tabId, func, args, frameIds) {
  const target = frameIds ? { tabId, frameIds } : { tabId, allFrames: true };
  try {
    return await chrome.scripting.executeScript({ target, func, args });
  } catch {
    // Ohne Berechtigung für alle Frames bleibt der Hauptframe.
    return await chrome.scripting.executeScript({ target: { tabId }, func, args });
  }
}

async function readActivePage() {
  const tab = await activeTab();
  const injections = await injectAll(tab.id, window.FaulkobPage.extract, []);
  const frames = injections.map((injection) => injection.result).filter(Boolean);
  const top = frames.find((frame) => frame.isTop) || frames[0];
  if (!top) throw new Error("Seite konnte nicht gelesen werden.");

  const seen = new Set();
  const parts = [];
  const controls = [];
  for (const frame of [top, ...frames.filter((frame) => frame !== top)]) {
    const text = frame.text.trim();
    if (text && !seen.has(text)) {
      seen.add(text);
      parts.push(frame === top ? text : `--- Eingebetteter Bereich ---\n${text}`);
    }
    controls.push(...frame.controls);
  }

  const text = parts.join("\n\n").slice(0, 12000);
  lastRead = { frames: frames.length, controls: controls.length, chars: text.length };
  if (!text.trim()) throw new Error("Kein sichtbarer Seitentext gefunden.");
  return {
    tabId: tab.id,
    title: top.title || tab.title || "",
    url: top.url,
    refBase: top.refBase,
    text,
    controls: controls.slice(0, 120),
  };
}

// ---------------------------------------------------------------------------
// Fingerabdruck: erkennt, ob wirklich eine andere Aufgabe auf dem Schirm ist
// ---------------------------------------------------------------------------

async function fingerprintOf(tabId) {
  const injections = await injectAll(tabId, window.FaulkobPage.fingerprint, []);
  const frames = injections.map((injection) => injection.result).filter(Boolean);
  const top = frames.find((frame) => frame.isTop) || frames[0];
  if (!top) return null;
  if (frames.some((frame) => frame.ready === "loading")) return null;
  // Alle Frames einrechnen: Übungen stecken oft in einem iframe.
  const hash = frames.reduce((value, frame) => (value * 31 + frame.hash) | 0, 7);
  const shape = frames.reduce((value, frame) => (value * 31 + frame.shape) | 0, 7);
  const fields = frames.reduce((count, frame) => count + frame.fields, 0);
  return { url: top.url, title: top.title, hash, shape, fields };
}

/** Gleiche Aufgabe: gleicher Aufgabentext, gleiche Feldform, gleiche Adresse. */
const sameFingerprint = (a, b) =>
  Boolean(a && b && a.hash === b.hash && a.shape === b.shape && a.url === b.url && a.fields === b.fields);

/** Ruhig: Form und Feldzahl liegen still – ein Zähler im Text stört nicht. */
const settledFingerprint = (a, b) =>
  Boolean(a && b && a.shape === b.shape && a.url === b.url && a.fields === b.fields);

/** Wartet, bis sich die Seite gegenüber `previous` geändert hat und ruhig ist. */
async function waitForPage(tabId, previous, loop, timeoutMs) {
  const started = Date.now();
  let candidate = null;
  let stableCount = 0;
  while (Date.now() - started < timeoutMs) {
    if (loop?.stop) throw new Error("Automatik gestoppt.");
    await sleep(600);
    let current = null;
    try {
      current = await fingerprintOf(tabId);
    } catch {
      current = null; // Während einer Navigation lässt sich nichts injizieren.
    }
    if (!current || sameFingerprint(current, previous)) {
      candidate = null;
      stableCount = 0;
      continue;
    }
    if (settledFingerprint(current, candidate)) {
      stableCount += 1;
      if (stableCount >= 2) return current;
    } else {
      candidate = current;
      stableCount = 1;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Eintragen, Abgeben, nächste Aufgabe
// ---------------------------------------------------------------------------

/** Testlauf ohne KI: Platzhalter, damit sich das Eintragen allein prüfen lässt. */
function dryRunPlan(page) {
  const fills = [];
  const usedGroups = new Set();
  let counter = 0;
  for (const control of page.controls) {
    if (fills.length >= 20) break;
    if (control.disabled) continue;
    const tag = control.tag;
    const type = control.type;
    if (tag === "button" || type === "button") continue;

    if (tag === "select") {
      const option = (control.options || []).find((text, index) => index > 0 && text) || (control.options || [])[0];
      if (option) fills.push({ ref: control.ref, value: option, label: control.label, tag, type });
    } else if (type === "radio") {
      const group = control.group || control.ref;
      if (usedGroups.has(group)) continue;
      usedGroups.add(group);
      fills.push({ ref: control.ref, value: "true", label: control.label, tag, type });
    } else if (type === "checkbox") {
      fills.push({ ref: control.ref, value: "true", label: control.label, tag, type });
    } else if (tag === "input" || tag === "textarea" || type === "textbox") {
      counter += 1;
      fills.push({ ref: control.ref, value: `Faulkob Testeingabe ${counter}`, label: control.label, tag, type });
    }
  }
  return { fills, submit: "", submitLabel: "", note: "Testlauf ohne KI: nur Platzhalter.", dropped: 0 };
}

/** Wartet auf das Ende eines Plan-Jobs im lokalen Dienst. */
async function waitForSolveJob(id, loop) {
  for (let i = 0; i < 1200; i++) {
    if (loop?.stop) throw new Error("Automatik gestoppt.");
    const state = await api("/api/status");
    status = state;
    paint(state);
    const job = state.solve;
    if (job?.id === id && job.status !== "running") {
      if (job.status === "done" && job.plan) return job.plan;
      throw new Error(job.error || `Planung ${job.status}.`);
    }
    await sleep(500);
  }
  throw new Error("Zeitüberschreitung: der Plan wurde nicht fertig.");
}

async function solvePlan(page, loop) {
  if ($("opt-dry").checked) return dryRunPlan(page);
  const body = { ...page };
  delete body.tabId;
  const response = await api("/api/solve", { method: "POST", body });
  const id = response.solve?.id;
  if (!id) throw new Error("Der lokale Dienst hat keinen Plan-Job gemeldet.");
  lastRenderedSolve = "";
  return waitForSolveJob(id, loop);
}

async function fillPlan(tabId, plan) {
  const items = plan.fills.map((fill) => ({ ref: fill.ref, value: fill.value }));
  if (!items.length) return { applied: [], skipped: [], missing: [] };
  const injections = await injectAll(tabId, window.FaulkobPage.fill, [items]);
  const results = injections.map((injection) => injection.result).filter(Boolean);

  const applied = [];
  const skipped = [];
  for (const result of results) {
    applied.push(...result.applied);
    skipped.push(...result.skipped);
  }
  const touched = new Set([...applied, ...skipped].map((entry) => entry.ref));
  const missing = items.map((item) => item.ref).filter((ref) => !touched.has(ref));
  return { applied, skipped, missing };
}

/**
 * Knopf drücken in zwei Schritten: erst in allen Frames suchen (ohne Klick),
 * dann nur im besten Frame klicken. So klickt nie mehr als ein Knopf.
 */
async function clickInBestFrame(tabId, func, ref, beforeClick) {
  const probes = await injectAll(tabId, func, [{ ref: ref || "", probe: true }]);
  let best = null;
  for (const probe of probes) {
    const result = probe.result;
    if (!result?.found) continue;
    if (!best || result.rank < best.result.rank) best = { frameId: probe.frameId, result };
  }
  if (!best) {
    const reason = probes.map((probe) => probe.result?.reason).find(Boolean) || "Kein passender Knopf gefunden.";
    return { clicked: false, reason };
  }
  if (beforeClick) await beforeClick(best.frameId);
  const clicks = await injectAll(tabId, func, [{ ref: ref || "", probe: false }], [best.frameId]);
  const result = clicks.map((click) => click.result).find((value) => value?.clicked);
  return result || { clicked: false, reason: best.result.reason || "Klick wurde nicht ausgeführt." };
}

const submitPage = (tabId, ref, beforeClick) => clickInBestFrame(tabId, window.FaulkobPage.submit, ref, beforeClick);

/**
 * Browser-Rückfragen (window.confirm) im Frame der Abgabe kurz selbst beantworten.
 * Muss in der Welt der Seite laufen; scheitert das, bleibt es beim Klick.
 */
async function armNativeDialogs(tabId, frameId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      world: "MAIN",
      func: window.FaulkobPage.armNativeDialogs,
    });
  } catch {
    // Ohne Zugriff auf den Frame bleibt nur die Suche nach einem Bestätigen-Knopf.
  }
}

/**
 * Nach der Abgabe nach einer Rückfrage („Wirklich abgeben?“) suchen und sie
 * bestätigen. Höchstens zwei Bestätigungen, damit nie ein Kreis entsteht.
 */
async function confirmAfterSubmit(tabId, loop, waitMs = 4000) {
  const confirmed = [];
  let nativeDialogs = 0;
  const started = Date.now();
  while (Date.now() - started < waitMs && confirmed.length < 2) {
    if (loop?.stop) break;
    await sleep(confirmed.length ? 700 : 450);
    let probes = [];
    try {
      probes = await injectAll(tabId, window.FaulkobPage.confirmSubmit, [{ probe: true }]);
    } catch {
      continue; // Seite lädt gerade neu.
    }
    let best = null;
    for (const probe of probes) {
      const result = probe.result;
      if (!result) continue;
      nativeDialogs = Math.max(nativeDialogs, result.nativeDialogs || 0);
      if (result.found && (!best || result.rank < best.result.rank)) best = { frameId: probe.frameId, result };
    }
    if (!best) continue;
    const clicks = await injectAll(tabId, window.FaulkobPage.confirmSubmit, [{ probe: false }], [best.frameId]);
    const clicked = clicks.map((click) => click.result).find((value) => value?.clicked);
    if (clicked) confirmed.push(clicked.label);
  }
  return { confirmed, nativeDialogs };
}

/** Abgeben und, wenn eingeschaltet, die Rückfrage danach bestätigen. */
async function submitAndConfirm(tabId, ref, loop) {
  const withConfirm = $("opt-confirm").checked;
  const result = await submitPage(tabId, ref, withConfirm ? (frameId) => armNativeDialogs(tabId, frameId) : null);
  if (!result.clicked || !withConfirm) return { ...result, confirmed: [], nativeDialogs: 0 };
  const extra = await confirmAfterSubmit(tabId, loop);
  return { ...result, ...extra };
}

/** Zeilen für den Bericht: was nach der Abgabe bestätigt wurde. */
function confirmRows(result) {
  const rows = (result.confirmed || []).map((label) => ({ label: "bestätigt", value: `„${label}“ geklickt`, tone: "ok" }));
  if (result.nativeDialogs) {
    rows.push({ label: "bestätigt", value: `${result.nativeDialogs} Browser-Rückfrage(n) mit OK beantwortet`, tone: "ok" });
  }
  return rows;
}
const advancePage = (tabId) => clickInBestFrame(tabId, window.FaulkobPage.advance, "");

function planRows(report, plan) {
  const byRef = new Map(plan.fills.map((fill) => [fill.ref, fill]));
  const rows = report.applied.map((entry) => ({
    label: entry.label || byRef.get(entry.ref)?.label || entry.ref,
    value: entry.value,
    tone: "ok",
  }));
  for (const entry of report.skipped) {
    rows.push({
      label: entry.label || byRef.get(entry.ref)?.label || entry.ref,
      value: `übersprungen: ${entry.reason}`,
      tone: "skip",
    });
  }
  if (report.missing.length) {
    rows.push({
      label: "nicht gefunden",
      value: `${report.missing.length} Feld(er) sind nicht mehr auf der Seite. Seite neu laden und erneut ausfüllen.`,
      tone: "bad",
    });
  }
  return rows;
}

async function applyAndMaybeSubmit(plan, title) {
  busyLocal = true;
  paint(status || {});
  try {
    const tab = await activeTab();
    const report = await fillPlan(tab.id, plan);
    const rows = planRows(report, plan);
    let tone = report.applied.length ? "ok" : "wait";
    let state = `${report.applied.length} von ${plan.fills.length} eingetragen`;
    const hints = [planHint(plan)];

    if (report.applied.length && $("opt-submit").checked) {
      const submitResult = await submitAndConfirm(tab.id, plan.submit);
      if (submitResult.clicked) {
        rows.push({ label: "abgegeben", value: `„${submitResult.label}“ geklickt`, tone: "ok" });
        rows.push(...confirmRows(submitResult));
        state += " · abgegeben";
        hints.push("Bitte auf der Seite prüfen, ob die Abgabe angekommen ist.");
      } else {
        rows.push({ label: "nicht abgegeben", value: submitResult.reason, tone: "bad" });
        tone = "wait";
        state += " · Abgabe offen";
      }
    }

    showPlan({ title: title || "Eingabe", tone, state, hint: hints.filter(Boolean).join(" "), rows });
    setMessage(
      report.applied.length
        ? "Eingetragen. Bitte die Werte auf der Seite prüfen."
        : "Es wurde nichts eingetragen. Details im Eingabe-Fenster.",
      report.applied.length ? "" : "warn",
    );
  } finally {
    busyLocal = false;
    await refresh();
  }
}

// ---------------------------------------------------------------------------
// Automatik: ausfüllen, abgeben, nächste Aufgabe – so oft wie eingestellt
// ---------------------------------------------------------------------------

function roundsSetting() {
  const value = Number.parseInt($("opt-rounds").value, 10);
  if (!Number.isFinite(value)) return 5;
  return Math.min(50, Math.max(1, value));
}

async function autoRun() {
  const rounds = roundsSetting();
  const loop = { stop: false };
  auto = loop;
  busyLocal = true;
  paint(status || {});

  const seen = new Set();
  let done = 0;
  let stopReason = "";

  try {
    const tab = await activeTab();
    for (let round = 1; round <= rounds; round++) {
      if (loop.stop) break;

      const before = await fingerprintOf(tab.id);
      if (before) {
        const key = `${before.url}|${before.hash}|${before.shape}`;
        if (seen.has(key)) {
          stopReason = `Gestoppt vor Aufgabe ${round}: die Seite zeigt dieselbe Aufgabe wie vorher.`;
          break;
        }
        seen.add(key);
      }

      setAutoState(`Aufgabe ${round} von ${rounds}: lese die Seite …`);
      const page = await readActivePage();
      const title = `${page.title || "Aufgabe"} · ${round}/${rounds}`;

      setAutoState(`Aufgabe ${round} von ${rounds}: plane die Eingabe …`);
      const plan = await solvePlan(page, loop);
      lastPlan = plan;
      if (!plan.fills.length) {
        showPlan({ title, tone: "wait", state: "kein Feld zum Ausfüllen", hint: planHint(plan), rows: [] });
        stopReason = `Gestoppt bei Aufgabe ${round}: das Modell hat kein Feld sicher beantwortet.`;
        break;
      }

      setAutoState(`Aufgabe ${round} von ${rounds}: trage ${plan.fills.length} Feld(er) ein …`);
      const report = await fillPlan(tab.id, plan);
      const rows = planRows(report, plan);
      if (!report.applied.length) {
        showPlan({ title, tone: "bad", state: "nichts eingetragen", hint: planHint(plan), rows });
        stopReason = `Gestoppt bei Aufgabe ${round}: es ließ sich kein Feld beschreiben.`;
        break;
      }

      setAutoState(`Aufgabe ${round} von ${rounds}: gebe ab …`);
      const submitResult = await submitAndConfirm(tab.id, plan.submit, loop);
      if (!submitResult.clicked) {
        rows.push({ label: "nicht abgegeben", value: submitResult.reason, tone: "bad" });
        showPlan({ title, tone: "wait", state: "Abgabe offen", hint: planHint(plan), rows });
        stopReason = `Gestoppt bei Aufgabe ${round}: ${submitResult.reason}`;
        break;
      }
      rows.push({ label: "abgegeben", value: `„${submitResult.label}“ geklickt`, tone: "ok" });
      rows.push(...confirmRows(submitResult));
      done += 1;
      showPlan({
        title,
        tone: "ok",
        state: `${report.applied.length} eingetragen · abgegeben`,
        hint: planHint(plan),
        rows,
      });

      if (round === rounds || loop.stop) break;

      // Viele Seiten springen schon durch die Abgabe weiter. Erst kurz schauen,
      // dann selbst den Knopf für die nächste Aufgabe suchen.
      setAutoState(`Aufgabe ${round} abgegeben. Warte auf die nächste Aufgabe …`);
      let next = await waitForPage(tab.id, before, loop, 8000);
      if (!next) {
        setAutoState(`Aufgabe ${round} abgegeben. Öffne die nächste Aufgabe …`);
        const advanceResult = await advancePage(tab.id);
        if (!advanceResult.clicked) {
          stopReason = `Fertig nach ${done} Aufgabe(n): ${advanceResult.reason}`;
          break;
        }
        rows.push({ label: "weiter", value: `„${advanceResult.label}“ geklickt`, tone: "ok" });
        showPlan({
          title,
          tone: "ok",
          state: `${report.applied.length} eingetragen · abgegeben · weiter`,
          hint: planHint(plan),
          rows,
        });
        next = await waitForPage(tab.id, before, loop, 20000);
        if (!next) {
          stopReason = `Fertig nach ${done} Aufgabe(n): nach „${advanceResult.label}“ hat sich die Seite nicht geändert.`;
          break;
        }
      }
      await sleep(400);
    }
  } catch (error) {
    stopReason = loop.stop ? `Automatik gestoppt nach ${done} Aufgabe(n).` : `Abbruch: ${error.message}`;
  } finally {
    auto = null;
    busyLocal = false;
    const summary =
      stopReason || (loop.stop ? `Automatik gestoppt nach ${done} Aufgabe(n).` : `Fertig: ${done} von ${rounds} Aufgabe(n) abgegeben.`);
    setAutoState(summary);
    setMessage(
      `${summary} Bitte auf der Seite prüfen, was eingetragen und abgegeben wurde.`,
      done > 0 ? "" : "warn",
    );
    await refresh();
  }
}

// ---------------------------------------------------------------------------
// Export: die offene Aufgabe als Datei speichern, damit sich nachvollziehen
// lässt, wie eine Plattform (z. B. Helbling) ihre Aufgaben aufbaut.
// ---------------------------------------------------------------------------

const EXPORT_VERSION = 1;

/** Wie injectAll, aber mit Zeitlimit: ein offenes Browser-Dialogfenster blockiert die Seite. */
async function injectWithTimeout(tabId, func, args, ms = 15000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Die Seite antwortet nicht. Ist ein Browser-Dialog offen? Dann zuerst schließen.")),
      ms,
    );
  });
  try {
    return await Promise.race([injectAll(tabId, func, args), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function captureScreenshot(tab) {
  try {
    if (!chrome.tabs.captureVisibleTab) return { error: "nicht verfügbar" };
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 75 });
    return { dataUrl };
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function saveFile(filename, text) {
  const blob = new Blob([text], { type: "application/json" });
  if (chrome.downloads?.download) {
    // data:-Adresse statt blob:, damit der Download auch dann fertig wird,
    // wenn sich das Popup beim Speichern-Dialog schließt.
    const url = await blobToDataUrl(blob);
    await chrome.downloads.download({ url, filename, conflictAction: "uniquify", saveAs: false });
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename.split("/").pop();
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function exportFilename(url) {
  let host = "seite";
  try {
    host = new URL(url).hostname.replace(/^www\./, "") || host;
  } catch {
    // Adresse unlesbar, Standardname behalten.
  }
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  return `Faulkob-Export/${host.replace(/[^a-z0-9.-]/gi, "_")}_${stamp}.json`;
}

/** Frames, die die Seite einbettet, die Faulkob aber nicht lesen durfte. */
function unreadFrames(frames) {
  const bare = (url) => String(url || "").split("#")[0];
  const read = new Set(frames.map((frame) => bare(frame.url)));
  const missing = [];
  for (const frame of frames) {
    for (const child of frame.iframes || []) {
      if (/^(about:|javascript:)/.test(child.src) || read.has(bare(child.src))) continue;
      missing.push({ src: child.src, parent: frame.url, visible: child.visible, box: child.box });
    }
  }
  return missing;
}

async function probeAll(tabId, func, args) {
  try {
    const results = await injectWithTimeout(tabId, func, args, 8000);
    return results.map((entry) => ({ frameId: entry.frameId, ...(entry.result || {}) }));
  } catch (error) {
    return [{ error: String(error?.message || error) }];
  }
}

async function exportTask() {
  busyLocal = true;
  paint(status || {});
  try {
    const tab = await activeTab();

    // Zuerst lesen wie beim Ausfüllen: setzt die Referenzen, die dann im Export stehen.
    let read = null;
    try {
      const page = await readActivePage();
      read = { title: page.title, url: page.url, chars: page.text.length, text: page.text, controls: page.controls };
    } catch (error) {
      read = { error: String(error?.message || error) };
    }

    const injections = await injectWithTimeout(tab.id, window.FaulkobPage.snapshot, []);
    const frames = injections
      .filter((entry) => entry.result)
      .map((entry) => ({ frameId: entry.frameId, documentId: entry.documentId || "", ...entry.result }));
    if (!frames.length) throw new Error("Die Seite konnte nicht gelesen werden.");

    const probes = {
      submit: await probeAll(tab.id, window.FaulkobPage.submit, [{ ref: "", probe: true }]),
      confirm: await probeAll(tab.id, window.FaulkobPage.confirmSubmit, [{ probe: true }]),
      advance: await probeAll(tab.id, window.FaulkobPage.advance, [{ ref: "", probe: true }]),
    };
    const screenshot = await captureScreenshot(tab);
    const missing = unreadFrames(frames);

    const data = {
      faulkobExport: EXPORT_VERSION,
      faulkobVersion: chrome.runtime.getManifest?.().version || "",
      exportedAt: new Date().toISOString(),
      tab: { url: tab.url, title: tab.title },
      userAgent: navigator.userAgent,
      summary: {
        frames: frames.length,
        unreadFrames: missing.length,
        controls: read?.controls?.length ?? 0,
        images: frames.reduce((count, frame) => count + frame.images.length, 0),
        visibleDialogs: frames.reduce((count, frame) => count + frame.dialogs.filter((d) => d.visible).length, 0),
      },
      read,
      probes,
      unreadFrames: missing,
      frames,
      screenshot,
    };
    window.faulkobLastExport = data; // für den Prüfstand

    const filename = exportFilename(tab.url);
    await saveFile(filename, JSON.stringify(data, null, 1));

    const best = (list) =>
      list.filter((entry) => entry.found).sort((a, b) => a.rank - b.rank)[0];
    const submitHit = best(probes.submit);
    const confirmHit = best(probes.confirm);
    const advanceHit = best(probes.advance);
    const rows = [
      { label: "Datei", value: `Downloads/${filename}`, tone: "ok" },
      { label: "Frames gelesen", value: String(frames.length), tone: "ok" },
      {
        label: "Frames ohne Zugriff",
        value: missing.length ? missing.map((entry) => entry.src).join(" · ") : "keine",
        tone: missing.length ? "bad" : "ok",
      },
      { label: "Bedienelemente", value: String(data.summary.controls), tone: data.summary.controls ? "ok" : "skip" },
      { label: "Bilder", value: String(data.summary.images), tone: "ok" },
      { label: "Abgabe-Knopf", value: submitHit ? `„${submitHit.label}“` : "nicht gefunden", tone: submitHit ? "ok" : "skip" },
      { label: "Rückfrage", value: confirmHit ? `„${confirmHit.label}“` : "keine offen", tone: "ok" },
      { label: "Weiter-Knopf", value: advanceHit ? `„${advanceHit.label}“` : "nicht gefunden", tone: advanceHit ? "ok" : "skip" },
      {
        label: "Bildschirmfoto",
        value: screenshot.dataUrl ? "ja" : `nein (${screenshot.error})`,
        tone: screenshot.dataUrl ? "ok" : "skip",
      },
    ];
    showPlan({
      title: `Export · ${tab.title || "Seite"}`,
      tone: "ok",
      state: `Export gespeichert · ${formatTime(Date.now())}`,
      hint: "Am besten drei Exporte pro Aufgabe: vor der Abgabe, mit offener Rückfrage nach „Abgeben“ und nach der Bestätigung.",
      rows,
    });
    return `Export gespeichert: Downloads/${filename}`;
  } finally {
    busyLocal = false;
    await refresh();
  }
}

// ---------------------------------------------------------------------------
// Aktionen
// ---------------------------------------------------------------------------

async function runAction(button, pendingMessage, action) {
  button.disabled = true;
  setBusy(button, true);
  setMessage(pendingMessage);
  try {
    const message = await action();
    if (message) setMessage(message);
  } catch (error) {
    setMessage(error.message, "bad");
  } finally {
    setBusy(button, false);
    await refresh();
  }
}

$("start").addEventListener("click", () =>
  runAction($("start"), "Starte Ollama und prüfe das lokale Modell …", async () => {
    lastStartMessage = "";
    await api("/api/start", { method: "POST" });
  }),
);

$("stop").addEventListener("click", () =>
  runAction($("stop"), "Stoppe Faulkob …", async () => {
    if (auto) auto.stop = true;
    return (await api("/api/stop", { method: "POST" })).message;
  }),
);

$("analyze").addEventListener("click", () =>
  runAction($("analyze"), "Lese sichtbare Aufgaben …", async () => {
    const page = await readActivePage();
    delete page.tabId;
    await api("/api/analyze", { method: "POST", body: page });
    return "Analyse läuft. Du kannst das Popup schließen, das Ergebnis bleibt erhalten.";
  }),
);

$("cancel").addEventListener("click", () =>
  runAction($("cancel"), "Breche Analyse ab …", async () => {
    await api("/api/analysis/cancel", { method: "POST" });
    return "Analyse abgebrochen.";
  }),
);

$("solve").addEventListener("click", () =>
  runAction($("solve"), "Lese Eingabefelder der Seite …", async () => {
    const page = await readActivePage();
    const title = page.title || "Eingabe";
    setMessage("Faulkob plant die Eingabe. Popup offen lassen, damit die Werte eingetragen werden.");
    const plan = await solvePlan(page, null);
    lastPlan = plan;
    if (!plan.fills.length) {
      showPlan({ title, tone: "wait", state: "kein Feld zum Ausfüllen", hint: planHint(plan), rows: [] });
      return "Das Modell hat kein Feld sicher beantwortet. Details im Eingabe-Fenster.";
    }
    await applyAndMaybeSubmit(plan, title);
    return "";
  }),
);

$("solve-cancel").addEventListener("click", () =>
  runAction($("solve-cancel"), "Breche Planung ab …", async () => {
    if (auto) auto.stop = true;
    await api("/api/solve/cancel", { method: "POST" });
    return "Planung abgebrochen.";
  }),
);

$("apply").addEventListener("click", () =>
  runAction($("apply"), "Trage den letzten Plan ein …", async () => {
    if (!lastPlan) throw new Error("Es liegt kein Plan vor.");
    await applyAndMaybeSubmit(lastPlan, "Eingabe · erneut");
    return "";
  }),
);

$("submit").addEventListener("click", () =>
  runAction($("submit"), "Suche den Abgabe-Knopf …", async () => {
    const tab = await activeTab();
    busyLocal = true;
    try {
      const result = await submitAndConfirm(tab.id, lastPlan?.submit || "");
      if (!result.clicked) throw new Error(result.reason);
      const extra = result.confirmed.length ? ` Rückfrage bestätigt: „${result.confirmed.join("“, „")}“.` : "";
      return `„${result.label}“ geklickt.${extra} Bitte auf der Seite prüfen, ob die Abgabe angekommen ist.`;
    } finally {
      busyLocal = false;
    }
  }),
);

$("export").addEventListener("click", () =>
  runAction($("export"), "Exportiere die Aufgabe …", exportTask),
);

$("auto").addEventListener("click", () => {
  if (auto) return;
  setAutoState("Automatik startet …");
  autoRun();
});

$("auto-stop").addEventListener("click", () => {
  if (!auto) return;
  auto.stop = true;
  setAutoState("Automatik wird nach dem laufenden Schritt gestoppt …");
  $("auto-stop").disabled = true;
  setTimeout(() => {
    $("auto-stop").disabled = false;
  }, 2000);
});

$("copy").addEventListener("click", async () => {
  const button = $("copy");
  try {
    await navigator.clipboard.writeText(status?.analysis?.answer || "");
    button.textContent = "Kopiert";
    button.dataset.done = "true";
  } catch {
    button.textContent = "Fehler";
  }
  setTimeout(() => {
    button.textContent = "Kopieren";
    delete button.dataset.done;
  }, 1800);
});

// Einstellungen überleben das Schließen des Popups.
function bindSwitch(id, key, fallback = false) {
  const input = $(id);
  input.checked = fallback;
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) input.checked = stored === "1";
  } catch {
    // Privater Modus ohne Speicher: Standardstellung behalten.
  }
  input.addEventListener("change", () => {
    try {
      localStorage.setItem(key, input.checked ? "1" : "0");
    } catch {
      // Nicht speicherbar, Stellung gilt nur für dieses Fenster.
    }
    if (status) paint(status);
  });
}

function bindNumber(id, key) {
  const input = $(id);
  try {
    const stored = Number.parseInt(localStorage.getItem(key) || "", 10);
    if (Number.isFinite(stored)) input.value = String(Math.min(50, Math.max(1, stored)));
  } catch {
    // Standardwert behalten.
  }
  input.addEventListener("change", () => {
    input.value = String(roundsSetting());
    try {
      localStorage.setItem(key, input.value);
    } catch {
      // Nicht speicherbar.
    }
  });
}

(async () => {
  bindSwitch("opt-submit", "faulkob.autoSubmit");
  bindSwitch("opt-dry", "faulkob.dryRun");
  bindSwitch("opt-confirm", "faulkob.confirm", true);
  bindNumber("opt-rounds", "faulkob.rounds");
  try {
    config = await loadConfig();
  } catch {
    // Ohne config.json ist kein lokaler Dienst eingerichtet. Statt zu blockieren,
    // läuft das Popup im Testmodus: Lesen, Ausfüllen, Abgeben und Automatik mit
    // Platzhaltern, damit sich eine Seite ohne Modell und ohne Setup prüfen lässt.
    offline = true;
    config = null;
    setMessage(
      "Testmodus: kein lokaler Dienst eingerichtet. Ausfüllen, Abgeben und Automatik arbeiten mit Platzhaltern. Für echte Antworten Setup-Faulkob.bat ausführen.",
      "warn",
    );
  }
  refresh();
})();
