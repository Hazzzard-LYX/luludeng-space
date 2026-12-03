// 书架 (shelf.html): movies we watched and games we played together, plus ones we want to.
// Stored through /api/shelf; either person can add, edit or take things off the shelf.
(function () {
  const api = window.LULU_API;
  const KINDS = {
    movie: { title: "一起看的电影", icon: "🎬", kicker: "MOVIES", noun: "电影", unit: "部", done: "看过", want: "想看", add: "加一部电影", latin: "MOVIE" },
    game: { title: "一起玩的游戏", icon: "🎮", kicker: "GAMES", noun: "游戏", unit: "个", done: "玩过", want: "想玩", add: "加一个游戏", latin: "GAME" }
  };
  const NAMES = { lulu: "噜噜", dengdeng: "噔噔" };
  const COVER_MAX_SIDE = 1200;

  const dialog = document.getElementById("shelf-dialog");
  const form = document.getElementById("shelf-form");
  const titleInput = document.getElementById("shelf-title");
  const dateInput = document.getElementById("shelf-date");
  const noteInput = document.getElementById("shelf-note");
  const statusBox = form.querySelector(".shelf-status");
  const heartsBox = document.getElementById("shelf-hearts");
  const coverPreview = document.getElementById("shelf-cover-preview");
  const coverInput = document.getElementById("shelf-cover-input");
  const coverRemove = document.getElementById("shelf-cover-remove");
  const statusText = document.getElementById("shelf-status-text");
  const saveButton = document.getElementById("shelf-save");
  const deleteButton = document.getElementById("shelf-delete");

  let items = [];
  let loaded = false;
  const filters = { movie: "all", game: "all" };
  // The open form: { kind, item (null when adding), status, rating, coverFile, coverUrl, dropCover }
  let editing = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  async function call(path, init = {}) {
    const response = await api.request(path, init);
    const data = await api.readJson(response);
    if (!response.ok) throw new Error(data.error || "没有保存成功，请稍后再试");
    return data;
  }

  function today() {
    const now = new Date();
    const pad = number => String(number).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  function hash(text) {
    let value = 2166136261;
    for (const char of text) value = Math.imul(value ^ char.codePointAt(0), 16777619);
    return Math.abs(value);
  }

  /* ---------- shelves ---------- */

  // Without a picture, a cover is drawn from the title: its own colour, the title and the kind's icon.
  function drawnCover(item) {
    const cover = el("span", "shelf-cover drawn");
    const hue = hash(item.title) % 360;
    cover.style.setProperty("--hue", hue);
    cover.append(el("i", "", KINDS[item.kind].icon), el("b", "", item.title));
    return cover;
  }

  function coverOf(item) {
    if (!item.cover) return drawnCover(item);
    const cover = el("span", "shelf-cover");
    const img = el("img");
    img.src = item.cover;
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("error", () => cover.replaceWith(drawnCover(item)));
    cover.append(img);
    return cover;
  }

  function hearts(count) {
    return count ? "♥".repeat(count) + "♡".repeat(5 - count) : "";
  }

  function card(item) {
    const words = KINDS[item.kind];
    const button = el("button", `shelf-item${item.status === "want" ? " want" : ""}`);
    button.type = "button";
    button.setAttribute("aria-label", `${item.title}（${item.status === "want" ? words.want : words.done}），点击查看或修改`);
    button.append(coverOf(item));
    if (item.status === "want") button.append(el("span", "shelf-ribbon", words.want));
    const label = el("span", "shelf-label");
    label.append(el("b", "", item.title));
    const meta = item.status === "done" ? [hearts(item.rating), item.done_on ? item.done_on.slice(0, 7).replace("-", ".") : ""].filter(Boolean).join(" ") : "";
    if (meta) label.append(el("small", "", meta));
    button.append(label);
    button.addEventListener("click", () => openForm(item.kind, item));
    return button;
  }

  function sortItems(list) {
    // Done ones first, newest first (by the date it happened, otherwise when it was added); then the wish list.
    return [...list].sort((a, b) =>
      (a.status === "want") - (b.status === "want") ||
      String(b.done_on || b.created_at).localeCompare(String(a.done_on || a.created_at)));
  }

  function renderSection(kind) {
    const words = KINDS[kind];
    const section = document.getElementById(`shelf-${kind}`);
    const ofKind = items.filter(item => item.kind === kind);
    const done = ofKind.filter(item => item.status === "done").length;

    const head = el("header", "shelf-head");
    const heading = el("div");
    heading.append(el("small", "", words.kicker));
    const title = el("h2", "", `${words.icon} ${words.title}`);
    title.id = `shelf-${kind}-title`;
    heading.append(title, el("p", "shelf-count", loaded ? `${words.done} ${done} ${words.unit} · ${words.want} ${ofKind.length - done} ${words.unit}` : ""));
    const add = el("button", "shelf-add", `＋ ${words.add}`);
    add.type = "button";
    add.addEventListener("click", () => openForm(kind, null));
    head.append(heading, add);

    const chips = el("nav", "shelf-filters");
    chips.setAttribute("aria-label", `筛选${words.noun}`);
    [["all", "全部"], ["done", words.done], ["want", words.want]].forEach(([value, label]) => {
      const chip = el("button", filters[kind] === value ? "active" : "", label);
      chip.type = "button";
      chip.setAttribute("aria-pressed", String(filters[kind] === value));
      chip.addEventListener("click", () => { filters[kind] = value; renderSection(kind); });
      chips.append(chip);
    });

    const shelf = el("div", "shelf-rack");
    const shown = sortItems(ofKind.filter(item => filters[kind] === "all" || item.status === filters[kind]));
    if (!loaded) shelf.append(el("p", "shelf-empty", "正在整理书架……"));
    else if (!shown.length) {
      shelf.append(el("p", "shelf-empty", ofKind.length ? "这一格还空着。" : `书架上还没有${words.noun}。点“＋ ${words.add}”，把第一${words.unit}放上来。`));
    } else shown.forEach(item => shelf.append(card(item)));

    section.replaceChildren(head, chips, shelf);
  }

  function render() {
    renderSection("movie");
    renderSection("game");
  }

  async function load() {
    const data = await call("/api/shelf", { cache: "no-store" });
    items = Array.isArray(data.items) ? data.items : [];
    loaded = true;
    render();
  }

  /* ---------- the form ---------- */

  for (let value = 1; value <= 5; value += 1) {
    const heart = el("button", "", "♥");
    heart.type = "button";
    heart.setAttribute("role", "radio");
    heart.setAttribute("aria-label", `${value} 颗心`);
    heart.addEventListener("click", () => setRating(editing.rating === value ? 0 : value));
    heartsBox.append(heart);
  }

  function setRating(value) {
    editing.rating = value;
    [...heartsBox.children].forEach((heart, index) => {
      heart.classList.toggle("on", index < value);
      heart.setAttribute("aria-checked", String(index + 1 === value));
    });
  }

  function setStatus(value) {
    editing.status = value;
    statusBox.querySelectorAll("button").forEach(button => {
      const on = button.dataset.status === value;
      button.classList.toggle("active", on);
      button.setAttribute("aria-checked", String(on));
    });
    form.querySelectorAll(".shelf-done-only").forEach(node => { node.hidden = value !== "done"; });
  }
  statusBox.querySelectorAll("button").forEach(button => {
    button.setAttribute("role", "radio");
    button.addEventListener("click", () => setStatus(button.dataset.status));
  });

  function showCover() {
    const current = editing.coverUrl || (!editing.dropCover && editing.item && editing.item.cover) || "";
    coverPreview.replaceChildren();
    if (current) {
      const frame = el("span", "shelf-cover");
      const img = el("img");
      img.src = current;
      img.alt = "封面";
      frame.append(img);
      coverPreview.append(frame);
    } else {
      coverPreview.append(drawnCover({ kind: editing.kind, title: titleInput.value.trim() || KINDS[editing.kind].noun }));
    }
    coverRemove.hidden = !current;
  }

  function useCoverFile(file) {
    if (!file || !(file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(file.name))) {
      statusText.textContent = "封面需要是一张图片。";
      return;
    }
    if (editing.coverUrl) URL.revokeObjectURL(editing.coverUrl);
    editing.coverFile = file;
    editing.coverUrl = URL.createObjectURL(file);
    editing.dropCover = false;
    statusText.textContent = "";
    showCover();
  }

  coverInput.addEventListener("change", () => {
    if (coverInput.files[0]) useCoverFile(coverInput.files[0]);
    coverInput.value = "";
  });
  coverRemove.addEventListener("click", () => {
    if (editing.coverUrl) URL.revokeObjectURL(editing.coverUrl);
    editing.coverFile = null;
    editing.coverUrl = "";
    editing.dropCover = true;
    showCover();
  });
  titleInput.addEventListener("input", () => { if (!coverPreview.querySelector("img")) showCover(); });
  // Paste or drop a picture anywhere in the open form to use it as the cover.
  dialog.addEventListener("paste", event => {
    const file = [...(event.clipboardData?.files || [])].find(item => item.type.startsWith("image/"));
    if (!file || event.clipboardData.getData("text/plain")) return;
    event.preventDefault();
    useCoverFile(file);
  });
  dialog.addEventListener("dragover", event => { if ([...(event.dataTransfer?.types || [])].includes("Files")) event.preventDefault(); });
  dialog.addEventListener("drop", event => {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    event.preventDefault();
    useCoverFile(file);
  });

  function openForm(kind, item) {
    const words = KINDS[kind];
    if (editing && editing.coverUrl) URL.revokeObjectURL(editing.coverUrl);
    editing = { kind, item, status: item ? item.status : "done", rating: 0, coverFile: null, coverUrl: "", dropCover: false };
    document.getElementById("shelf-form-kicker").textContent = words.latin;
    document.getElementById("shelf-form-title").textContent = item ? item.title : words.add;
    statusBox.querySelector('[data-status="done"]').textContent = words.done;
    statusBox.querySelector('[data-status="want"]').textContent = words.want;
    titleInput.value = item ? item.title : "";
    titleInput.placeholder = kind === "movie" ? "比如：海街日记" : "比如：双人成行";
    dateInput.value = item ? item.done_on || "" : today();
    noteInput.value = item ? item.note || "" : "";
    noteInput.placeholder = kind === "movie" ? "最喜欢的一幕、一句台词……" : "最好笑的一关、谁总是拖后腿……";
    setStatus(editing.status);
    setRating(item ? item.rating || 0 : 0);
    const who = item && NAMES[item.created_by] ? `${NAMES[item.created_by]}放上来的` : "";
    statusText.textContent = who;
    saveButton.textContent = item ? "保存修改" : "放上书架";
    saveButton.disabled = false;
    deleteButton.hidden = !item;
    showCover();
    dialog.showModal();
    if (!item) titleInput.focus();
  }

  // Shrink big pictures before uploading (posters and screenshots don't need more than 1200 px).
  async function shrink(file) {
    if (file.type === "image/gif") return file;
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      const scale = Math.min(1, COVER_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.88));
      return blob ? new File([blob], "cover.jpg", { type: "image/jpeg" }) : file;
    } catch {
      return file;
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (!title) { statusText.textContent = "先写上名字吧。"; titleInput.focus(); return; }
    const fields = {
      kind: editing.kind,
      title,
      status: editing.status,
      done_on: editing.status === "done" ? dateInput.value || null : null,
      rating: editing.status === "done" && editing.rating ? editing.rating : null,
      note: noteInput.value.trim()
    };
    const current = editing;
    saveButton.disabled = true;
    statusText.textContent = "正在保存…";
    try {
      let id = current.item && current.item.id;
      if (id) await call("/api/shelf/update", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...fields }) });
      else id = (await call("/api/shelf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) })).item.id;
      let warning = "";
      if (current.coverFile) {
        statusText.textContent = "正在上传封面…";
        try {
          const file = await shrink(current.coverFile);
          await call(`/api/shelf/cover?id=${encodeURIComponent(id)}&filename=${encodeURIComponent(file.name)}`, {
            method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file
          });
        } catch (error) {
          warning = `已经放上书架，但封面没有传上去：${error instanceof TypeError ? "网络连接失败" : error.message}`;
        }
      } else if (current.dropCover && current.item && current.item.cover) {
        await call(`/api/shelf/cover?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      }
      await load();
      if (warning) {
        statusText.textContent = warning;
        current.item = items.find(item => item.id === id) || current.item;
        deleteButton.hidden = false;
        saveButton.textContent = "保存修改";
        saveButton.disabled = false;
        return;
      }
      dialog.close();
    } catch (error) {
      statusText.textContent = error instanceof TypeError ? "无法连接，请检查网络后再试。" : error.message;
      saveButton.disabled = false;
    }
  });

  deleteButton.addEventListener("click", async () => {
    const item = editing && editing.item;
    if (!item || !confirm(`把“${item.title}”从书架上拿下来吗？`)) return;
    deleteButton.disabled = true;
    try {
      await call(`/api/shelf?id=${encodeURIComponent(item.id)}`, { method: "DELETE" });
      dialog.close();
      await load();
    } catch (error) {
      statusText.textContent = error.message;
    } finally {
      deleteButton.disabled = false;
    }
  });

  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => {
    if (editing && editing.coverUrl) URL.revokeObjectURL(editing.coverUrl);
  });

  render();
  load().catch(error => {
    ["movie", "game"].forEach(kind => {
      document.querySelector(`#shelf-${kind} .shelf-rack`)?.replaceChildren(el("p", "shelf-empty", error.message || "书架暂时打不开，请稍后再试。"));
    });
  });
  // Pick up the other person's changes when coming back to this tab.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && loaded && !dialog.open) load().catch(() => {});
  });
})();
