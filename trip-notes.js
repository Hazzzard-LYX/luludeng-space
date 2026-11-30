// 行程备忘 on georgia.html: one card per trip day (12.8-12.21), each holding any number of notes
// from either person, stored through /api/trip-notes?trip=georgia.
(function () {
  const TRIP = "georgia";
  const api = window.LULU_API;
  const NAMES = { lulu: "噜噜", dengdeng: "噔噔" };
  const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const daysEl = document.getElementById("notes-days");
  const summaryEl = document.getElementById("notes-summary");

  let notes = [];
  let me = null;
  let days = [];
  let loaded = false;
  const drafts = {}; // unsent text per day, kept across redraws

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

  // Every day from `from` to `to` (YYYY-MM-DD), counted in UTC so time zones can't skip a day.
  function dayRange(from, to) {
    const list = [];
    const end = Date.parse(`${to}T00:00:00Z`);
    for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86400000) list.push(new Date(t).toISOString().slice(0, 10));
    return list;
  }

  function localToday() {
    const now = new Date();
    const pad = number => String(number).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  async function load() {
    const data = await call(`/api/trip-notes?trip=${TRIP}`, { cache: "no-store" });
    notes = Array.isArray(data.notes) ? data.notes : [];
    me = data.me || null;
    days = dayRange(data.from, data.to);
    loaded = true;
    render();
  }

  function dayCard(day, index) {
    const date = new Date(`${day}T00:00:00Z`);
    const card = el("article", "note-day");
    card.id = `day-${day}`;
    if (day === localToday()) card.classList.add("today");

    const head = el("header", "note-day-head");
    const label = el("div");
    label.append(el("b", "", `${date.getUTCMonth() + 1}.${date.getUTCDate()}`), el("span", "", WEEKDAYS[date.getUTCDay()]));
    head.append(label, el("small", "", day === localToday() ? "今天" : `DAY ${index + 1}`));

    const list = el("ul", "note-list");
    const forDay = notes.filter(note => note.day === day);
    if (!forDay.length) list.append(el("li", "note-empty", "还没有备忘"));
    forDay.forEach(note => {
      const item = el("li", `note-item by-${note.created_by || "unknown"}`);
      item.append(el("span", "note-who", NAMES[note.created_by] ? NAMES[note.created_by].slice(0, 1) : "?"), el("p", "", note.text));
      if (me && note.created_by === me) {
        const remove = el("button", "note-remove", "×");
        remove.type = "button";
        remove.setAttribute("aria-label", `删除备忘：${note.text}`);
        remove.addEventListener("click", async () => {
          if (!confirm(`删除这条备忘吗？\n“${note.text}”`)) return;
          try {
            await call(`/api/trip-notes?id=${encodeURIComponent(note.id)}`, { method: "DELETE" });
            await load();
          } catch (error) {
            alert(error.message);
          }
        });
        item.append(remove);
      }
      list.append(item);
    });

    const form = el("form", "note-form");
    const input = el("input");
    input.type = "text";
    input.maxLength = 200;
    input.placeholder = me ? "加一条备忘…" : "没有认出你是谁，只能查看";
    input.disabled = !me;
    input.value = drafts[day] || "";
    input.setAttribute("aria-label", `${date.getUTCMonth() + 1}月${date.getUTCDate()}日的新备忘`);
    input.addEventListener("input", () => { drafts[day] = input.value; });
    const add = el("button", "", "添加");
    add.type = "submit";
    add.disabled = !me;
    form.append(input, add);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      add.disabled = true;
      try {
        await call("/api/trip-notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trip: TRIP, day, text }) });
        drafts[day] = "";
        await load();
        document.querySelector(`#day-${day} .note-form input`)?.focus();
      } catch (error) {
        alert(error.message);
        add.disabled = false;
      }
    });

    card.append(head, list, form);
    return card;
  }

  function render() {
    if (!loaded) return;
    const filled = new Set(notes.map(note => note.day)).size;
    summaryEl.textContent = `${notes.length} 条备忘 · ${filled} / ${days.length} 天`;
    // Keep the caret in the field being typed in when the list redraws.
    const active = document.activeElement && document.activeElement.closest(".note-day");
    const activeDay = active ? active.id : null;
    daysEl.replaceChildren(...days.map(dayCard));
    if (activeDay) document.querySelector(`#${activeDay} .note-form input`)?.focus();
  }

  load().catch(error => daysEl.replaceChildren(el("p", "packing-empty", error.message || "行程备忘暂时打不开，请稍后再试。")));
  // Pick up the other person's notes when coming back to this tab (unless typing).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && loaded && !document.activeElement?.closest(".note-form")) load().catch(() => {});
  });
})();
