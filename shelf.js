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
  const scoresBox = document.getElementById("shelf-scores");
  const coverPreview = document.getElementById("shelf-cover-preview");
  const coverInput = document.getElementById("shelf-cover-input");
  const coverRemove = document.getElementById("shelf-cover-remove");
  const statusText = document.getElementById("shelf-status-text");
  const saveButton = document.getElementById("shelf-save");
  const deleteButton = document.getElementById("shelf-delete");

  let items = [];
  let me = null; // lulu / dengdeng: whose score this browser may set
  let loaded = false;
  const filters = { movie: "all", game: "all" };
  // The open form: { kind, item (null when adding), status, myScore, scorePicker, coverFile, coverUrl, dropCover }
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

  /* ---------- play months (games) ---------- */

  const pad2 = number => String(number).padStart(2, "0");
  const monthIndex = key => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1;
  const monthOf = index => `${Math.floor(index / 12)}-${pad2(index % 12 + 1)}`;
  const playMonthsOf = item => (item && item.play_months ? item.play_months.split(",").filter(Boolean) : []);

  // Months in short, runs joined up: 2026.03–05、2026.08、2025.11–2026.02. With `limit`, only that
  // many runs and then "等 N 个月".
  function formatMonths(months, limit = Infinity) {
    const sorted = [...new Set(months)].map(monthIndex).sort((a, b) => a - b);
    const runs = [];
    sorted.forEach(index => {
      const last = runs[runs.length - 1];
      if (last && index === last[1] + 1) last[1] = index;
      else runs.push([index, index]);
    });
    const show = index => monthOf(index).replace("-", ".");
    const text = runs.slice(0, limit).map(([from, to]) => {
      if (from === to) return show(from);
      return Math.floor(from / 12) === Math.floor(to / 12) ? `${show(from)}–${pad2(to % 12 + 1)}` : `${show(from)}–${show(to)}`;
    }).join("、");
    return runs.length > limit ? `${text} 等 ${sorted.length} 个月` : text;
  }

  function hash(text) {
    let value = 2166136261;
    for (const char of text) value = Math.imul(value ^ char.codePointAt(0), 16777619);
    return Math.abs(value);
  }

  /* ---------- scores ---------- */
  // Each of us scores 0.1-5.0. Stars show the nearest half star (x.3-x.7 → x.5, 4.8 rounds up to 5);
  // the exact score is written next to them.

  const starsFor = score => Math.round(score * 2) / 2;
  const formatScore = score => Number(score).toFixed(1);

  function fillStars(fills, score) {
    const shown = score ? starsFor(score) : 0;
    fills.forEach((fill, index) => { fill.style.width = `${Math.max(0, Math.min(1, shown - index)) * 100}%`; });
  }

  function starRow(score, className = "shelf-stars") {
    const row = el("span", className);
    const fills = [];
    for (let index = 0; index < 5; index += 1) {
      const star = el("span", "shelf-star");
      const fill = el("span", "shelf-star-fill");
      fills.push(fill);
      star.append(fill);
      row.append(star);
    }
    fillStars(fills, score);
    return row;
  }

  // Tap or drag along the stars: a star's left half gives x.5, its right half a whole star.
  // Then fine-tune with the chips (4.5 → 4.3 … 4.7). Tapping the current value clears it.
  function scorePicker(initial, onChange) {
    let value = initial || 0;
    const node = el("div", "shelf-picker");
    const track = el("span", "shelf-picker-track");
    const fills = [];
    for (let index = 0; index < 5; index += 1) {
      const star = el("span", "shelf-star");
      const fill = el("span", "shelf-star-fill");
      fills.push(fill);
      star.append(fill);
      [index + 0.5, index + 1].forEach((step, half) => {
        const button = el("button", half ? "right" : "left");
        button.type = "button";
        button.setAttribute("aria-label", `${step} 颗星`);
        button.addEventListener("click", () => set(value === step ? 0 : step));
        star.append(button);
      });
      track.append(star);
    }
    const label = el("b", "shelf-picker-value");
    const chips = el("div", "shelf-chips");
    node.append(track, label, chips);

    function paint(shown) {
      fillStars(fills, shown);
      label.textContent = shown ? formatScore(shown) : "未打分";
      label.classList.toggle("empty", !shown);
    }
    function renderChips() {
      chips.replaceChildren();
      if (!value) return;
      const base = starsFor(value);
      for (let step = -2; step <= 2; step += 1) {
        const option = Math.round((base + step / 10) * 10) / 10;
        if (option < 0.1 || option > 5) continue;
        const chip = el("button", option === value ? "active" : "", formatScore(option));
        chip.type = "button";
        chip.setAttribute("aria-pressed", String(option === value));
        chip.addEventListener("click", () => set(option));
        chips.append(chip);
      }
    }
    function set(next) {
      value = next ? Math.round(next * 10) / 10 : 0;
      paint(value);
      renderChips();
      onChange(value);
    }
    const at = clientX => {
      const stars = [...track.children];
      for (let index = 0; index < stars.length; index += 1) {
        const box = stars[index].getBoundingClientRect();
        if (clientX < box.left + box.width / 2) return index + 0.5;
        if (clientX <= box.right + 2) return index + 1;
      }
      return 5;
    };
    let drag = null;
    track.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault();
      track.setPointerCapture(event.pointerId);
      drag = { start: at(event.clientX), moved: false };
      paint(drag.start);
    });
    track.addEventListener("pointermove", event => {
      const step = at(event.clientX);
      if (drag && step !== drag.start) drag.moved = true;
      if (drag || event.pointerType === "mouse") paint(step);
    });
    track.addEventListener("pointerup", event => {
      if (!drag) return;
      const step = at(event.clientX);
      set(!drag.moved && step === value ? 0 : step);
      drag = null;
    });
    track.addEventListener("pointercancel", () => { drag = null; paint(value); });
    track.addEventListener("pointerleave", () => { if (!drag) paint(value); });
    paint(value);
    renderChips();
    return node;
  }

  // The two score lines on a card: 噜 4.3 · 噔 4.8.
  function scoreLine(item) {
    return Object.keys(NAMES)
      .filter(person => item[`score_${person}`])
      .map(person => `${NAMES[person].slice(0, 1)} ${formatScore(item[`score_${person}`])}`)
      .join(" · ");
  }

  function averageScore(item) {
    const scores = Object.keys(NAMES).map(person => item[`score_${person}`]).filter(Boolean);
    return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0;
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


  function card(item) {
    const words = KINDS[item.kind];
    const button = el("button", `shelf-item${item.status === "want" ? " want" : ""}`);
    button.type = "button";
    button.setAttribute("aria-label", `${item.title}（${item.status === "want" ? words.want : words.done}），点击查看或修改`);
    button.append(coverOf(item));
    if (item.status === "want") button.append(el("span", "shelf-ribbon", words.want));
    const label = el("span", "shelf-label");
    label.append(el("b", "", item.title));
    if (item.status === "done") {
      const average = averageScore(item);
      if (average) label.append(starRow(average, "shelf-stars small"));
      const scores = scoreLine(item);
      if (scores) label.append(el("small", "", scores));
      const months = item.kind === "game" ? playMonthsOf(item) : [];
      if (months.length) label.append(el("small", "shelf-date", formatMonths(months, 2)));
      else if (item.done_on) label.append(el("small", "shelf-date", item.done_on.slice(0, 7).replace("-", ".")));
    }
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
    me = data.me || null;
    loaded = true;
    render();
  }

  /* ---------- the form ---------- */

  // One line per person: your own is a picker, the other's is shown as it is.
  function renderScores() {
    const item = editing.item;
    scoresBox.replaceChildren(el("span", "shelf-scores-title", "评分"));
    Object.keys(NAMES).forEach(person => {
      const row = el("div", `shelf-score-row by-${person}`);
      row.append(el("span", "shelf-score-who", NAMES[person]));
      if (person === me) {
        row.append(scorePicker(editing.myScore, value => { editing.myScore = value; editing.scoreChanged = true; }));
      } else {
        const score = item ? item[`score_${person}`] : null;
        const shown = el("span", "shelf-score-other");
        shown.append(starRow(score), el("b", score ? "" : "empty", score ? formatScore(score) : "还没打分"));
        row.append(shown);
      }
      scoresBox.append(row);
    });
    if (!me) scoresBox.append(el("p", "shelf-hint", "没有认出你是谁，只能查看评分。"));
  }
  function setStatus(value) {
    editing.status = value;
    statusBox.querySelectorAll("button").forEach(button => {
      const on = button.dataset.status === value;
      button.classList.toggle("active", on);
      button.setAttribute("aria-checked", String(on));
    });
    // The date is for movies, the months for games.
    form.querySelectorAll(".shelf-done-only").forEach(node => {
      node.hidden = value !== "done" || Boolean(node.dataset.kind && node.dataset.kind !== editing.kind);
    });
  }

  // Games: which months we played. Click months one by one, drag across a run of them, or Shift-click
  // to fill in everything since the month clicked before; ‹ › go to other years.
  const monthsBox = document.getElementById("shelf-months");
  const monthHead = el("div", "shelf-month-head");
  const prevYear = el("button", "shelf-month-step", "‹");
  const nextYear = el("button", "shelf-month-step", "›");
  const yearLabel = el("b", "shelf-month-year");
  prevYear.type = nextYear.type = "button";
  prevYear.setAttribute("aria-label", "上一年");
  nextYear.setAttribute("aria-label", "下一年");
  monthHead.append(el("span", "", "玩的月份"), prevYear, yearLabel, nextYear);
  const monthGrid = el("div", "shelf-month-grid");
  const monthButtons = Array.from({ length: 12 }, (_, index) => {
    const button = el("button", "shelf-month", `${index + 1}月`);
    button.type = "button";
    monthGrid.append(button);
    return button;
  });
  const monthFoot = el("div", "shelf-month-foot");
  const monthSummary = el("span", "shelf-month-summary");
  const clearMonths = el("button", "shelf-link", "清空");
  clearMonths.type = "button";
  monthFoot.append(monthSummary, clearMonths);
  monthsBox.append(monthHead, monthGrid, monthFoot, el("p", "shelf-hint", "连续的几个月可以按住拖过去，或者按住 Shift 点首尾两个月"));

  let picked = new Set();
  let shownYear = new Date().getFullYear();
  let lastMonth = null;
  let painting = null; // while dragging: true = adding months, false = taking them off
  let pointerPicked = false; // the click that follows a pointerdown was already handled there

  function renderMonths() {
    yearLabel.textContent = `${shownYear} 年`;
    monthButtons.forEach((button, index) => {
      const on = picked.has(`${shownYear}-${pad2(index + 1)}`);
      button.classList.toggle("active", on);
      button.setAttribute("aria-pressed", String(on));
      button.setAttribute("aria-label", `${shownYear} 年 ${index + 1} 月`);
    });
    const before = [...picked].filter(key => Number(key.slice(0, 4)) < shownYear).length;
    const after = [...picked].filter(key => Number(key.slice(0, 4)) > shownYear).length;
    prevYear.classList.toggle("has-picks", before > 0);
    nextYear.classList.toggle("has-picks", after > 0);
    monthSummary.textContent = picked.size ? `${formatMonths([...picked])}（共 ${picked.size} 个月）` : "还没选月份";
    clearMonths.hidden = !picked.size;
  }

  function setMonth(key, on) {
    if (on) picked.add(key);
    else picked.delete(key);
  }

  function monthAt(x, y) {
    const button = document.elementFromPoint(x, y)?.closest(".shelf-month");
    const index = monthButtons.indexOf(button);
    return index < 0 ? null : `${shownYear}-${pad2(index + 1)}`;
  }

  monthGrid.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    const key = monthAt(event.clientX, event.clientY);
    if (!key) return;
    event.preventDefault();
    pointerPicked = true;
    if (event.shiftKey && lastMonth) {
      const [from, to] = [monthIndex(lastMonth), monthIndex(key)].sort((a, b) => a - b);
      for (let index = from; index <= to; index += 1) picked.add(monthOf(index));
    } else {
      painting = !picked.has(key);
      setMonth(key, painting);
    }
    lastMonth = key;
    renderMonths();
  });
  monthGrid.addEventListener("pointermove", event => {
    if (painting === null) return;
    const key = monthAt(event.clientX, event.clientY);
    if (!key || picked.has(key) === painting) return;
    setMonth(key, painting);
    lastMonth = key;
    renderMonths();
  });
  // The click comes right after pointerup; after that a click is from the keyboard again.
  window.addEventListener("pointerup", () => { painting = null; setTimeout(() => { pointerPicked = false; }, 0); });
  window.addEventListener("pointercancel", () => { painting = null; });
  // Keyboard (Enter / Space): one month at a time. Mouse and touch are handled on pointerdown.
  monthButtons.forEach((button, index) => button.addEventListener("click", event => {
    if (pointerPicked) { pointerPicked = false; return; }
    const key = `${shownYear}-${pad2(index + 1)}`;
    setMonth(key, !picked.has(key));
    lastMonth = key;
    renderMonths();
  }));
  prevYear.addEventListener("click", () => { shownYear -= 1; renderMonths(); });
  nextYear.addEventListener("click", () => { shownYear += 1; renderMonths(); });
  clearMonths.addEventListener("click", () => { picked.clear(); lastMonth = null; renderMonths(); });

  function openMonths(item) {
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
    // Games saved before months existed have a single date: start from its month.
    const months = item ? playMonthsOf(item) : [thisMonth];
    if (item && !months.length && item.done_on) months.push(item.done_on.slice(0, 7));
    picked = new Set(months);
    lastMonth = null;
    painting = null;
    const newest = [...picked].sort().pop();
    shownYear = newest ? Number(newest.slice(0, 4)) : now.getFullYear();
    renderMonths();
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
    editing = { kind, item, status: item ? item.status : "done", myScore: item && me ? item[`score_${me}`] || 0 : 0, scoreChanged: false, coverFile: null, coverUrl: "", dropCover: false };
    document.getElementById("shelf-form-kicker").textContent = words.latin;
    document.getElementById("shelf-form-title").textContent = item ? item.title : words.add;
    statusBox.querySelector('[data-status="done"]').textContent = words.done;
    statusBox.querySelector('[data-status="want"]').textContent = words.want;
    titleInput.value = item ? item.title : "";
    titleInput.placeholder = kind === "movie" ? "比如：海街日记" : "比如：双人成行";
    dateInput.value = item ? item.done_on || "" : today();
    openMonths(item);
    noteInput.value = item ? item.note || "" : "";
    noteInput.placeholder = kind === "movie" ? "最喜欢的一幕、一句台词……" : "最好笑的一关、谁总是拖后腿……";
    setStatus(editing.status);
    renderScores();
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
      note: noteInput.value.trim()
    };
    if (editing.kind === "game") {
      fields.done_on = null;
      fields.play_months = editing.status === "done" ? [...picked].sort() : [];
    }
    // Send my score only when I changed it (or when adding), so saving never clears it by accident.
    if (me && editing.status === "done" && (editing.scoreChanged || !editing.item)) fields.my_score = editing.myScore || null;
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
