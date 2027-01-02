// 需求反馈 (feedback board): plain floating panel for website feature requests / bug reports.
// Wrapped in a function so its names (setOpen, element, formatTime...) stay private: index.html loads it
// after message-board.js, which has functions with the same names in the shared global scope.
(function () {
  const feedbackTab = document.getElementById("feedback-tab");
  const feedbackPanel = document.getElementById("feedback-panel");
  const feedbackClose = document.getElementById("feedback-close");
  const feedbackForm = document.getElementById("feedback-form");
  const feedbackType = document.getElementById("feedback-type");
  const feedbackContent = document.getElementById("feedback-content");
  const feedbackStatus = document.getElementById("feedback-status");
  const feedbackList = document.getElementById("feedback-list");
  const feedbackLogList = document.getElementById("feedback-log-list");
  const feedbackLogDetails = document.getElementById("feedback-log-details");
  const feedbackApiUrl = window.LULU_API.url("/api/feedback");
  const feedbackCheckApiUrl = window.LULU_API.url("/api/feedback/check");
  const MAX_FEEDBACK_LENGTH = 500;
  const MAX_REASON_LENGTH = 100;
  const MAX_DONE_NOTE_LENGTH = 200;

  const PERSON_NAMES = { lulu: "噜噜", dengdeng: "噔噔" };
  const TYPE_LABELS = { bug: "Bug", feature: "功能建议", other: "其他" };

  let me = null; // who is looking (lulu / dengdeng), from the API

  function personName(key) {
    return PERSON_NAMES[key] || "";
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
  }

  /* ---------- open / close ---------- */

  function setOpen(open) {
    feedbackPanel.classList.toggle("open", open);
    feedbackPanel.setAttribute("aria-hidden", String(!open));
    feedbackTab.setAttribute("aria-expanded", String(open));
  }

  feedbackTab.addEventListener("click", () => setOpen(!feedbackPanel.classList.contains("open")));
  feedbackClose.addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && feedbackPanel.classList.contains("open")) setOpen(false);
  });

  /* ---------- rendering ---------- */

  function feedbackRow(item) {
    const row = element("li", "feedback-item");
    row.dataset.type = item.type;
    if (item.done) row.classList.add("done");

    row.append(element("span", "feedback-type-tag", TYPE_LABELS[item.type] || item.type));
    row.append(element("p", "feedback-text", item.content));

    const metaParts = [`${personName(item.created_by) || "匿名"}提的`, formatTime(item.created_at)];
    if (item.done) metaParts.push(`完成于 ${formatTime(item.done_at)}`);
    row.append(element("div", "feedback-meta", metaParts.filter(Boolean).join(" · ")));
    if (item.done) row.append(doerBadge(item));
    if (item.done && item.done_note) {
      const note = element("p", "feedback-done-note");
      note.append(element("b", "", "完成总结"), document.createTextNode(item.done_note));
      row.append(note);
    }

    const actions = element("div", "feedback-actions");
    const doneButton = element("button", "feedback-done-btn", item.done ? "已完成，点击恢复" : "标记完成");
    doneButton.type = "button";
    const deleteButton = element("button", "feedback-delete-btn", "删除");
    deleteButton.type = "button";
    actions.append(doneButton, deleteButton);
    row.append(actions);

    // Marking done asks what was actually done; deleting asks why. Only one of the two forms is open at a time.
    const doneForm = inlineForm("feedback-done-form", "做了什么（必填）", MAX_DONE_NOTE_LENGTH, "确认完成", note => toggleDone(item.id, true, note, doer.value()));
    const doer = doerPicker();
    doneForm.form.prepend(doer.node);
    const deleteForm = inlineForm("feedback-delete-form", "删除理由（必填）", MAX_REASON_LENGTH, "确认删除", reason => deleteFeedback(item.id, reason));
    row.append(doneForm.form, deleteForm.form);

    doneButton.addEventListener("click", () => {
      if (item.done) {
        toggleDone(item.id, false);
        return;
      }
      deleteForm.close();
      doneForm.open();
    });
    deleteButton.addEventListener("click", () => {
      doneForm.close();
      deleteForm.open();
    });

    return row;
  }

  // 完成者: a badge on finished items. Tapping it switches between 噜噜 and 噔噔 (the summary stays).
  function doerBadge(item) {
    const who = PERSON_NAMES[item.done_by] ? item.done_by : "";
    const badge = element("button", `feedback-doer ${who ? `by-${who}` : "unknown"}`, who ? `✓ ${personName(who)}完成` : "✓ 完成者未记录");
    badge.type = "button";
    const next = who === "lulu" ? "dengdeng" : "lulu";
    badge.title = `点一下改成${personName(next)}完成`;
    badge.setAttribute("aria-label", `${who ? `${personName(who)}完成的` : "还没记录是谁完成的"}，点击改成${personName(next)}`);
    badge.addEventListener("click", () => toggleDone(item.id, true, item.done_note || "已完成", next));
    return badge;
  }

  // Choice of who finished it, shown in the "标记完成" form; starts on whoever is looking.
  function doerPicker() {
    const node = element("div", "feedback-doer-pick");
    node.setAttribute("role", "radiogroup");
    node.setAttribute("aria-label", "完成者");
    node.append(element("span", "", "完成者"));
    let value = me || "lulu";
    const buttons = Object.keys(PERSON_NAMES).map(key => {
      const button = element("button", "", PERSON_NAMES[key]);
      button.type = "button";
      button.setAttribute("role", "radio");
      button.addEventListener("click", () => { value = key; paint(); });
      node.append(button);
      return [key, button];
    });
    const paint = () => buttons.forEach(([key, button]) => {
      button.classList.toggle("active", key === value);
      button.setAttribute("aria-checked", String(key === value));
    });
    paint();
    return { node, value: () => value };
  }

  function inlineForm(className, placeholder, maxLength, submitLabel, onSubmit) {
    const form = element("form", `feedback-inline-form ${className} hidden`);
    const input = element("input");
    input.type = "text";
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    input.required = true;
    const confirmButton = element("button", "", submitLabel);
    confirmButton.type = "submit";
    const cancelButton = element("button", "", "取消");
    cancelButton.type = "button";
    form.append(input, confirmButton, cancelButton);

    const open = () => {
      form.classList.remove("hidden");
      input.focus();
    };
    const close = () => {
      form.classList.add("hidden");
      input.value = "";
    };
    cancelButton.addEventListener("click", close);
    form.addEventListener("submit", event => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) {
        input.focus();
        return;
      }
      onSubmit(value);
    });
    return { form, open, close };
  }

  function logRow(entry) {
    const li = element("li");
    const who = personName(entry.deleted_by) || "";
    const text = `${who ? `${who} ` : ""}删除于 ${formatTime(entry.deleted_at)} · 「${entry.content}」`;
    li.append(element("b", "", TYPE_LABELS[entry.type] || entry.type), document.createTextNode(` ${text} · 理由：${entry.deleted_reason || ""}`));
    return li;
  }

  function render(items, deletedLog) {
    feedbackList.innerHTML = "";
    const pending = items.filter(item => !item.done);
    const done = items.filter(item => item.done);

    if (!items.length) {
      feedbackList.append(element("li", "feedback-empty", "还没有反馈，想到什么都可以写下来。"));
    } else {
      if (pending.length) {
        feedbackList.append(element("li", "feedback-section-title", `待处理 · ${pending.length}`));
        pending.forEach(item => feedbackList.append(feedbackRow(item)));
      }
      if (done.length) {
        feedbackList.append(element("li", "feedback-section-title", `已完成 · ${done.length}`));
        done.forEach(item => feedbackList.append(feedbackRow(item)));
      }
    }

    feedbackLogList.innerHTML = "";
    if (!deletedLog.length) {
      feedbackLogList.append(element("li", "", "还没有删除记录"));
    } else {
      deletedLog.forEach(entry => feedbackLogList.append(logRow(entry)));
    }
    feedbackLogDetails.querySelector("summary").textContent = `已删除记录 · ${deletedLog.length}`;
  }

  /* ---------- data ---------- */

  async function loadFeedback() {
    try {
      const response = await window.LULU_API.request(feedbackApiUrl, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const result = await response.json();
      me = result.me || null;
      render(Array.isArray(result.items) ? result.items : [], Array.isArray(result.deletedLog) ? result.deletedLog : []);
    } catch {
      feedbackList.innerHTML = "";
      feedbackList.append(element("li", "feedback-empty is-error", "暂时无法加载，请检查网络后再试。"));
    }
  }

  async function toggleDone(id, done, note, doneBy) {
    try {
      const response = await window.LULU_API.request(feedbackCheckApiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(done ? { id, done, note, done_by: doneBy } : { id, done })
      });
      const result = await window.LULU_API.readJson(response);
      if (!response.ok) throw new Error(result.error || "操作失败");
      await loadFeedback();
    } catch (error) {
      feedbackStatus.classList.add("is-error");
      feedbackStatus.textContent = error.message || "操作失败，请稍后再试。";
    }
  }

  async function deleteFeedback(id, reason) {
    try {
      const response = await window.LULU_API.request(`${feedbackApiUrl}?id=${encodeURIComponent(id)}&reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
      const result = await window.LULU_API.readJson(response);
      if (!response.ok) throw new Error(result.error || "删除失败");
      await loadFeedback();
    } catch (error) {
      feedbackStatus.classList.add("is-error");
      feedbackStatus.textContent = error.message || "删除失败，请稍后再试。";
    }
  }

  feedbackForm.addEventListener("submit", async event => {
    event.preventDefault();
    const content = feedbackContent.value.trim().slice(0, MAX_FEEDBACK_LENGTH);
    const type = feedbackType.value;
    const button = feedbackForm.querySelector('button[type="submit"]');
    if (!content) {
      feedbackStatus.classList.add("is-error");
      feedbackStatus.textContent = "先写下想反馈的内容吧。";
      feedbackContent.focus();
      return;
    }

    button.disabled = true;
    feedbackStatus.classList.remove("is-error");
    feedbackStatus.textContent = "正在提交……";
    try {
      const response = await window.LULU_API.request(feedbackApiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, content })
      });
      const result = await window.LULU_API.readJson(response);
      if (!response.ok) throw new Error(result.error || "提交失败");
      feedbackContent.value = "";
      feedbackStatus.textContent = "提交好了。";
      await loadFeedback();
    } catch (error) {
      feedbackStatus.classList.add("is-error");
      feedbackStatus.textContent = error.message || "暂时无法提交，请检查网络后再试。";
    } finally {
      button.disabled = false;
    }
  });

  loadFeedback();
})();
