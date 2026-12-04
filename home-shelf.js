// Home page 书架 note: how many movies / games are on the shelf, and where the note goes.
// On wider screens it sits in the free space between 愿望单 (above) and 照片墙 (below). That space depends
// on the screen height and on how tall the notes come out, so it is measured here: the note is centred
// in the gap and, if the gap is small, shows fewer lines rather than covering 照片墙.
(function () {
  const note = document.getElementById("home-shelf-note");
  if (!note) return;
  const wish = document.getElementById("home-wish-note");
  const photos = document.querySelector(".us-door");
  const shell = note.closest(".matcha-shell");
  const GAP = 14;
  const phone = matchMedia("(max-width:760px)");

  function place() {
    note.classList.remove("compact", "tiny");
    // A hand-made layout (home-layout.js) places and sizes the note itself: just show as much as fits.
    if (shell && shell.classList.contains("home-custom")) {
      for (const step of ["compact", "tiny"]) {
        if (note.scrollHeight <= note.clientHeight + 1) break;
        note.classList.add(step);
      }
      return;
    }
    note.style.top = "";
    if (phone.matches || !wish || !photos || !shell) return;
    const base = shell.getBoundingClientRect().top;
    const above = wish.getBoundingClientRect().bottom;
    const below = photos.getBoundingClientRect().top;
    const room = below - above - GAP * 2;
    // Fewer lines until it fits: full → counts only → title only.
    for (const step of ["", "compact", "tiny"]) {
      if (step) note.classList.add(step);
      if (note.offsetHeight <= room) break;
    }
    const top = above + GAP + Math.max(0, (room - note.offsetHeight) / 2) - base;
    note.style.top = `${Math.round(top)}px`;
  }

  let frame = 0;
  const queue = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
  window.addEventListener("resize", queue);
  phone.addEventListener?.("change", queue);
  if ("ResizeObserver" in window) {
    const watch = new ResizeObserver(queue);
    [wish, photos].forEach(node => node && watch.observe(node));
  }
  document.fonts?.ready.then(queue);
  window.addEventListener("load", queue);
  window.addEventListener("home-layout", queue);
  queue();

  function counts(list, kind) {
    const ofKind = list.filter(item => item.kind === kind);
    const done = ofKind.filter(item => item.status === "done").length;
    return { done, want: ofKind.length - done };
  }

  function fill(kind, words, data) {
    const row = note.querySelector(`[data-kind="${kind}"] em`);
    if (!row) return;
    row.replaceChildren(`${words[0]} `, Object.assign(document.createElement("b"), { textContent: String(data.done) }), ` · ${words[1]} `, Object.assign(document.createElement("b"), { textContent: String(data.want) }));
  }

  window.LULU_API.request("/api/shelf", { cache: "no-store" })
    .then(response => (response.ok ? response.json() : null))
    .then(data => {
      if (!data || !Array.isArray(data.items)) return;
      fill("movie", ["看过", "想看"], counts(data.items, "movie"));
      fill("game", ["玩过", "想玩"], counts(data.items, "game"));
      const latest = data.items.filter(item => item.status === "done")
        .sort((a, b) => String(b.done_on || b.created_at).localeCompare(String(a.done_on || a.created_at)))[0];
      if (latest) {
        const title = latest.title.length > 14 ? `${latest.title.slice(0, 14)}…` : latest.title;
        document.getElementById("home-shelf-latest").textContent = `最近${latest.kind === "movie" ? "看了" : "玩了"} · ${title}`;
      }
      queue();
    })
    .catch(() => { note.querySelectorAll("em").forEach(em => { em.textContent = ""; }); });
})();
