// 格鲁吉亚之旅 (georgia.html): the trip's packing list, shared through /api/packing?trip=georgia.
// Either person can add, tick, reassign (tap the owner chip) or remove items.
(function () {
  const TRIP = "georgia";
  const api = window.LULU_API;
  const CATEGORIES = [
    ["docs", "证件与钱", "🛂"],
    ["clothes", "衣物鞋帽", "🧥"],
    ["electronics", "电子设备", "🔌"],
    ["toiletries", "洗漱护肤", "🧴"],
    ["health", "药品健康", "💊"],
    ["other", "其他", "🎒"]
  ];
  const OWNERS = { both: "一起", lulu: "噜噜", dengdeng: "噔噔" };
  const OWNER_ORDER = ["both", "lulu", "dengdeng"];
  const FILTERS = [["all", "全部"], ["todo", "还没装"], ["lulu", "噜噜带"], ["dengdeng", "噔噔带"], ["both", "一起带"]];

  // A starting list for the trip: mountains (Kazbegi) are cold in the evening, Georgia uses
  // European C/F plugs, and the local currency is the lari (GEL).
  const SUGGESTED = [
    ["docs", "护照"], ["docs", "机票 / 行程单"], ["docs", "酒店预订确认"], ["docs", "旅行保险单"],
    ["docs", "护照照片页电子版"], ["docs", "银行卡（Visa / 万事达）"], ["docs", "少量现金（拉里 GEL / 美元）"],
    ["clothes", "保暖外套（山里早晚冷）"], ["clothes", "好走的徒步鞋"], ["clothes", "换洗衣物"], ["clothes", "睡衣"],
    ["clothes", "帽子和墨镜"], ["clothes", "围巾 / 披肩（进教堂可遮头）"],
    ["electronics", "手机和充电线"], ["electronics", "转换插头（欧标 C/F 型）"], ["electronics", "充电宝"],
    ["electronics", "相机和存储卡"], ["electronics", "耳机"], ["electronics", "当地电话卡 / eSIM"],
    ["toiletries", "牙刷牙膏"], ["toiletries", "防晒霜"], ["toiletries", "护肤品"], ["toiletries", "湿纸巾"],
    ["health", "晕车药（山路弯多）"], ["health", "常用药（感冒 / 肠胃）"], ["health", "创可贴"],
    ["other", "水杯"], ["other", "折叠伞"], ["other", "收纳袋"], ["other", "路上的小零食"]
  ];

  const form = document.getElementById("packing-form");
  const textInput = document.getElementById("packing-text");
  const categorySelect = document.getElementById("packing-category");
  const ownerSelect = document.getElementById("packing-owner");
  const statusEl = document.getElementById("packing-status");
  const listEl = document.getElementById("packing-list");
  const filtersEl = document.getElementById("packing-filters");

  let items = [];
  let me = null;
  let filter = "all";
  let loaded = false;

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

  function postJson(path, body) {
    return call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }

  async function load() {
    const data = await call(`/api/packing?trip=${TRIP}`, { cache: "no-store" });
    items = Array.isArray(data.items) ? data.items : [];
    me = data.me || null;
    loaded = true;
    render();
  }

  async function act(promise, successText) {
    try {
      await promise;
      statusEl.textContent = successText || "";
    } catch (error) {
      statusEl.textContent = error.message;
    }
    await load().catch(() => {});
  }

  CATEGORIES.forEach(([value, label, icon]) => categorySelect.append(new Option(`${icon} ${label}`, value)));
  categorySelect.value = "other";
  if (me && OWNERS[me]) ownerSelect.value = me;

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const text = textInput.value.trim();
    if (!text) return;
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      const result = await postJson("/api/packing", { trip: TRIP, items: [{ text, category: categorySelect.value, owner: ownerSelect.value }] });
      statusEl.textContent = result.items.length ? `已加入：${text}` : `清单里已经有“${text}”了`;
      textInput.value = "";
      await load();
    } catch (error) {
      statusEl.textContent = error.message;
    }
    button.disabled = false;
    textInput.focus();
  });

  function progress() {
    const packed = items.filter(item => item.packed).length;
    document.getElementById("packing-progress-text").textContent = items.length
      ? (packed === items.length ? `全部装好啦 · ${packed} / ${items.length}` : `已装 ${packed} / ${items.length}`)
      : "还没有物品";
    document.getElementById("packing-bar").style.width = items.length ? `${(packed / items.length) * 100}%` : "0";
  }

  function renderFilters() {
    filtersEl.replaceChildren(...FILTERS.map(([value, label]) => {
      const count = value === "all" ? items.length
        : value === "todo" ? items.filter(item => !item.packed).length
        : items.filter(item => item.owner === value).length;
      const button = el("button", value === filter ? "active" : "", `${label} ${count}`);
      button.type = "button";
      button.setAttribute("aria-pressed", String(value === filter));
      button.addEventListener("click", () => { filter = value; render(); });
      return button;
    }));
  }

  function tick(item, packed) {
    return act(postJson("/api/packing/update", { id: item.id, packed }));
  }

  // A one-person item has one box (either of us may tick it). A shared item has a box per person:
  // it counts as packed only when both are ticked, and each person can only tick their own.
  function itemRow(item) {
    const row = el("li", item.packed ? "packing-item packed" : "packing-item");
    let label;
    if (item.owner === "both") {
      label = el("div", "packing-check packing-shared");
      const boxes = el("span", "packing-pair");
      ["lulu", "dengdeng"].forEach(person => {
        const checked = Boolean(item[`packed_${person}`]);
        const mine = me === person;
        const box = el("button", `packing-mini${checked ? " on" : ""}${mine ? " mine" : ""}`, OWNERS[person].slice(0, 1));
        box.type = "button";
        box.disabled = !mine;
        box.setAttribute("aria-pressed", String(checked));
        box.setAttribute("aria-label", `${OWNERS[person]}${checked ? "已装好" : "还没装"}${mine ? "，点击切换" : ""}：${item.text}`);
        box.title = mine ? (checked ? "我装好了（点击取消）" : "我装好了就点一下") : `${OWNERS[person]}${checked ? "已装好" : "还没装"}`;
        if (mine) box.addEventListener("click", () => tick(item, !checked));
        boxes.append(box);
      });
      label.append(boxes, el("span", "packing-text", item.text));
      const waiting = ["lulu", "dengdeng"].filter(person => !item[`packed_${person}`]);
      if (!item.packed && waiting.length === 1) label.append(el("small", "packing-by", `等${OWNERS[waiting[0]]}`));
    } else {
      label = el("label", "packing-check");
      const box = el("input");
      box.type = "checkbox";
      box.checked = item.packed;
      box.setAttribute("aria-label", `${item.packed ? "取消已装" : "标记为已装"}：${item.text}`);
      box.addEventListener("change", () => tick(item, box.checked));
      label.append(box, el("span", "packing-box"), el("span", "packing-text", item.text));
      if (item.packed && item.packed_by && item.packed_by !== item.owner) label.append(el("small", "packing-by", `${OWNERS[item.packed_by] || ""}帮忙装的`));
    }

    const owner = el("button", `packing-owner owner-${item.owner}`, OWNERS[item.owner] || "一起");
    owner.type = "button";
    owner.title = "点一下换人";
    owner.setAttribute("aria-label", `谁来带：${OWNERS[item.owner]}，点击切换`);
    owner.addEventListener("click", () => {
      const next = OWNER_ORDER[(OWNER_ORDER.indexOf(item.owner) + 1) % OWNER_ORDER.length];
      act(postJson("/api/packing/update", { id: item.id, owner: next }));
    });

    const remove = el("button", "packing-remove", "×");
    remove.type = "button";
    remove.setAttribute("aria-label", `从清单删除：${item.text}`);
    remove.addEventListener("click", () => {
      if (!confirm(`从清单里删掉“${item.text}”吗？`)) return;
      act(call(`/api/packing?id=${encodeURIComponent(item.id)}`, { method: "DELETE" }));
    });

    row.append(label, owner, remove);
    return row;
  }

  function suggestBox() {
    const box = el("div", "packing-suggest");
    box.append(el("p", "", "行李箱还是空的。可以一件件加，也可以先放入一份为格鲁吉亚准备的推荐清单，再按需要删改。"));
    const button = el("button", "", `放入推荐清单（${SUGGESTED.length} 件）`);
    button.type = "button";
    button.addEventListener("click", async () => {
      button.disabled = true;
      await act(
        postJson("/api/packing", { trip: TRIP, items: SUGGESTED.map(([category, text]) => ({ text, category, owner: "both" })) }),
        "推荐清单已放入，点人名可以分配谁来带"
      );
    });
    box.append(button);
    return box;
  }

  function render() {
    progress();
    renderFilters();
    if (!loaded) return;
    if (!items.length) {
      listEl.replaceChildren(suggestBox());
      return;
    }
    const shown = items.filter(item => filter === "all" ? true : filter === "todo" ? !item.packed : item.owner === filter);
    if (!shown.length) {
      listEl.replaceChildren(el("p", "packing-empty", filter === "todo" ? "都装好啦，可以出发了！" : "这里还没有物品。"));
      return;
    }
    const groups = CATEGORIES.map(([value, label, icon]) => {
      const inGroup = shown.filter(item => item.category === value);
      if (!inGroup.length) return null;
      // Unpacked first, then packed, each in the order they were added.
      inGroup.sort((a, b) => Number(a.packed) - Number(b.packed));
      const section = el("section", "packing-group");
      const done = inGroup.filter(item => item.packed).length;
      const title = el("h3", "", `${icon} ${label}`);
      title.append(el("small", "", `${done} / ${inGroup.length}`));
      const list = el("ul");
      inGroup.forEach(item => list.append(itemRow(item)));
      section.append(title, list);
      return section;
    }).filter(Boolean);
    listEl.replaceChildren(...groups);
  }

  load()
    .then(() => { if (me && OWNERS[me]) ownerSelect.value = me; })
    .catch(error => listEl.replaceChildren(el("p", "packing-empty", error.message || "清单暂时打不开，请稍后再试。")));
  // Pick up the other person's changes when coming back to this tab.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && loaded) load().catch(() => {});
  });
})();
