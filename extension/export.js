// Faulkob – Export einer Aufgabe als Datei.
//
// Wird von zwei Erweiterungen benutzt: vom Faulkob Control Panel und von der
// eigenständigen Erweiterung "Faulkob Export" (Ordner export-extension), die
// ohne Setup, ohne Ollama und ohne Modell läuft. Beide Ordner enthalten eine
// identische Kopie dieser Datei; export-extension/test/sync-test.mjs prüft das.
//
// Braucht window.FaulkobPage aus page-actions.js. Klickt nichts auf der Seite.

(function () {
  const EXPORT_VERSION = 1;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Funktion in allen Frames des Tabs ausführen; ohne Rechte für alle Frames nur im Hauptframe. */
  async function injectAll(tabId, func, args) {
    try {
      return await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func, args });
    } catch {
      return await chrome.scripting.executeScript({ target: { tabId }, func, args });
    }
  }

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

  async function activeTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/.test(tab.url || "")) throw new Error("Bitte zuerst die Aufgabe im Browser öffnen.");
    return tab;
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

  /** Frames, die die Seite einbettet, die aber nicht gelesen werden durften. */
  function unreadFrames(frames) {
    const bare = (url) => String(url || "").split("#")[0];
    const read = new Set(frames.map((frame) => bare(frame.url)));
    const missing = [];
    for (const frame of frames) {
      for (const child of frame.iframes || []) {
        if (/^(about:|javascript:|data:|blob:)/.test(child.src) || read.has(bare(child.src))) continue;
        missing.push({ src: child.src, parent: frame.url, visible: child.visible, box: child.box });
      }
    }
    return missing;
  }

  /** Ursprünge ("https://host/*") der Frames ohne Zugriff, für chrome.permissions.request. */
  function missingOrigins(data) {
    const origins = new Set();
    for (const entry of data?.unreadFrames || []) {
      try {
        const url = new URL(entry.src);
        // Ohne Port: Chrome-Berechtigungsmuster gelten für alle Ports eines Hosts.
        if (/^https?:$/.test(url.protocol)) origins.add(`${url.protocol}//${url.hostname}/*`);
      } catch {
        // keine gültige Adresse
      }
    }
    return [...origins];
  }

  async function probeAll(tabId, func, args) {
    try {
      const results = await injectWithTimeout(tabId, func, args, 8000);
      return results.map((entry) => ({ frameId: entry.frameId, ...(entry.result || {}) }));
    } catch (error) {
      return [{ error: String(error?.message || error) }];
    }
  }

  /** Liest Text und Bedienelemente wie beim Ausfüllen; setzt die Referenzen, die im Export stehen. */
  async function readControls(tabId) {
    try {
      const injections = await injectWithTimeout(tabId, window.FaulkobPage.extract, []);
      const frames = injections.map((entry) => entry.result).filter(Boolean);
      const top = frames.find((frame) => frame.isTop) || frames[0];
      if (!top) return { error: "Seite konnte nicht gelesen werden." };
      const seen = new Set();
      const parts = [];
      const tasks = [];
      const controls = [];
      for (const frame of [top, ...frames.filter((frame) => frame !== top)]) {
        const text = String(frame.text || "").trim();
        if (text && !seen.has(text)) {
          seen.add(text);
          parts.push(frame === top ? text : `--- Eingebetteter Bereich ---\n${text}`);
        }
        if (frame.task) tasks.push({ frame: frame.url, root: frame.taskRoot, task: frame.task });
        controls.push(...frame.controls);
      }
      const text = parts.join("\n\n");
      return { title: top.title, url: top.url, chars: text.length, text: text.slice(0, 40000), tasks, controls };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  }

  /**
   * Exportiert den aktiven Tab. onStep(text) meldet den Fortschritt.
   * Ergebnis: { data, filename, rows } – rows für eine Berichtsliste.
   */
  async function run({ onStep = () => {}, save = true } = {}) {
    const tab = await activeTab();

    onStep("Lese Felder …");
    const read = await readControls(tab.id);

    onStep("Lese alle Frames …");
    const injections = await injectWithTimeout(tab.id, window.FaulkobPage.snapshot, []);
    const frames = injections
      .filter((entry) => entry.result)
      .map((entry) => ({ frameId: entry.frameId, documentId: entry.documentId || "", ...entry.result }));
    if (!frames.length) throw new Error("Die Seite konnte nicht gelesen werden.");

    onStep("Suche Knöpfe …");
    const probes = {
      submit: await probeAll(tab.id, window.FaulkobPage.submit, [{ ref: "", probe: true }]),
      confirm: await probeAll(tab.id, window.FaulkobPage.confirmSubmit, [{ probe: true }]),
      advance: await probeAll(tab.id, window.FaulkobPage.advance, [{ ref: "", probe: true }]),
    };

    onStep("Bildschirmfoto …");
    await sleep(50);
    const screenshot = await captureScreenshot(tab);
    const missing = unreadFrames(frames);

    let manifest = {};
    try {
      manifest = chrome.runtime.getManifest?.() || {};
    } catch {
      manifest = {};
    }
    const data = {
      faulkobExport: EXPORT_VERSION,
      exporter: `${manifest.name || "Faulkob"} ${manifest.version || ""}`.trim(),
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
    window.faulkobLastExport = data; // für die Prüfstände

    const filename = exportFilename(tab.url);
    if (save) {
      onStep("Speichere …");
      await saveFile(filename, JSON.stringify(data, null, 1));
    }

    const best = (list) => list.filter((entry) => entry.found).sort((a, b) => a.rank - b.rank)[0];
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
    return { data, filename, rows };
  }

  window.FaulkobExport = { run, missingOrigins, exportFilename };
})();
