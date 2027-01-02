// The style (抹茶, 画报, 旧相册, 夜色, 樱粉) every page wears; theme.css holds the colours. It is chosen on the home
// page (home-theme.js) and shared by both of us through /api/home-theme.
//
// This loads in <head>: the last known look is kept in localStorage and put on <html data-style> before anything
// is drawn, so a page never flashes green first. Then it asks the server whether the other one changed it.
// 书架 and 格鲁吉亚 have a design of their own and don't load this. data-cache-only is for the login page.
(function () {
  const key = "lulu-dengdeng-home-theme";
  const root = document.documentElement;
  const bar = document.querySelector('meta[name="theme-color"]');
  // Name, browser chrome, swatch paper, swatch ink and optional sample font.
  const styles = {
    matcha: ["抹茶", "#526b48", "#dfe8d4", "#55704c"],
    editorial: ["画报", "#e8e5de", "#e8e5de", "#1f201c", "700 21px Helvetica,Arial,sans-serif"],
    album: ["旧相册", "#7a2533", "#eadcc6", "#7a2533"],
    noir: ["夜色", "#10131a", "#10131a", "#ecd4a4"],
    blush: ["樱粉", "#a8475e", "#f4dfdb", "#96394f"]
  };

  function valid(theme) {
    return theme && Object.hasOwn(styles, theme.style);
  }

  function preview(theme) {
    const style = valid(theme) ? theme.style : "matcha";
    if (root.dataset.style === style) return;
    root.dataset.style = style;
    bar?.setAttribute("content", styles[style][1]);
    window.dispatchEvent(new Event("stylechange"));
  }

  let saved = null, revision = 0;
  try {
    const cached = JSON.parse(localStorage.getItem(key));
    if (valid(cached)) saved = cached;
  } catch {}
  preview(saved);

  function commit(theme) {
    revision += 1;
    saved = theme;
    try {
      if (theme) localStorage.setItem(key, JSON.stringify(theme));
      else localStorage.removeItem(key);
    } catch {}
    if (!document.body.classList.contains("theme-open")) preview(theme);
  }

  function mapColors() {
    const css = getComputedStyle(root);
    const read = name => css.getPropertyValue("--map-" + name).trim();
    return {
      land: read("land"), border: read("border"), china: read("china"),
      province: read("province"), boundary: read("boundary"), ring: read("ring"),
      city: read("city"), town: read("town")
    };
  }

  window.LULU_THEME = { styles, preview, commit, mapColors, get saved() { return saved; } };
  if (document.currentScript.hasAttribute("data-cache-only")) return;

  // A device that has never asked waits for the answer (1.5 s at most) instead of showing green and then switching.
  let known = Boolean(saved);
  try { known ||= localStorage.getItem(key + "-checked") === "1"; } catch {}
  if (!known) {
    root.setAttribute("data-theme-pending", "");
    bar?.setAttribute("content", "#f4f2ef");
  }
  function reveal() {
    root.removeAttribute("data-theme-pending");
    bar?.setAttribute("content", styles[root.dataset.style][1]);
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const timeout = known ? null : setTimeout(reveal, 1500);
    const start = revision;
    try {
      const response = await window.LULU_API.request("/api/home-theme", { cache: "no-store" });
      if (!response.ok) return;
      const { theme } = await response.json();
      // A slow read must not overwrite a save or reset made on this page.
      if (start !== revision || (theme !== null && !valid(theme))) return;
      try { localStorage.setItem(key + "-checked", "1"); } catch {}
      if (JSON.stringify(theme) === JSON.stringify(saved)) return;
      commit(theme);
      window.dispatchEvent(new Event("themechange"));
    } catch {
      // Keep the cached look offline.
    } finally {
      clearTimeout(timeout);
      reveal();
    }
  });
})();
