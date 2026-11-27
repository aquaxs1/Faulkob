// Kleiner, sicherer Markdown-Renderer: baut ausschließlich DOM-Knoten mit
// textContent, nie innerHTML. Modellausgaben können so kein HTML einschleusen.

(function () {
  const INLINE = /(\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\s][^*]*?)\*)/g;

  function appendInline(parent, text) {
    let last = 0;
    for (const match of text.matchAll(INLINE)) {
      if (match.index > last) parent.append(text.slice(last, match.index));
      let node;
      if (match[2] !== undefined) {
        node = document.createElement("strong");
        node.textContent = match[2];
      } else if (match[3] !== undefined) {
        node = document.createElement("code");
        node.textContent = match[3];
      } else {
        node = document.createElement("em");
        node.textContent = match[4];
      }
      parent.append(node);
      last = match.index + match[0].length;
    }
    if (last < text.length) parent.append(text.slice(last));
  }

  function renderMarkdown(container, markdown) {
    container.replaceChildren();
    const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
    let paragraph = [];
    let list = null;

    const flushParagraph = () => {
      if (!paragraph.length) return;
      const p = document.createElement("p");
      paragraph.forEach((line, index) => {
        if (index) p.append(document.createElement("br"));
        appendInline(p, line);
      });
      container.append(p);
      paragraph = [];
    };
    const closeBlocks = () => {
      flushParagraph();
      list = null;
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (/^\s*```/.test(line)) {
        closeBlocks();
        const code = [];
        while (i + 1 < lines.length && !/^\s*```/.test(lines[i + 1])) code.push(lines[++i]);
        i++; // schließende ``` überspringen
        const pre = document.createElement("pre");
        pre.textContent = code.join("\n");
        container.append(pre);
        continue;
      }

      const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
      if (heading) {
        closeBlocks();
        const node = document.createElement(`h${Math.min(heading[1].length + 2, 6)}`);
        appendInline(node, heading[2].replace(/\s*#+\s*$/, ""));
        container.append(node);
        continue;
      }

      if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
        closeBlocks();
        container.append(document.createElement("hr"));
        continue;
      }

      const item = line.match(/^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/);
      if (item) {
        flushParagraph();
        const type = item[1] ? "ol" : "ul";
        if (!list || list.tagName.toLowerCase() !== type) {
          list = document.createElement(type);
          if (type === "ol" && item[1] !== "1") list.start = Number(item[1]);
          container.append(list);
        }
        const li = document.createElement("li");
        appendInline(li, item[2]);
        list.append(li);
        continue;
      }

      if (!line.trim()) {
        closeBlocks();
        continue;
      }

      list = null;
      paragraph.push(line.trim());
    }
    flushParagraph();
  }

  window.renderMarkdown = renderMarkdown;
})();
