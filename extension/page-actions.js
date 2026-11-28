// Faulkob – Seitenaktionen.
//
// Die Funktionen unten werden per chrome.scripting.executeScript in jeden
// Frame des aktiven Tabs injiziert. Chrome überträgt dabei nur den Quelltext der
// Funktion, nicht ihre Umgebung: deshalb ist jede Funktion vollständig in sich
// geschlossen und benutzt keine Hilfsfunktion von außerhalb.
//
// Ablauf: extract() nummeriert jedes Bedienelement und schreibt die Nummer als
// data-faulkob-ref in die Seite. Der lokale Dienst bekommt nur diese Nummern
// zurück, fill() und submit() finden damit dasselbe Element wieder.

(function () {
  // -------------------------------------------------------------------------
  // Seiteninhalt und Bedienelemente lesen
  // -------------------------------------------------------------------------
  function extract() {
    const MAX_TEXT = 12000;
    const MAX_CONTROLS = 120;
    const SKIP_TAGS = new Set(["STYLE", "SCRIPT", "TEMPLATE", "LINK", "NOSCRIPT"]);
    const SENSITIVE_AUTOCOMPLETE = /password|cc-|one-time-code/i;
    const SENSITIVE_TYPES = new Set(["password", "hidden", "file"]);
    const SELECTOR =
      "input, textarea, select, button, [contenteditable=''], [contenteditable='true'], [role='textbox'], [role='button'], [role='checkbox'], [role='radio']";

    const clean = (value, max = 200) =>
      String(value ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

    const isVisible = (el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none";
    };

    // querySelectorAll geht nicht durch Shadow-DOMs – deshalb selbst absteigen.
    const deepAll = (selector) => {
      const found = [];
      const walk = (root, depth) => {
        if (depth > 6) return;
        for (const el of root.querySelectorAll("*")) {
          if (el.matches(selector)) found.push(el);
          if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
        }
      };
      walk(document, 0);
      return found;
    };

    const shadowTexts = [];
    const collectShadow = (root, depth) => {
      if (depth > 5) return;
      for (const el of root.querySelectorAll("*")) {
        if (!el.shadowRoot) continue;
        const text = [...el.shadowRoot.children]
          .filter((child) => !SKIP_TAGS.has(child.tagName))
          .map((child) => child.innerText || "")
          .join("\n")
          .trim();
        if (text) shadowTexts.push(text);
        collectShadow(el.shadowRoot, depth + 1);
      }
    };
    collectShadow(document, 0);

    const labelOf = (el) => {
      const root = el.getRootNode();
      const byId = (id) => (root && typeof root.getElementById === "function" ? root.getElementById(id) : null);
      const aria = el.getAttribute("aria-label");
      if (aria) return aria;
      const labelledBy = el.getAttribute("aria-labelledby");
      if (labelledBy) {
        const text = labelledBy
          .split(/\s+/)
          .map((id) => byId(id)?.innerText || "")
          .join(" ");
        if (text.trim()) return text;
      }
      if (el.labels?.length) return [...el.labels].map((label) => label.innerText).join(" ");
      if (el.tagName === "BUTTON" || el.getAttribute("role") === "button") return el.innerText || el.value || "";
      const own = el.closest("label");
      if (own?.innerText?.trim()) return own.innerText;
      return el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || "";
    };

    // Kurzer Textausschnitt um das Feld: bei Lückentexten steht dort die Aufgabe.
    // Ist der Block sehr kurz (z. B. nur „Prof“ in einem Dialog), kommt der
    // vorige Block dazu, damit die Frage davor mitgelesen wird.
    const contextOf = (el) => {
      const block = el.closest("li, td, p, div, section, fieldset") || el.parentElement;
      if (!block) return "";
      let text = clean((block.innerText || "").replace(/\uFEFF/g, ""), 300);
      if (text.length < 60) {
        const previous = block.previousElementSibling;
        const before = previous ? clean((previous.innerText || "").replace(/\uFEFF/g, ""), 200) : "";
        if (before) text = `${before} / ${text}`;
      }
      return clean(text, 300);
    };

    const refBase = `fk${Math.random().toString(36).slice(2, 8)}`;
    let counter = 0;

    const controls = deepAll(SELECTOR)
      .filter((el) => {
        const tag = el.tagName.toLowerCase();
        const type = String(el.getAttribute("type") || "").toLowerCase();
        if (tag === "input" && SENSITIVE_TYPES.has(type)) return false;
        if (SENSITIVE_AUTOCOMPLETE.test(el.getAttribute("autocomplete") || "")) return false;
        if (tag === "input" && type === "hidden") return false;
        return isVisible(el);
      })
      .slice(0, MAX_CONTROLS)
      .map((el) => {
        const tag = el.tagName.toLowerCase();
        const type = String(el.getAttribute("type") || el.getAttribute("role") || "").toLowerCase();
        const ref = `${refBase}-${counter++}`;
        el.setAttribute("data-faulkob-ref", ref);

        const control = {
          ref,
          tag,
          type,
          label: clean(labelOf(el)),
          disabled: Boolean(el.disabled),
        };
        if (el.getAttribute("name")) control.group = clean(el.getAttribute("name"), 80);

        if (tag === "select") {
          control.options = [...el.options].slice(0, 40).map((option) => clean(option.text, 120));
          control.selected = clean(el.selectedOptions[0]?.text, 120);
          control.context = contextOf(el);
        } else if (tag === "input" && (type === "checkbox" || type === "radio")) {
          control.checked = Boolean(el.checked);
          control.optionValue = clean(el.value, 120);
          control.context = contextOf(el);
        } else if (type === "checkbox" || type === "radio") {
          control.checked = el.getAttribute("aria-checked") === "true";
          control.context = contextOf(el);
        } else if (tag === "input" || tag === "textarea") {
          control.value = clean(el.value);
          control.maxLength = el.maxLength > 0 ? el.maxLength : 0;
          control.context = contextOf(el);
        } else if (el.isContentEditable || type === "textbox") {
          control.editable = true;
          control.value = clean(String(el.innerText || "").replace(/\uFEFF/g, ""));
          control.context = contextOf(el);
        }
        return control;
      });

    // Aufgabentext mit Platzhaltern: jedes Feld steht als [[ref]] genau dort,
    // wo es auf der Seite steht. Auswahlfelder bringen ihre Optionen mit:
    // [[ref: scam | fake]]. So weiß das Modell, welche Lücke welche ist.
    const fieldRefs = new Map();
    for (const control of controls) {
      const isButton = control.tag === "button" || control.type === "button" || control.type === "submit";
      if (!isButton) fieldRefs.set(control.ref, control);
    }
    const fieldEls = deepAll("[data-faulkob-ref]").filter((el) => fieldRefs.has(el.getAttribute("data-faulkob-ref")));

    const commonAncestor = (elements) => {
      if (!elements.length) return null;
      let node = elements[0].parentElement;
      while (node && !elements.every((el) => node.contains(el))) node = node.parentElement;
      return node;
    };
    // Bekannte Plattformen zuerst (Helbling: #exerciseContent), sonst der kleinste
    // gemeinsame Block aller Felder, plus Überschrift davor.
    let taskRoot = document.querySelector("#exerciseContent") || commonAncestor(fieldEls);
    if (taskRoot && taskRoot !== document.body && (taskRoot.innerText || "").trim().length < 200) {
      taskRoot = taskRoot.parentElement || taskRoot;
    }

    const BLOCK_DISPLAY = /^(block|flex|grid|table|list-item|table-row|flow-root)$/;
    const taskParts = [];
    const walkTask = (node, depth, inRow = false) => {
      if (depth > 80) return;
      if (node.nodeType === Node.TEXT_NODE) {
        taskParts.push(node.nodeValue.replace(/\uFEFF/g, ""));
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      if (SKIP_TAGS.has(el.tagName)) return;
      const ref = el.getAttribute("data-faulkob-ref");
      if (ref && fieldRefs.has(ref)) {
        const control = fieldRefs.get(ref);
        if (control.tag === "select") {
          const options = (control.options || []).filter(Boolean).join(" | ");
          taskParts.push(` [[${ref}: ${options}]] `);
        } else if (control.type === "checkbox" || control.type === "radio") {
          taskParts.push(` [[${ref}]] `);
        } else {
          taskParts.push(control.value ? ` [[${ref} = ${control.value}]] ` : ` [[${ref}]] `);
        }
        return;
      }
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return;
      // Kinder einer Flex-Zeile stehen nebeneinander, auch wenn der Browser sie
      // als Block zählt (z. B. „Prof“ und die Antwort im Dialog).
      const isBlock = (!inRow && BLOCK_DISPLAY.test(style.display)) || el.tagName === "BR";
      const isSpaced = !isBlock && style.display !== "inline";
      const rowChildren = /flex$/.test(style.display) && !/column/.test(style.flexDirection);
      if (isBlock) taskParts.push("\n");
      else if (isSpaced) taskParts.push(" ");
      const children = el.shadowRoot ? [...el.shadowRoot.childNodes, ...el.childNodes] : el.childNodes;
      for (const child of children) walkTask(child, depth + 1, rowChildren);
      if (isBlock) taskParts.push("\n");
      else if (isSpaced) taskParts.push(" ");
    };
    if (taskRoot && fieldEls.length) walkTask(taskRoot, 0);
    const task = taskParts
      .join("")
      .replace(/[ \t\u00a0]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, MAX_TEXT);

    return {
      isTop: window === window.top,
      title: document.title,
      url: location.href,
      refBase,
      text: [document.body?.innerText || "", ...shadowTexts].join("\n\n").replace(/\uFEFF/g, "").slice(0, MAX_TEXT),
      task,
      taskRoot: taskRoot ? `${taskRoot.tagName.toLowerCase()}${taskRoot.id ? `#${taskRoot.id}` : ""}` : "",
      controls,
    };
  }

  // -------------------------------------------------------------------------
  // Werte eintragen
  // -------------------------------------------------------------------------
  function fill(items) {
    const plan = Array.isArray(items) ? items : [];
    const applied = [];
    const skipped = [];
    if (!plan.length) return { applied, skipped, missing: [], url: location.href };

    const deepAll = (selector) => {
      const found = [];
      const walk = (root, depth) => {
        if (depth > 6) return;
        for (const el of root.querySelectorAll("*")) {
          if (el.matches(selector)) found.push(el);
          if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
        }
      };
      walk(document, 0);
      return found;
    };

    const map = new Map();
    for (const el of deepAll("[data-faulkob-ref]")) map.set(el.getAttribute("data-faulkob-ref"), el);

    const clean = (value, max = 200) =>
      String(value ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

    const fire = (el, types) => {
      for (const type of types) {
        el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
      }
    };

    // Frameworks (React, Vue) hören auf den Setter des Prototyps, nicht auf el.value.
    const setNativeValue = (el, value) => {
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : el instanceof HTMLSelectElement
            ? HTMLSelectElement.prototype
            : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
    };

    const asBool = (value) => {
      const text = clean(value).toLowerCase();
      if (/^(true|1|ja|yes|an|x|on|checked|richtig|wahr)$/.test(text)) return true;
      if (/^(false|0|nein|no|aus|off|unchecked|falsch)$/.test(text)) return false;
      return null;
    };

    const labelOf = (el) =>
      clean(
        el.getAttribute("aria-label") ||
          (el.labels?.length ? [...el.labels].map((label) => label.innerText).join(" ") : "") ||
          el.getAttribute("name") ||
          el.getAttribute("placeholder") ||
          el.tagName.toLowerCase(),
        120,
      );

    const writeText = (el, text) => {
      el.focus({ preventScroll: true });
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
        const limit = el.maxLength > 0 ? el.maxLength : text.length;
        setNativeValue(el, text.slice(0, limit));
        fire(el, ["input", "change", "keyup", "blur"]);
        return true;
      }
      // contenteditable / role=textbox: Inhalt markieren und ersetzen.
      const doc = el.ownerDocument;
      const view = doc.defaultView || window;
      const selection = view.getSelection();
      const range = doc.createRange();
      range.selectNodeContents(el);
      selection?.removeAllRanges();
      selection?.addRange(range);
      let inserted = false;
      try {
        inserted = doc.execCommand("insertText", false, text);
      } catch {
        inserted = false;
      }
      if (!inserted) {
        el.textContent = text;
        fire(el, ["input"]);
      }
      fire(el, ["change", "blur"]);
      return true;
    };

    const selectOption = (el, text) => {
      const wanted = clean(text).toLowerCase();
      const options = [...el.options];
      const match =
        options.find((option) => clean(option.text).toLowerCase() === wanted) ||
        options.find((option) => clean(option.value).toLowerCase() === wanted) ||
        options.find((option) => wanted && clean(option.text).toLowerCase().includes(wanted)) ||
        options.find((option) => wanted && wanted.includes(clean(option.text).toLowerCase()) && option.text.trim());
      if (!match) return false;
      setNativeValue(el, match.value);
      el.selectedIndex = match.index;
      fire(el, ["input", "change"]);
      return true;
    };

    for (const item of plan) {
      const ref = String(item?.ref || "");
      const value = String(item?.value ?? "");
      const el = map.get(ref);
      if (!el) continue;
      if (el.disabled || el.getAttribute("aria-disabled") === "true" || el.readOnly) {
        skipped.push({ ref, label: labelOf(el), reason: "gesperrt" });
        continue;
      }

      try {
        const tag = el.tagName.toLowerCase();
        const type = String(el.getAttribute("type") || el.getAttribute("role") || "").toLowerCase();
        let done = false;
        let shown = value;

        if (tag === "select") {
          done = selectOption(el, value);
          if (!done) skipped.push({ ref, label: labelOf(el), reason: "Option nicht gefunden" });
        } else if (type === "checkbox" || type === "radio") {
          const own = clean(el.value || el.getAttribute("value") || "", 120).toLowerCase();
          const bool = asBool(value);
          const wanted =
            bool !== null
              ? bool
              : Boolean(own && clean(value).toLowerCase() === own) ||
                clean(value).toLowerCase() === clean(labelOf(el)).toLowerCase();
          const isChecked = tag === "input" ? Boolean(el.checked) : el.getAttribute("aria-checked") === "true";
          if (wanted && !isChecked) {
            el.click();
            done = true;
          } else if (!wanted && isChecked && type === "checkbox") {
            el.click();
            done = true;
          } else {
            skipped.push({ ref, label: labelOf(el), reason: "schon im Zielzustand" });
          }
          shown = wanted ? "angekreuzt" : "nicht angekreuzt";
        } else if (tag === "button" || type === "button") {
          skipped.push({ ref, label: labelOf(el), reason: "Button, nicht beschreibbar" });
        } else {
          done = writeText(el, value);
        }

        if (done) applied.push({ ref, label: labelOf(el), value: clean(shown, 160) });
      } catch (error) {
        skipped.push({ ref, label: labelOf(el), reason: String(error?.message || error).slice(0, 120) });
      }
    }

    const found = new Set([...applied, ...skipped].map((entry) => entry.ref));
    const missing = plan.map((item) => String(item?.ref || "")).filter((ref) => ref && !found.has(ref));
    return { applied, skipped, missing, url: location.href };
  }

  // -------------------------------------------------------------------------
  // Abgeben
  // -------------------------------------------------------------------------
  // options = { ref: "<data-faulkob-ref> oder leer", probe: true|false }
  // probe:true sucht den Knopf nur und klickt nicht. Das Popup fragt damit zuerst
  // alle Frames, wählt den besten Treffer und klickt erst danach in genau einem Frame.
  function submit(options) {
    const ref = String(options?.ref || "");
    const probe = Boolean(options?.probe);
    const BLOCK =
      /abmelden|ausloggen|logout|löschen|loeschen|delete|zurücksetzen|zuruecksetzen|reset|verwerfen|abbrechen|cancel|konto|passwort|bezahlen|kaufen/i;
    const PRIORITY = [
      /\babgeben\b|\babschicken\b|\beinsenden\b|\bhausübung abgeben\b|\bsubmit\b|\bhand in\b/i,
      /\büberprüfen\b|\buberprufen\b|\bprüfen\b|\bpruefen\b|\bkontrollieren\b|\bcheck\b|\bkorrigieren\b/i,
      /\bspeichern\b|\bsichern\b|\bsave\b|\bfertig\b|\bdone\b|\bbestätigen\b|\bbestaetigen\b/i,
      /\bweiter\b|\bnext\b|\bok\b/i,
    ];
    const SELECTOR =
      "button, input[type='submit'], input[type='button'], [role='button'], a[href], .btn, [class*='submit']";

    const clean = (value, max = 160) =>
      String(value ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

    const deepAll = (selector) => {
      const found = [];
      const walk = (root, depth) => {
        if (depth > 6) return;
        for (const el of root.querySelectorAll("*")) {
          if (el.matches(selector)) found.push(el);
          if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
        }
      };
      walk(document, 0);
      return found;
    };

    const isVisible = (el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none";
    };

    const usable = (el) =>
      el && isVisible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true";

    const textOf = (el) =>
      clean(el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("title") || "");

    let target = null;
    let source = "plan";
    let rank = -1;
    if (ref) {
      target = deepAll("[data-faulkob-ref]").find((el) => el.getAttribute("data-faulkob-ref") === String(ref)) || null;
      if (target && !target.matches(SELECTOR)) target = null;
    }

    if (!target) {
      source = "suche";
      const candidates = deepAll(SELECTOR).filter((el) => usable(el) && !BLOCK.test(textOf(el)));
      let best = null;
      let bestRank = PRIORITY.length;
      for (const el of candidates) {
        const text = textOf(el);
        if (!text) continue;
        const found = PRIORITY.findIndex((pattern) => pattern.test(text));
        if (found < 0 || found >= bestRank) continue;
        best = el;
        bestRank = found;
        if (found === 0) break;
      }
      target = best;
      rank = best ? bestRank : PRIORITY.length;
    }

    if (!target) {
      return { found: false, clicked: false, rank: 99, reason: "Kein Abgabe-Knopf gefunden.", url: location.href };
    }
    const label = textOf(target);
    if (BLOCK.test(label)) {
      return {
        found: false,
        clicked: false,
        rank: 99,
        reason: `"${label}" wird aus Sicherheitsgründen nicht geklickt.`,
        url: location.href,
      };
    }
    if (!usable(target)) {
      return { found: false, clicked: false, rank: 99, reason: `"${label}" ist nicht anklickbar.`, url: location.href };
    }

    if (probe) {
      return { found: true, clicked: false, rank, label: label || "Abgabe", source, url: location.href };
    }
    target.scrollIntoView({ block: "center" });
    target.click();
    return { found: true, clicked: true, rank, label: label || "Abgabe", source, url: location.href };
  }

  // -------------------------------------------------------------------------
  // Nächste Aufgabe öffnen
  // Gleiches Verfahren wie submit(): probe:true sucht nur, probe:false klickt.
  // Rückwärts-Knöpfe sind gesperrt, damit die Automatik nicht im Kreis läuft.
  // -------------------------------------------------------------------------
  function advance(options) {
    const ref = String(options?.ref || "");
    const probe = Boolean(options?.probe);
    const BLOCK =
      /abmelden|ausloggen|logout|löschen|loeschen|delete|zurücksetzen|zuruecksetzen|reset|verwerfen|abbrechen|cancel|zurück|zurueck|previous|\bback\b|konto|passwort|bezahlen|kaufen|beenden|verlassen|schließen|schliessen|\bclose\b/i;
    const PRIORITY = [
      /nächste aufgabe|naechste aufgabe|nächste übung|naechste uebung|nächste frage|naechste frage|neue aufgabe|next (exercise|task|question|assignment)/i,
      /\bnächste\b|\bnaechste\b|\bnext\b|\bfortsetzen\b|\bcontinue\b/i,
      /\bweiter\b|\bweitermachen\b|\bstart\b|\bbeginnen\b/i,
    ];
    const SELECTOR = "button, input[type='submit'], input[type='button'], [role='button'], a[href], .btn";

    const clean = (value, max = 160) =>
      String(value ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

    const deepAll = (selector) => {
      const found = [];
      const walk = (root, depth) => {
        if (depth > 6) return;
        for (const el of root.querySelectorAll("*")) {
          if (el.matches(selector)) found.push(el);
          if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
        }
      };
      walk(document, 0);
      return found;
    };

    const isVisible = (el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none";
    };

    const usable = (el) => el && isVisible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true";

    const textOf = (el) =>
      clean(el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("title") || "");

    let target = null;
    let source = "plan";
    let rank = -1;
    if (ref) {
      target = deepAll("[data-faulkob-ref]").find((el) => el.getAttribute("data-faulkob-ref") === String(ref)) || null;
      if (target && !target.matches(SELECTOR)) target = null;
    }

    if (!target) {
      source = "suche";
      let best = null;
      let bestRank = PRIORITY.length;
      for (const el of deepAll(SELECTOR)) {
        if (!usable(el)) continue;
        const text = textOf(el);
        if (!text || BLOCK.test(text)) continue;
        const found = PRIORITY.findIndex((pattern) => pattern.test(text));
        if (found < 0 || found >= bestRank) continue;
        best = el;
        bestRank = found;
        if (found === 0) break;
      }
      target = best;
      rank = best ? bestRank : PRIORITY.length;
    }

    if (!target) {
      return { found: false, clicked: false, rank: 99, reason: "Kein Knopf für die nächste Aufgabe gefunden.", url: location.href };
    }
    const label = textOf(target);
    if (BLOCK.test(label)) {
      return {
        found: false,
        clicked: false,
        rank: 99,
        reason: `"${label}" wird aus Sicherheitsgründen nicht geklickt.`,
        url: location.href,
      };
    }
    if (probe) return { found: true, clicked: false, rank, label: label || "Weiter", source, url: location.href };

    target.scrollIntoView({ block: "center" });
    target.click();
    return { found: true, clicked: true, rank, label: label || "Weiter", source, url: location.href };
  }

  // -------------------------------------------------------------------------
  // Fingerabdruck der Seite: erkennt, ob wirklich eine neue Aufgabe geladen ist
  // -------------------------------------------------------------------------
  function fingerprint() {
    const FIELDS = "input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='textbox']";

    const deepAll = (selector) => {
      const found = [];
      const walk = (root, depth) => {
        if (depth > 6) return;
        for (const el of root.querySelectorAll("*")) {
          if (el.matches(selector)) found.push(el);
          if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
        }
      };
      walk(document, 0);
      return found;
    };

    const hashOf = (value) => {
      const text = String(value || "");
      let hash = 7;
      for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
      return hash;
    };

    const fields = deepAll(FIELDS);

    // Nur der Aufgabenblock zählt, nicht die ganze Seite: Uhren, Ticker und
    // eigene Protokolle außerhalb der Übung sollen den Abdruck nicht ändern.
    const blocks = new Set();
    for (const el of fields) {
      blocks.add(el.closest("form, fieldset, section, article, li, td") || el.parentElement || document.body);
    }
    let text = "";
    for (const block of blocks) text += `${block.innerText || ""}\n`;
    // Eigene Eingaben in contenteditable-Feldern wieder herausrechnen.
    for (const el of fields) {
      if (!el.isContentEditable) continue;
      const own = String(el.innerText || "").trim();
      if (own) text = text.split(own).join("");
    }
    text = text.replace(/\s+/g, " ").trim();

    // Form der Aufgabe: Art, Name und Beschriftung der Felder, ohne Inhalte.
    const shape = fields
      .map((el) => {
        const label =
          el.getAttribute("aria-label") ||
          (el.labels?.length ? [...el.labels].map((entry) => entry.innerText).join(" ") : "") ||
          el.getAttribute("placeholder") ||
          el.getAttribute("name") ||
          "";
        const options = el.tagName === "SELECT" ? el.options.length : 0;
        return `${el.tagName}|${el.getAttribute("type") || ""}|${el.getAttribute("name") || ""}|${String(label).replace(/\s+/g, " ").trim()}|${options}`;
      })
      .join("~");

    return {
      isTop: window === window.top,
      url: location.href,
      title: document.title,
      length: text.length,
      fields: fields.length,
      hash: hashOf(text),
      shape: hashOf(`${document.title}~${shape}`),
      ready: document.readyState,
    };
  }

  // -------------------------------------------------------------------------
  // Abgabe bestätigen
  // Manche Plattformen (z. B. Helbling) fragen nach „Abgeben“ noch einmal nach.
  // Gesucht wird zuerst in sichtbaren Dialogen; außerhalb eines Dialogs zählen
  // nur eindeutige Wörter wie „Bestätigen“. probe:true sucht nur.
  // -------------------------------------------------------------------------
  function confirmSubmit(options) {
    const probe = Boolean(options?.probe);
    const BLOCK =
      /abmelden|ausloggen|logout|löschen|loeschen|delete|zurücksetzen|zuruecksetzen|reset|verwerfen|abbrechen|cancel|zurück|zurueck|\bback\b|\bnein\b|\bno\b|konto|passwort|bezahlen|kaufen|später|spaeter|bearbeiten|ändern|aendern/i;
    const PRIORITY = [
      /bestätigen|bestaetigen|\bconfirm\b|endgültig|endgueltig|ja,? (jetzt )?abgeben|jetzt abgeben|wirklich abgeben|trotzdem abgeben/i,
      /^\s*(ja|yes)\b|\babgeben\b|\babsenden\b|\babschicken\b|\bsubmit\b|\bsenden\b|\beinreichen\b/i,
      /^\s*(ok|okay|fertig|verstanden|alles klar)\s*!?\s*$/i,
    ];
    const SELECTOR = "button, input[type='submit'], input[type='button'], [role='button'], a[href], .btn";
    const DIALOG =
      "dialog[open], [role='dialog'], [role='alertdialog'], [aria-modal='true'], .modal, [class*='modal'], [class*='Modal'], [class*='dialog'], [class*='Dialog'], [class*='popup'], [class*='Popup'], [class*='overlay'], [class*='Overlay']";

    const clean = (value, max = 160) =>
      String(value ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

    const deepAll = (selector) => {
      const found = [];
      const walk = (root, depth) => {
        if (depth > 6) return;
        for (const el of root.querySelectorAll("*")) {
          if (el.matches(selector)) found.push(el);
          if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
        }
      };
      walk(document, 0);
      return found;
    };

    const isVisible = (el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) !== 0;
    };

    const usable = (el) => el && isVisible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true";

    const textOf = (el) =>
      clean(el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("title") || "");

    // closest() endet an einer Shadow-Grenze; deshalb über den Host weitersuchen.
    const dialogOf = (el) => {
      let node = el;
      while (node) {
        const hit = node.closest?.(DIALOG);
        if (hit) return hit;
        const root = node.getRootNode?.();
        node = root && root.host ? root.host : null;
      }
      return null;
    };

    const nativeDialogs = Number(document.documentElement?.dataset?.faulkobDialogs || 0);
    const dialogs = deepAll(DIALOG).filter(isVisible).length;

    let best = null;
    let bestRank = 99;
    for (const el of deepAll(SELECTOR)) {
      if (!usable(el)) continue;
      const text = textOf(el);
      if (!text || BLOCK.test(text)) continue;
      const found = PRIORITY.findIndex((pattern) => pattern.test(text));
      if (found < 0) continue;
      const inDialog = Boolean(dialogOf(el));
      // Außerhalb eines Dialogs nur eindeutige Bestätigungen, sonst würde der
      // normale „Abgeben“-Knopf ein zweites Mal gedrückt.
      if (!inDialog && found > 0) continue;
      const rank = found + (inDialog ? 0 : 10);
      if (rank >= bestRank) continue;
      best = el;
      bestRank = rank;
    }

    if (!best) {
      return { found: false, clicked: false, rank: 99, dialogs, nativeDialogs, reason: "Keine Rückfrage gefunden.", url: location.href };
    }
    const label = textOf(best) || "Bestätigen";
    if (probe) return { found: true, clicked: false, rank: bestRank, label, dialogs, nativeDialogs, url: location.href };
    best.scrollIntoView({ block: "center" });
    best.click();
    return { found: true, clicked: true, rank: bestRank, label, dialogs, nativeDialogs, url: location.href };
  }

  // -------------------------------------------------------------------------
  // Browser-Rückfragen (window.confirm/alert) für kurze Zeit selbst beantworten.
  // Läuft in der Welt der Seite ("MAIN"), sonst sieht die Seite die Änderung
  // nicht. Nach 20 Sekunden ist alles wieder wie vorher.
  // -------------------------------------------------------------------------
  function armNativeDialogs() {
    const root = document.documentElement;
    if (!root) return { armed: false };
    if (window.__faulkobArmed) return { armed: true, again: true };
    const original = { confirm: window.confirm, alert: window.alert };
    const count = () => {
      root.dataset.faulkobDialogs = String(Number(root.dataset.faulkobDialogs || 0) + 1);
    };
    window.__faulkobArmed = true;
    window.confirm = function () {
      count();
      return true;
    };
    window.alert = function () {
      count();
    };
    setTimeout(() => {
      window.confirm = original.confirm;
      window.alert = original.alert;
      window.__faulkobArmed = false;
    }, 20000);
    return { armed: true };
  }

  // -------------------------------------------------------------------------
  // Export: die ganze Seite so festhalten, wie Faulkob sie sieht.
  // Liefert pro Frame das DOM mit Shadow-DOM (als <template shadowrootmode>),
  // aktuellen Feldwerten, Sichtbarkeit, Bildern, Dialogen und Unterframes.
  // Passwörter und versteckte Felder werden nie mit Wert exportiert.
  // -------------------------------------------------------------------------
  function snapshot() {
    const MAX_HTML = 3_000_000;
    const MAX_SCRIPT = 600;
    const MAX_STYLE = 4000;
    const VOID = new Set([
      "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr",
    ]);
    const SECRET_TYPES = new Set(["password", "hidden"]);

    const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const escAttr = (value) => esc(value).replace(/"/g, "&quot;");
    const shorten = (value, max) => {
      const text = String(value ?? "");
      return text.length > max ? `${text.slice(0, max)}…[${text.length - max} Zeichen gekürzt]` : text;
    };
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
    };
    const visible = (el) => {
      if (typeof el.checkVisibility === "function") return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    let size = 0;
    let truncated = false;
    const out = [];
    const push = (text) => {
      if (truncated) return;
      size += text.length;
      if (size > MAX_HTML) {
        truncated = true;
        out.push("\n<!-- FAULKOB: Export hier abgeschnitten -->");
        return;
      }
      out.push(text);
    };

    const attrsOf = (el) => {
      const tag = el.tagName.toLowerCase();
      const type = String(el.getAttribute("type") || "").toLowerCase();
      const secret = tag === "input" && SECRET_TYPES.has(type);
      const parts = [];
      for (const attr of el.attributes) {
        let value = attr.value;
        if (attr.name === "value" && secret) value = "***";
        if ((attr.name === "src" || attr.name === "href" || attr.name === "srcset") && value.startsWith("data:")) {
          value = shorten(value, 120);
        }
        if (attr.name === "style") value = shorten(value, 400);
        parts.push(`${attr.name}="${escAttr(shorten(value, 2000))}"`);
      }
      // Aktueller Zustand, nicht nur das, was im HTML-Quelltext steht.
      if (tag === "input") {
        if (type === "checkbox" || type === "radio") {
          if (el.checked) parts.push('data-fk-checked="true"');
        } else if (!secret && el.value) {
          parts.push(`data-fk-value="${escAttr(shorten(el.value, 4000))}"`);
        } else if (secret && el.value) {
          parts.push('data-fk-value="***"');
        }
      }
      if (tag === "select" && el.selectedOptions?.[0]) {
        parts.push(`data-fk-selected="${escAttr(shorten(el.selectedOptions[0].text, 200))}"`);
      }
      if (tag === "textarea" && el.value) parts.push(`data-fk-value="${escAttr(shorten(el.value, 8000))}"`);
      if (el.disabled) parts.push('data-fk-disabled="true"');
      if (!visible(el)) parts.push('data-fk-hidden="true"');
      else if (/^(input|textarea|select|button|a|img|svg|canvas|video|audio|iframe|dialog)$/.test(tag) || el.isContentEditable || el.getAttribute("role")) {
        parts.push(`data-fk-box="${rectOf(el).join(",")}"`);
      }
      return parts.length ? ` ${parts.join(" ")}` : "";
    };

    const walk = (node, depth) => {
      if (truncated || depth > 60) return;
      if (node.nodeType === Node.TEXT_NODE) {
        push(esc(node.nodeValue));
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      const tag = el.tagName.toLowerCase();
      push(`<${tag}${attrsOf(el)}>`);
      if (el.shadowRoot) {
        push(`<template shadowrootmode="${el.shadowRoot.mode}">`);
        for (const child of el.shadowRoot.childNodes) walk(child, depth + 1);
        push("</template>");
      }
      if (VOID.has(tag)) return;
      if (tag === "script") {
        push(esc(shorten(el.textContent, MAX_SCRIPT)));
      } else if (tag === "style") {
        push(esc(shorten(el.textContent, MAX_STYLE)));
      } else if (tag === "textarea") {
        push(esc(shorten(el.value, 8000)));
      } else {
        const children = tag === "template" ? el.content.childNodes : el.childNodes;
        for (const child of children) walk(child, depth + 1);
      }
      push(`</${tag}>`);
    };

    if (document.doctype) push(`<!doctype ${document.doctype.name}>\n`);
    if (document.documentElement) walk(document.documentElement, 0);

    const all = [];
    const collect = (root, depth) => {
      if (depth > 6) return;
      for (const el of root.querySelectorAll("*")) {
        all.push(el);
        if (el.shadowRoot) collect(el.shadowRoot, depth + 1);
      }
    };
    collect(document, 0);

    const iframes = all
      .filter((el) => el.tagName === "IFRAME" || el.tagName === "FRAME")
      .slice(0, 40)
      .map((el) => ({
        src: shorten(el.src || el.getAttribute("src") || (el.hasAttribute("srcdoc") ? "about:srcdoc" : "about:blank"), 500),
        name: el.name || "",
        id: el.id || "",
        box: rectOf(el),
        visible: visible(el),
      }));

    const images = [];
    for (const el of all) {
      if (images.length >= 60) break;
      const tag = el.tagName;
      let src = "";
      if (tag === "IMG") src = el.currentSrc || el.src;
      else if (tag === "svg" || tag === "CANVAS" || tag === "VIDEO") src = `<${tag.toLowerCase()}>`;
      else {
        const bg = getComputedStyle(el).backgroundImage;
        if (bg && bg !== "none" && bg.includes("url(")) src = `background: ${bg}`;
      }
      if (!src) continue;
      const box = rectOf(el);
      if (box[2] < 24 || box[3] < 24) continue;
      images.push({
        tag: tag.toLowerCase(),
        src: shorten(src, 500),
        alt: shorten(el.getAttribute("alt") || el.getAttribute("aria-label") || el.getAttribute("title") || "", 200),
        natural: tag === "IMG" ? [el.naturalWidth, el.naturalHeight] : null,
        box,
        visible: visible(el),
      });
    }

    const dialogs = all
      .filter((el) =>
        el.matches(
          "dialog, [role='dialog'], [role='alertdialog'], [aria-modal='true'], [class*='modal'], [class*='Modal'], [class*='dialog'], [class*='Dialog'], [class*='popup'], [class*='Popup'], [class*='overlay'], [class*='Overlay']",
        ),
      )
      .slice(0, 30)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute("role") || "",
        cls: shorten(el.getAttribute("class") || "", 160),
        visible: visible(el),
        text: shorten(String(el.innerText || "").replace(/\s+/g, " ").trim(), 300),
      }));

    return {
      isTop: window === window.top,
      url: location.href,
      title: document.title,
      readyState: document.readyState,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        dpr: window.devicePixelRatio,
        scrollX: Math.round(window.scrollX),
        scrollY: Math.round(window.scrollY),
      },
      text: shorten(document.body?.innerText || "", 40000),
      html: out.join(""),
      truncated,
      elements: all.length,
      shadowRoots: all.filter((el) => el.shadowRoot).length,
      iframes,
      images,
      dialogs,
      nativeDialogs: Number(document.documentElement?.dataset?.faulkobDialogs || 0),
    };
  }

  window.FaulkobPage = { extract, fill, submit, advance, fingerprint, confirmSubmit, armNativeDialogs, snapshot };
})();
