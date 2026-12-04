// 排版 (desktop home page): rearrange the blocks by hand — move, resize, change the shape, tilt — and save
// the result for both of us (/api/layout?page=home). Phones always use the normal layout.
//
// A layout stores, per block: its centre (cx, cy) as a fraction of the page, its box size (bw, bh) in px as
// measured on the screen it was made on (refW × refH), a zoom (s) and a tilt (r, degrees). On another
// screen the centres follow the page and everything is zoomed by min(width / refW, height / refH), so the
// arrangement keeps its look.
(function () {
  const shell = document.querySelector(".matcha-home .matcha-shell");
  if (!shell || !window.LULU_API) return;
  const api = window.LULU_API;
  const PAGE = "home";
  const CACHE_KEY = "lulu-dengdeng-layout-home";
  const BLOCKS = {
    wish: ["#home-wish-note", "愿望单"],
    board: ["#message-board-tab", "留言板"],
    shelf: ["#home-shelf-note", "书架"],
    clock: [".love-clock", "天数"],
    photos: [".us-door", "照片墙"],
    places: [".places-door", "地图册"],
    food: [".home-food-stamp", "美食地图"],
    trip: [".home-trip-tag", "格鲁吉亚"]
  };
  const HANDLES = ["n", "e", "s", "w", "ne", "nw", "se", "sw", "rotate"];
  const desktop = matchMedia("(min-width:761px)");

  let saved = null; // the layout in use (null = the normal one)
  let draft = null; // the layout being edited
  let editing = false;
  let selected = null;

  const blocks = () => Object.entries(BLOCKS).map(([key, [selector]]) => [key, document.querySelector(selector)]).filter(([, node]) => node);
  const clone = value => JSON.parse(JSON.stringify(value));

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; }
  }
  function writeCache(layout) {
    try {
      if (layout) localStorage.setItem(CACHE_KEY, JSON.stringify(layout));
      else localStorage.removeItem(CACHE_KEY);
    } catch {}
  }

  /* ---------- applying a layout ---------- */

  const STYLE_PROPS = ["position", "left", "top", "right", "bottom", "width", "height", "min-height", "max-width", "margin", "transform", "transform-origin"];

  function zoomFor(layout) {
    return Math.min(shell.clientWidth / layout.refW, shell.clientHeight / layout.refH);
  }

  function apply(layout) {
    const on = Boolean(desktop.matches && layout && layout.items);
    shell.classList.toggle("home-custom", on);
    const W = shell.clientWidth, H = shell.clientHeight, k = on ? zoomFor(layout) : 1;
    blocks().forEach(([key, node]) => {
      const item = on && layout.items[key];
      if (!item) {
        STYLE_PROPS.forEach(prop => node.style.removeProperty(prop));
        node.classList.remove("layout-block");
        return;
      }
      node.classList.add("layout-block");
      const set = (prop, value) => node.style.setProperty(prop, value, "important");
      set("position", "absolute");
      set("left", `${item.cx * W - item.bw / 2}px`);
      set("top", `${item.cy * H - item.bh / 2}px`);
      set("right", "auto");
      set("bottom", "auto");
      set("width", `${item.bw}px`);
      set("height", `${item.bh}px`);
      set("min-height", "0");
      set("max-width", "none");
      set("margin", "0");
      set("transform-origin", "50% 50%");
      set("transform", `rotate(${item.r}deg) scale(${item.s * k})`);
      node.style.setProperty("--layout-inv", String(1 / (item.s * k)));
    });
    window.dispatchEvent(new CustomEvent("home-layout", { detail: { custom: on } }));
  }

  // The blocks as they stand now (the normal layout, or the saved one), as a layout.
  function measure() {
    const W = shell.clientWidth, H = shell.clientHeight;
    const base = shell.getBoundingClientRect();
    const items = {};
    blocks().forEach(([key, node]) => {
      const transform = getComputedStyle(node).transform;
      const matrix = transform && transform !== "none" ? new DOMMatrixReadOnly(transform) : new DOMMatrixReadOnly();
      const scale = Math.hypot(matrix.a, matrix.b) || 1;
      let box = node.getBoundingClientRect(), bw = node.offsetWidth, bh = node.offsetHeight;
      if (key === "clock" && !saved) {
        // The 天数 block normally fills the whole middle of the page; hug its text instead.
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        if (text.width && text.height) {
          box = text;
          bw = text.width / scale + 40;
          bh = text.height / scale + 24;
        }
      }
      items[key] = {
        cx: (box.left + box.width / 2 - base.left) / W,
        cy: (box.top + box.height / 2 - base.top) / H,
        bw,
        bh,
        s: scale / (saved ? zoomFor(saved) : 1),
        r: Math.atan2(matrix.b, matrix.a) * 180 / Math.PI
      };
    });
    return { version: 2, refW: saved ? saved.refW : W, refH: saved ? saved.refH : H, items };
  }

  /* ---------- the editor ---------- */

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "layout-toggle";
  toggle.textContent = "✎ 排版";
  toggle.title = "自己摆放首页上的各个板块";

  const bar = document.createElement("div");
  bar.className = "layout-bar";
  bar.hidden = true;
  bar.innerHTML = `
    <p class="layout-tips">拖动：移动 · 拖四角：放大缩小 · 拖四边：改长宽比 · 拖顶上的圆点：旋转（按住 Shift 对齐 15°）</p>
    <div class="layout-fields">
      <b id="layout-name">点一个板块开始</b>
      <label>大小 <input id="layout-size" type="number" min="20" max="400" step="5" disabled>%</label>
      <label>角度 <input id="layout-angle" type="number" min="-180" max="180" step="0.5" disabled>°</label>
    </div>
    <div class="layout-actions">
      <button type="button" id="layout-reset">恢复默认</button>
      <button type="button" id="layout-cancel">取消</button>
      <button type="button" id="layout-save" class="primary">保存</button>
    </div>
    <p class="layout-status" id="layout-status" role="status" aria-live="polite"></p>`;
  document.body.append(toggle, bar);
  const sizeInput = bar.querySelector("#layout-size");
  const angleInput = bar.querySelector("#layout-angle");
  const statusText = bar.querySelector("#layout-status");

  function addHandles(node) {
    if (node.querySelector(":scope > .layout-handle")) return;
    HANDLES.forEach(handle => {
      const span = document.createElement("span");
      span.className = `layout-handle h-${handle}`;
      span.dataset.handle = handle;
      span.setAttribute("aria-hidden", "true");
      node.append(span);
    });
  }
  function removeHandles() {
    shell.querySelectorAll(".layout-handle").forEach(handle => handle.remove());
  }

  function select(key) {
    selected = key;
    blocks().forEach(([name, node]) => node.classList.toggle("layout-selected", name === key));
    const item = key && draft.items[key];
    bar.querySelector("#layout-name").textContent = key ? BLOCKS[key][1] : "点一个板块开始";
    sizeInput.disabled = angleInput.disabled = !item;
    if (item) {
      sizeInput.value = Math.round(item.s * 100);
      angleInput.value = Math.round(item.r * 10) / 10;
    }
  }

  function startEditing() {
    if (!desktop.matches) return;
    draft = saved ? clone(saved) : measure();
    apply(draft);
    editing = true;
    document.body.classList.add("home-editing");
    blocks().forEach(([, node]) => addHandles(node));
    bar.hidden = false;
    toggle.hidden = true;
    statusText.textContent = "";
    select(null);
  }

  function stopEditing() {
    editing = false;
    draft = null;
    document.body.classList.remove("home-editing");
    removeHandles();
    blocks().forEach(([, node]) => node.classList.remove("layout-selected"));
    bar.hidden = true;
    toggle.hidden = !desktop.matches;
    selected = null;
  }

  toggle.addEventListener("click", startEditing);
  bar.querySelector("#layout-cancel").addEventListener("click", () => { stopEditing(); apply(saved); });

  bar.querySelector("#layout-save").addEventListener("click", async () => {
    const button = bar.querySelector("#layout-save");
    button.disabled = true;
    statusText.textContent = "正在保存…";
    try {
      const response = await api.request("/api/layout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page: PAGE, layout: draft })
      });
      const result = await api.readJson(response);
      if (!response.ok) throw new Error(result.error || "没有保存成功，请稍后再试");
      saved = result.layout;
      statusText.textContent = "";
      writeCache(saved);
      stopEditing();
      apply(saved);
    } catch (error) {
      statusText.textContent = error instanceof TypeError ? "无法连接，请检查网络后再试。" : error.message;
    } finally {
      button.disabled = false;
    }
  });

  bar.querySelector("#layout-reset").addEventListener("click", async () => {
    if (!confirm("恢复成默认排版吗？\n两个人看到的首页都会变回默认的样子。")) return;
    statusText.textContent = "正在恢复…";
    try {
      const response = await api.request(`/api/layout?page=${PAGE}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await api.readJson(response)).error || "没有恢复成功，请稍后再试");
      saved = null;
      writeCache(null);
      stopEditing();
      apply(null);
    } catch (error) {
      statusText.textContent = error instanceof TypeError ? "无法连接，请检查网络后再试。" : error.message;
    }
  });

  sizeInput.addEventListener("input", () => {
    const value = Number(sizeInput.value);
    if (!selected || !Number.isFinite(value)) return;
    draft.items[selected].s = Math.min(4, Math.max(0.2, value / 100));
    apply(draft);
  });
  angleInput.addEventListener("input", () => {
    const value = Number(angleInput.value);
    if (!selected || !Number.isFinite(value)) return;
    draft.items[selected].r = Math.max(-180, Math.min(180, value));
    apply(draft);
  });

  // While editing, a click on a block never opens it.
  shell.addEventListener("click", event => {
    if (editing && event.target.closest(".layout-block")) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  /* ---------- dragging ---------- */

  let gesture = null;
  const normalizeAngle = angle => ((angle + 180) % 360 + 360) % 360 - 180;

  shell.addEventListener("pointerdown", event => {
    if (!editing || event.button !== 0) return;
    const node = event.target.closest(".layout-block");
    if (!node) return;
    const key = blocks().find(([, block]) => block === node)?.[0];
    if (!key) return;
    event.preventDefault();
    select(key);
    const item = draft.items[key];
    const W = shell.clientWidth, H = shell.clientHeight, base = shell.getBoundingClientRect();
    const centre = { x: base.left + item.cx * W, y: base.top + item.cy * H };
    gesture = {
      key, handle: event.target.dataset.handle || "move", start: { x: event.clientX, y: event.clientY },
      item: clone(item), W, H, k: zoomFor(draft), centre,
      startDistance: Math.hypot(event.clientX - centre.x, event.clientY - centre.y) || 1,
      startAngle: Math.atan2(event.clientY - centre.y, event.clientX - centre.x) * 180 / Math.PI
    };
    shell.setPointerCapture(event.pointerId);
  });

  shell.addEventListener("pointermove", event => {
    if (!gesture) return;
    const g = gesture, item = draft.items[g.key], from = g.item;
    const dx = event.clientX - g.start.x, dy = event.clientY - g.start.y;
    const zoom = from.s * g.k;
    const rad = from.r * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    if (g.handle === "move") {
      item.cx = from.cx + dx / g.W;
      item.cy = from.cy + dy / g.H;
    } else if (g.handle === "rotate") {
      const angle = Math.atan2(event.clientY - g.centre.y, event.clientX - g.centre.x) * 180 / Math.PI;
      let r = from.r + (angle - g.startAngle);
      if (event.shiftKey) r = Math.round(r / 15) * 15;
      item.r = Math.round(normalizeAngle(r) * 10) / 10;
    } else if (g.handle.length === 2) {
      // Corners zoom the whole block around its centre.
      const distance = Math.hypot(event.clientX - g.centre.x, event.clientY - g.centre.y);
      item.s = Math.min(4, Math.max(0.2, from.s * distance / g.startDistance));
    } else {
      // Edges change the box's width or height; the opposite edge stays put.
      const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
      if (g.handle === "e" || g.handle === "w") {
        const grow = g.handle === "e" ? lx : -lx;
        const bw = Math.max(60, from.bw + grow / zoom);
        const moved = (bw - from.bw) * zoom * (g.handle === "e" ? 0.5 : -0.5);
        item.bw = bw;
        item.cx = from.cx + moved * cos / g.W;
        item.cy = from.cy + moved * sin / g.H;
      } else {
        const grow = g.handle === "s" ? ly : -ly;
        const bh = Math.max(40, from.bh + grow / zoom);
        const moved = (bh - from.bh) * zoom * (g.handle === "s" ? 0.5 : -0.5);
        item.bh = bh;
        item.cx = from.cx - moved * sin / g.W;
        item.cy = from.cy + moved * cos / g.H;
      }
    }
    apply(draft);
    select(g.key);
  });

  const endGesture = () => { gesture = null; };
  shell.addEventListener("pointerup", endGesture);
  shell.addEventListener("pointercancel", endGesture);

  document.addEventListener("keydown", event => {
    if (!editing) return;
    if (event.key === "Escape") { stopEditing(); apply(saved); }
  });

  /* ---------- start ---------- */

  let frame = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!desktop.matches && editing) { stopEditing(); }
      toggle.hidden = editing || !desktop.matches;
      apply(editing ? draft : saved);
    });
  });

  toggle.hidden = !desktop.matches;
  saved = readCache();
  if (saved) apply(saved);
  api.request(`/api/layout?page=${PAGE}`, { cache: "no-store" })
    .then(response => (response.ok ? response.json() : null))
    .then(data => {
      if (!data || editing) return;
      saved = data.layout && data.layout.version === 2 ? data.layout : null;
      writeCache(saved);
      apply(saved);
    })
    .catch(() => {});
})();
