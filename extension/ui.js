// AQX-Effekte für das Popup (aus aqx-starter/assets/aqx/aqx.js übernommen und gekürzt):
//   sky     langsame weiße Punkte hinter dem Panel, reagieren leicht auf die Maus
//   tilt    Glas-Karten neigen sich zur Maus, der Lichtfleck folgt ihr
//   magnet  Akzent-Buttons ziehen sich leicht zur Maus hin
// Reine Optik: Ohne dieses Skript funktioniert das Popup genauso.

(function () {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function sky() {
    const canvas = document.querySelector(".aqx-sky");
    const ctx = canvas && canvas.getContext("2d");
    if (!ctx) return;

    let dots = [];
    let frame = 0;
    let width = 0;
    let height = 0;
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.min(70, Math.floor((width * height) / 3200));
      dots = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: Math.random() * 1.2 + 0.25,
        vx: (Math.random() - 0.5) * 0.1,
        vy: (Math.random() - 0.5) * 0.1,
        a: Math.random() * 0.45 + 0.12,
        z: Math.random() * 0.9 + 0.1,
      }));
      if (reduced) draw();
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#fff";
      px += (tx - px) * 0.04;
      py += (ty - py) * 0.04;
      const scroll = document.scrollingElement ? document.scrollingElement.scrollTop : 0;
      for (const d of dots) {
        if (!reduced) {
          d.x = (d.x + d.vx + width) % width;
          d.y = (d.y + d.vy + height) % height;
        }
        let y = (d.y - scroll * d.z * 0.18) % height;
        if (y < 0) y += height;
        ctx.globalAlpha = d.a;
        ctx.beginPath();
        ctx.arc(d.x + px * d.z * 20, y + py * d.z * 14, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const loop = () => {
      draw();
      frame = requestAnimationFrame(loop);
    };

    // Das Popup wächst mit dem Inhalt – dann muss der Himmel mitwachsen.
    new ResizeObserver(resize).observe(document.documentElement);
    if (!reduced) {
      window.addEventListener(
        "pointermove",
        (event) => {
          tx = event.clientX / width - 0.5;
          ty = event.clientY / height - 0.5;
        },
        { passive: true },
      );
    }
    document.addEventListener("visibilitychange", () => {
      cancelAnimationFrame(frame);
      if (!document.hidden && !reduced) loop();
    });
    resize();
    if (!reduced) loop();
  }

  function tilt() {
    if (reduced) return;
    const MAX = 4;
    document.addEventListener(
      "pointermove",
      (event) => {
        const card = event.target.closest && event.target.closest(".card");
        if (!card || event.pointerType !== "mouse") return;
        const rect = card.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;
        const max = Math.min(MAX, 900 / Math.max(rect.width, rect.height));
        card.style.setProperty("--ry", `${(x * max * 2).toFixed(2)}deg`);
        card.style.setProperty("--rx", `${(-y * max * 2).toFixed(2)}deg`);
        card.style.setProperty("--gx", `${((x + 0.5) * 100).toFixed(1)}%`);
        card.style.setProperty("--gy", `${((y + 0.5) * 100).toFixed(1)}%`);
      },
      { passive: true },
    );
    document.addEventListener(
      "pointerout",
      (event) => {
        const card = event.target.closest && event.target.closest(".card");
        if (!card || card.contains(event.relatedTarget)) return;
        for (const name of ["--rx", "--ry", "--gx", "--gy"]) card.style.removeProperty(name);
      },
      { passive: true },
    );
  }

  function magnet() {
    if (reduced) return;
    for (const button of document.querySelectorAll(".btn-primary")) {
      button.addEventListener("pointermove", (event) => {
        if (button.disabled) return;
        const rect = button.getBoundingClientRect();
        const x = event.clientX - rect.left - rect.width / 2;
        const y = event.clientY - rect.top - rect.height / 2;
        button.style.setProperty("--tx", `${(x * 0.12).toFixed(1)}px`);
        button.style.setProperty("--ty", `${(y * 0.22).toFixed(1)}px`);
      });
      button.addEventListener("pointerleave", () => {
        button.style.removeProperty("--tx");
        button.style.removeProperty("--ty");
      });
    }
  }

  for (const part of [sky, tilt, magnet]) {
    try {
      part();
    } catch (error) {
      console.warn("[faulkob-ui]", part.name, error);
    }
  }
})();
