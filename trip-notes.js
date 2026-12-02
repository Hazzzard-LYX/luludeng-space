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
  let busy = false; // a note or its photos are being saved
  const drafts = {}; // unsent text per day, kept across redraws
  const pending = {}; // chosen but unsent photos per day: [{ file, url }]
  const MAX_PHOTOS = 9;
  const PHOTO_MAX_SIDE = 2048;
  const PHOTO_ONLY_TEXT = "📷"; // stored as the text of a note that is just photos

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

  /* ---------- photos ---------- */

  function isImage(file) {
    return file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(file.name);
  }

  // Phone photos are several MB; shrink to at most 2048 px JPEG before uploading.
  async function shrink(file) {
    if (file.type === "image/gif") return file;
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff"; // transparent areas would otherwise turn black
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.88));
      return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
    } catch {
      return file; // the server checks the format
    }
  }

  // Uploads one after another; returns the files that didn't make it, with the last error.
  async function uploadPhotos(noteId, files, onProgress) {
    const failed = [];
    let message = "";
    for (const [index, file] of files.entries()) {
      onProgress(`${index + 1}/${files.length}`);
      try {
        const ready = await shrink(file);
        await call(`/api/trip-notes/photos?note=${encodeURIComponent(noteId)}&filename=${encodeURIComponent(ready.name)}`, {
          method: "POST",
          headers: { "Content-Type": ready.type || "application/octet-stream" },
          body: ready
        });
      } catch (error) {
        failed.push(file);
        message = error instanceof TypeError ? "网络连接失败" : error.message;
      }
    }
    return { failed, message };
  }

  function photoPicker(className, label, text, onFiles) {
    const wrap = el("label", className, text);
    wrap.title = label;
    const input = el("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.setAttribute("aria-label", label);
    input.addEventListener("change", () => {
      const files = [...input.files].filter(isImage);
      input.value = "";
      if (files.length) onFiles(files);
    });
    wrap.append(input);
    return wrap;
  }

  // Full-size view; the author can delete the photo from here.
  const viewer = el("dialog", "note-viewer");
  document.body.append(viewer);
  viewer.addEventListener("click", event => { if (event.target === viewer) viewer.close(); });
  function openPhoto(note, photo) {
    const img = el("img");
    img.src = photo.src;
    img.alt = note.text;
    const bar = el("div", "note-viewer-bar");
    if (me && note.created_by === me) {
      const remove = el("button", "", "删除图片");
      remove.type = "button";
      remove.addEventListener("click", async () => {
        if (!confirm("删除这张图片吗？")) return;
        remove.disabled = true;
        try {
          // A note that was only this photo goes with it.
          const last = note.photos.length === 1 && note.text === PHOTO_ONLY_TEXT;
          await call(last ? `/api/trip-notes?id=${encodeURIComponent(note.id)}` : `/api/trip-notes/photos?id=${encodeURIComponent(photo.id)}`, { method: "DELETE" });
          viewer.close();
          await load();
        } catch (error) {
          alert(error.message);
          remove.disabled = false;
        }
      });
      bar.append(remove);
    }
    const close = el("button", "", "关闭");
    close.type = "button";
    close.addEventListener("click", () => viewer.close());
    bar.append(close);
    viewer.replaceChildren(img, bar);
    viewer.showModal();
  }

  function photoStrip(note) {
    const strip = el("div", "note-photos");
    note.photos.forEach((photo, index) => {
      const button = el("button");
      button.type = "button";
      button.setAttribute("aria-label", `查看第 ${index + 1} 张图片`);
      const img = el("img");
      img.src = photo.src;
      img.alt = "";
      img.loading = "lazy";
      button.append(img);
      button.addEventListener("click", () => openPhoto(note, photo));
      strip.append(button);
    });
    return strip;
  }

  // Photos waiting to be sent with the next note of that day.
  function choosePhotos(day, files) {
    if (busy) { alert("上一条还在保存，请稍等再加图片。"); return; }
    const all = [...(pending[day] || []), ...files.map(file => ({ file, url: URL.createObjectURL(file) }))];
    if (all.length > MAX_PHOTOS) alert(`每条备忘最多 ${MAX_PHOTOS} 张图片，多出来的没有加上。`);
    all.slice(MAX_PHOTOS).forEach(item => URL.revokeObjectURL(item.url));
    pending[day] = all.slice(0, MAX_PHOTOS);
    render();
  }

  async function addToNote(note, files) {
    if (busy) return;
    const room = MAX_PHOTOS - note.photos.length;
    if (files.length > room) alert(`每条备忘最多 ${MAX_PHOTOS} 张图片，这次只加前 ${room} 张。`);
    busy = true;
    try {
      const { failed, message } = await uploadPhotos(note.id, files.slice(0, room), progress => { summaryEl.textContent = `正在上传图片 ${progress}…`; });
      if (failed.length) alert(`有 ${failed.length} 张图片没有上传成功：${message}`);
    } finally {
      busy = false;
      await load().catch(() => {});
    }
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
      note.photos = Array.isArray(note.photos) ? note.photos : [];
      const body = el("div", "note-body");
      if (note.text !== PHOTO_ONLY_TEXT || !note.photos.length) body.append(el("p", "", note.text));
      if (note.photos.length) body.append(photoStrip(note));
      item.append(el("span", "note-who", NAMES[note.created_by] ? NAMES[note.created_by].slice(0, 1) : "?"), body);
      if (me && note.created_by === me) {
        if (note.photos.length < MAX_PHOTOS) item.append(photoPicker("note-add-photo", "给这条备忘加图片", "＋图", files => addToNote(note, files)));
        const remove = el("button", "note-remove", "×");
        remove.type = "button";
        remove.setAttribute("aria-label", `删除备忘：${note.text}`);
        remove.addEventListener("click", async () => {
          if (!confirm(`删除这条备忘吗？\n“${note.text}”${note.photos.length ? `\n里面的 ${note.photos.length} 张图片也会一起删除。` : ""}`)) return;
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
    input.placeholder = me ? "加一条备忘，可粘贴图片…" : "没有认出你是谁，只能查看";
    input.disabled = !me;
    input.value = drafts[day] || "";
    input.setAttribute("aria-label", `${date.getUTCMonth() + 1}月${date.getUTCDate()}日的新备忘`);
    input.addEventListener("input", () => { drafts[day] = input.value; });
    const chosen = pending[day] || [];
    const pick = photoPicker("note-pick", "选择图片", "图片", files => choosePhotos(day, files));
    // Paste a screenshot or a copied picture right into the text field. Clipboards that also carry text
    // (copied from Word or a table, say) paste the text as usual.
    input.addEventListener("paste", event => {
      const files = [...(event.clipboardData?.files || [])].filter(isImage);
      if (!files.length || event.clipboardData.getData("text/plain")) return;
      event.preventDefault();
      choosePhotos(day, files);
    });
    pick.querySelector("input").disabled = !me;
    pick.classList.toggle("disabled", !me);
    const add = el("button", "", "添加");
    add.type = "submit";
    add.disabled = !me || busy;
    form.append(input, pick, add);

    const previews = el("div", "note-previews");
    chosen.forEach((item, at) => {
      const tile = el("span");
      const img = el("img");
      img.src = item.url;
      img.alt = "";
      const drop = el("button", "", "×");
      drop.type = "button";
      drop.setAttribute("aria-label", `不要第 ${at + 1} 张图片`);
      drop.addEventListener("click", () => {
        if (busy) return;
        URL.revokeObjectURL(item.url);
        pending[day] = pending[day].filter(other => other !== item);
        render();
      });
      tile.append(img, drop);
      previews.append(tile);
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const text = input.value.trim();
      const photos = pending[day] || [];
      if (busy || (!text && !photos.length)) return;
      busy = true;
      add.disabled = true;
      let warning = "";
      try {
        const { note } = await call("/api/trip-notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ trip: TRIP, day, text: text || PHOTO_ONLY_TEXT })
        });
        drafts[day] = "";
        if (photos.length) {
          const { failed, message } = await uploadPhotos(note.id, photos.map(item => item.file), progress => { add.textContent = `上传 ${progress}`; });
          if (failed.length) warning = `有 ${failed.length} 张图片没有上传成功：${message}`;
          // Nothing but photos and none arrived: take the empty note back and keep the photos for another try.
          const empty = !text && failed.length === photos.length;
          if (empty) await call(`/api/trip-notes?id=${encodeURIComponent(note.id)}`, { method: "DELETE" }).catch(() => {});
          if (!empty) {
            photos.forEach(item => URL.revokeObjectURL(item.url));
            pending[day] = [];
          }
          if (failed.length && !empty) warning += "\n可以点这条备忘旁边的“＋图”再传一次。";
        }
      } catch (error) {
        warning = error.message;
      }
      busy = false;
      await load().catch(() => render());
      if (warning) alert(warning);
      document.querySelector(`#day-${day} .note-form input`)?.focus();
    });
    card.append(head, list);
    if (chosen.length) card.append(previews);
    card.append(form);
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
    if (document.visibilityState === "visible" && loaded && !busy && !viewer.open && !document.activeElement?.closest(".note-form")) load().catch(() => {});
  });
})();
