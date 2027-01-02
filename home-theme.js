// 换装 (home page): change the background photo and the style, for both of us (/api/home-theme).
//
// This file loads at the very top of <body>, before the page is drawn: the last known look is kept in
// localStorage and put on straight away, so a changed page never flashes green first. The panel itself is
// built once the page is ready.
//
// A look is { style, photo_key, photo, focus: [x, y], blur, veil, shade }; null means the built-in one. A photo,
// whether uploaded or picked from 照片墙, is shrunk in the browser first and stored as its own copy, so the home
// page loads quickly and keeps its background even if the wall photo is deleted later.
//
// Text over the photo: `shade` holds how bright each part of the photo is (24 × 24 samples). From it and from
// where the day counter sits on this screen, readability() picks dark or light text and how strong the soft wash
// behind it must be — like a phone's lock screen — so the counter can be read on any photo.
//
// 倒计时: `clock` is { font, color } — one of FONTS and a "#rrggbb", or "auto" / null to follow the style. A chosen
// colour goes on the numbers as it is; the small words next to them use a darker or lighter shade of it.
(function () {
  const body = document.body;
  if (!body.classList.contains("matcha-home")) return;
  const CACHE_KEY = "lulu-dengdeng-home-theme";
  const DEFAULT_PHOTO = "assets/home/home-bg.jpg";
  const DEFAULT = { style: "matcha", photo_key: null, photo: null, focus: [50, 38], blur: 2, veil: 1, clock: { font: "auto", color: null } };
  const BLUR = ["0px", "3px", "9px"];
  // 底片 更明显 / 适中 / 更淡: contrast to aim for (a bit above 3, 4.5 and 7, because the samples miss small
  // highlights), and a faint wash over the whole photo
  const CONTRAST = [4.6, 6, 8.5];
  const BASE_WASH = [0, 0.06, 0.24];
  const GRID = 24;
  // name, colour of the phone's status bar, and the little swatch in the panel: background, text, font
  const STYLES = {
    matcha: ["抹茶", "#526b48", "#dfe8d4", "#55704c"],
    editorial: ["画报", "#e8e5de", "#e8e5de", "#1f201c", "700 21px Helvetica,Arial,sans-serif"],
    album: ["旧相册", "#7a2533", "#eadcc6", "#7a2533"],
    noir: ["夜色", "#10131a", "#10131a", "#ecd4a4"],
    blush: ["樱粉", "#a8475e", "#f4dfdb", "#96394f"]
  };

  // Number fonts: name, family, weight, size next to the normal one, letter spacing. They come from Google Fonts
  // like the rest of the site's, cut down to the ten digits (a few KB each), and only the one in use is loaded.
  const FONTS = {
    auto: ["跟随风格"],
    classic: ["典雅", "Cormorant Garamond", 500, 1, "-.055em"],
    magazine: ["杂志", "Bodoni Moda", 600, 0.78, "-.03em"],
    thin: ["纤细", "Jost", 300, 0.82, "-.03em"],
    bold: ["粗黑", "Archivo", 800, 0.76, "-.05em"],
    round: ["圆润", "Fredoka", 500, 0.82, "-.01em"],
    hand: ["手写", "Caveat", 600, 1.06, "0"],
    script: ["花体", "Dancing Script", 600, 0.9, "0"],
    typewriter: ["打字机", "Special Elite", 400, 0.8, "-.04em"]
  };
  const COLORS = [["墨绿", "#2f4a2c"], ["藏青", "#1f3a5f"], ["酒红", "#7a2533"], ["黑", "#1f201c"], ["玫粉", "#d9577a"], ["橘", "#d9722e"], ["金", "#d6b47a"], ["奶白", "#fbf6ea"]];

  // Brightness (0-1) of each style's own text and wash, and what its photo filter does to brightness.
  const INKS = {
    matcha: { ink: 0.26, wash: 0.96, tone: 1.04 },
    editorial: { ink: 0.19, wash: 0.94, tone: 0.99 },
    album: { ink: 0.22, wash: 0.93, tone: 1 },
    noir: { ink: 0.18, wash: 0.96, tone: 0.66, light: true }, // light text, unless a dark 倒计时 colour was picked
    blush: { ink: 0.24, wash: 0.96, tone: 1.05 }
  };
  const LIGHT_INK = 0.93, DARK_WASH = 0.07;
  const phone = matchMedia("(max-width:760px)");

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; }
  }
  function writeCache(theme) {
    try {
      if (theme) localStorage.setItem(CACHE_KEY, JSON.stringify(theme));
      else localStorage.removeItem(CACHE_KEY);
    } catch {}
  }

  const isDefault = theme => !theme || (theme.style === DEFAULT.style && !theme.photo
    && String(theme.focus) === String(DEFAULT.focus) && theme.blur === DEFAULT.blur && theme.veil === DEFAULT.veil
    && !theme.clock?.color); // another number font alone leaves the rest of the built-in page as it is

  /* ---------- readable text on any photo ---------- */

  const linear = value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  // How much brighter a is than b (below 1 when it is darker).
  const ratioOf = (a, b) => (linear(a) + 0.05) / (linear(b) + 0.05);

  // The darkest and brightest spots of the photo inside a box given in fractions of the screen.
  function shadesIn(theme, box) {
    const screen = innerWidth / innerHeight, { ratio, map } = theme.shade, tone = INKS[theme.style].tone;
    const seenX = Math.min(1, screen / ratio), seenY = Math.min(1, ratio / screen); // background-size: cover
    const fromX = (1 - seenX) * theme.focus[0] / 100, fromY = (1 - seenY) * theme.focus[1] / 100;
    const cell = (at, from, seen) => Math.max(0, Math.min(GRID - 1, Math.floor((from + at * seen) * GRID)));
    const values = [];
    for (let y = cell(box.top, fromY, seenY); y <= cell(box.bottom, fromY, seenY); y += 1) {
      for (let x = cell(box.left, fromX, seenX); x <= cell(box.right, fromX, seenX); x += 1) {
        values.push(Math.min(1, parseInt(map.substr((y * GRID + x) * 2, 2), 16) / 255 * tone));
      }
    }
    values.sort((a, b) => a - b);
    return [values[Math.floor((values.length - 1) * 0.03)], values[Math.ceil((values.length - 1) * 0.97)]];
  }

  // The thinnest wash that gives the text enough contrast, in steps of 4%. A pale wash (wash > 0.5) is for text
  // darker than the photo, a dark one for lighter text. 1 means no wash is enough for this ink.
  const MAX_WASH = 0.9;
  function washFor(spot, ink, wash, goal) {
    for (let strength = 0; strength <= MAX_WASH; strength += 0.04) {
      const behind = strength * wash + (1 - strength) * spot;
      if ((wash > 0.5 ? ratioOf(behind, ink) : ratioOf(ink, behind)) >= goal) return strength;
    }
    return 1;
  }

  // Where the counter is on this screen; before the page is drawn, where it normally is.
  function counterBox() {
    const clock = document.querySelector(".love-clock");
    if (clock && clock.firstElementChild) {
      const range = document.createRange();
      range.selectNodeContents(clock);
      const box = range.getBoundingClientRect(), down = phone.matches ? scrollY : 0;
      if (box.width && box.height) {
        return { left: box.left / innerWidth, right: box.right / innerWidth, top: (box.top + down) / innerHeight, bottom: (box.bottom + down) / innerHeight };
      }
    }
    return phone.matches ? { left: 0.1, right: 0.9, top: 0.1, bottom: 0.52 } : { left: 0.34, right: 0.66, top: 0.08, bottom: 0.62 };
  }

  function readability(theme) {
    const goal = CONTRAST[theme.veil], { ink, wash, light: alwaysLight } = INKS[theme.style];
    const areas = [counterBox(), { left: 0.05, right: phone.matches ? 0.6 : 0.82, top: 0.02, bottom: 0.08 }].map(box => shadesIn(theme, box));
    const light = areas.map(([, bright]) => washFor(bright, LIGHT_INK, DARK_WASH, goal));
    const own = areas.map(([dim]) => washFor(dim, ink, wash, goal));
    if (theme.clock?.color) {
      // The header sits right above the counter, so its text goes with the counter's wash.
      const clock = clockColors(theme);
      return { dark: clock.dark, wash: [clock.strength, (clock.dark ? light : own)[1]], clock };
    }
    // Keep the style's own colours unless light text needs clearly less help.
    return alwaysLight || light[0] + 0.12 < own[0] ? { dark: true, wash: light } : { dark: false, wash: own };
  }

  const PALE_WASH = { matcha: "247 246 236", editorial: "241 239 233", album: "247 237 220", noir: "247 246 236", blush: "254 244 240" };
  const NUMBER_CONTRAST = [2.6, 3.4, 4.5]; // big numbers need less than small text

  const rgbOf = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  // The grey that is as bright as a colour, so it can be compared with the photo's samples.
  function greyOf(rgb) {
    const light = rgb.reduce((sum, value, index) => sum + linear(value / 255) * [0.2126, 0.7152, 0.0722][index], 0);
    return light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055;
  }

  // A hand-picked colour: try it on a pale and on a dark wash and take the one that hides less of the photo.
  function clockColors(theme) {
    const ink = rgbOf(theme.clock.color), [dim, bright] = shadesIn(theme, counterBox());
    return [[dim, 0.96, 0, PALE_WASH[theme.style]], [bright, DARK_WASH, 255, theme.style === "noir" ? "12 15 22" : "17 19 17"]].map(([spot, wash, end, washColor]) => {
      const pale = wash > 0.5;
      let small = ink; // for the small words: the same colour, moved towards black or white until it is easy to read
      for (let mix = 0; mix <= 0.9 && (pale ? ratioOf(wash, greyOf(small)) : ratioOf(greyOf(small), wash)) < 9; mix += 0.1) {
        small = ink.map(value => Math.round(value + (end - value) * mix));
      }
      const strength = Math.max(washFor(spot, greyOf(ink), wash, NUMBER_CONTRAST[theme.veil]), washFor(spot, greyOf(small), wash, CONTRAST[theme.veil]));
      return { strength, dark: !pale, washColor, small: `rgb(${small.join(" ")})` };
    }).sort((a, b) => a.strength - b.strength)[0];
  }

  let shown = null; // the look on the page right now

  function fitText() {
    const read = shown && readability(shown);
    body.classList.toggle("photo-dark", Boolean(read && read.dark));
    ["--wash-clock", "--wash-top"].forEach((name, index) => {
      if (read) body.style.setProperty(name, Math.min(MAX_WASH, read.wash[index]).toFixed(2));
      else body.style.removeProperty(name);
    });
    const own = read && read.clock;
    body.classList.toggle("clock-colored", Boolean(own));
    body.classList.toggle("clock-pale", Boolean(own && !own.dark));
    Object.entries({ "--clock-ink": own && shown.clock.color, "--clock-text": own && own.small, "--clock-wash": own && own.washColor })
      .forEach(([name, value]) => (value ? body.style.setProperty(name, value) : body.style.removeProperty(name)));
  }

  function loadFont(key) {
    const [, family, weight] = FONTS[key];
    if (!family || key === "classic" || document.getElementById(`clock-font-${key}`)) return;
    const link = document.createElement("link");
    link.id = `clock-font-${key}`;
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}${weight === 400 ? "" : `:wght@${weight}`}&text=0123456789&display=swap`;
    document.head.append(link);
  }

  function apply(theme) {
    const on = !isDefault(theme) && Object.hasOwn(STYLES, theme.style) && Boolean(theme.shade);
    const style = on ? theme.style : "matcha";
    body.classList.toggle("home-themed", on);
    body.classList.toggle("home-styled", style !== "matcha");
    body.dataset.homeStyle = style;
    const set = (name, value) => (value ? body.style.setProperty(name, value) : body.style.removeProperty(name));
    set("--home-photo", on && theme.photo ? `url("${theme.photo}")` : "");
    set("--home-focus", on ? `${theme.focus[0]}% ${theme.focus[1]}%` : "");
    set("--home-blur", on ? BLUR[theme.blur] : "");
    set("--wash-base", on ? String(BASE_WASH[theme.veil]) : "");
    const fontKey = theme && Object.hasOwn(FONTS, theme.clock?.font) ? theme.clock.font : "auto";
    const [, family, weight, scale, spacing] = FONTS[fontKey];
    loadFont(fontKey);
    body.classList.toggle("clock-font", Boolean(family));
    set("--clock-font", family ? `"${family}"` : "");
    set("--clock-weight", family ? String(weight) : "");
    set("--clock-scale", family ? String(scale) : "");
    set("--clock-spacing", family ? spacing : "");
    shown = on ? theme : null;
    fitText();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", STYLES[style][1]);
  }

  let saved = readCache(); // the look in use (null = the built-in one)
  try { apply(saved); } catch { saved = null; writeCache(null); apply(null); }

  let frame = 0;
  const queueFit = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fitText); };
  window.addEventListener("resize", queueFit);
  window.addEventListener("home-layout", queueFit); // 排版 moved the counter
  window.addEventListener("load", queueFit);
  document.fonts?.addEventListener?.("loadingdone", queueFit); // another font, another size

  document.addEventListener("DOMContentLoaded", () => {
    const api = window.LULU_API;
    if (!api) return;
    let draft = null; // the look being tried on; draft.blob is a photo that isn't stored yet
    let wallLoaded = false;
    let defaultShade = null;

    /* ---------- the panel ---------- */

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "theme-toggle";
    toggle.textContent = "◐ 换装";
    toggle.title = "更换首页的底片、风格和倒计时";
    toggle.setAttribute("aria-expanded", "false");

    const panel = document.createElement("section");
    panel.className = "theme-panel";
    panel.hidden = true;
    panel.setAttribute("aria-label", "换装");
    panel.innerHTML = `
      <div class="theme-scroll">
        <h2>换装</h2>
        <div class="theme-photo-row">
          <button type="button" class="theme-focus" aria-label="底片要露出来的位置，可用方向键移动"><img alt=""><i aria-hidden="true"></i></button>
          <div class="theme-photo-buttons">
            <button type="button" class="plain" data-do="upload">上传照片</button>
            <button type="button" class="plain" data-do="wall" aria-expanded="false">从照片墙选</button>
            <button type="button" class="plain" data-do="original">用原来的底片</button>
          </div>
        </div>
        <p class="theme-hint">点左边的小图，选出一定要露出来的位置，比如脸。</p>
        <input type="file" accept="image/*" hidden>
        <div class="theme-wall" hidden></div>
        <div class="theme-steps">
          <span>清晰度</span><div data-step="blur"><button type="button" data-value="0">清晰</button><button type="button" data-value="1">微糊</button><button type="button" data-value="2">朦胧</button></div>
          <span>底片</span><div data-step="veil"><button type="button" data-value="0">更明显</button><button type="button" data-value="1">适中</button><button type="button" data-value="2">更淡</button></div>
        </div>
        <h3>风格</h3>
        <div class="theme-styles"></div>
        <h3>倒计时</h3>
        <div class="theme-fonts" role="group" aria-label="倒计时的字体"></div>
        <div class="theme-colors" role="group" aria-label="倒计时的颜色"></div>
      </div>
      <p class="theme-status" role="status" aria-live="polite"></p>
      <div class="theme-actions">
        <button type="button" data-do="reset">恢复默认</button>
        <button type="button" data-do="cancel">取消</button>
        <button type="button" data-do="save" class="primary">保存</button>
      </div>`;
    body.append(toggle, panel);

    const $ = selector => panel.querySelector(selector);
    const status = $(".theme-status"), fileInput = $("input[type=file]"), wall = $(".theme-wall");
    const focusBox = $(".theme-focus"), focusImage = focusBox.querySelector("img"), focusDot = focusBox.querySelector("i");
    const button = name => $(`[data-do="${name}"]`);
    const say = text => { status.textContent = text; };
    const explain = error => (error instanceof TypeError ? "无法连接，请检查网络后再试。" : error.message);

    Object.entries(STYLES).forEach(([key, [name, , background, color, font]]) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.dataset.style = key;
      const swatch = document.createElement("span");
      swatch.textContent = "26";
      swatch.style.background = background;
      swatch.style.color = color;
      if (font) swatch.style.font = font;
      choice.append(swatch, name);
      choice.addEventListener("click", () => { draft.style = key; show(); });
      $(".theme-styles").append(choice);
    });

    Object.entries(FONTS).forEach(([key, [name, family, weight, scale]]) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.dataset.font = key;
      const sample = document.createElement("span");
      sample.textContent = key === "auto" ? "Aa" : "520";
      if (family) sample.style.cssText = `font-family:"${family}";font-weight:${weight};font-size:${Math.round(29 * scale)}px`;
      choice.append(sample, name);
      choice.addEventListener("click", () => { draft.clock = { ...draft.clock, font: key }; show(); });
      $(".theme-fonts").append(choice);
    });

    const colorRow = $(".theme-colors");
    function setColor(color) { draft.clock = { ...draft.clock, color }; show(); }
    [["自动", null], ...COLORS].forEach(([name, color]) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.dataset.color = color || "auto";
      choice.title = name;
      choice.setAttribute("aria-label", color ? `倒计时用${name}色`.replace("色色", "色") : "倒计时颜色自动");
      if (color) choice.style.background = color;
      else choice.textContent = "自动";
      choice.addEventListener("click", () => setColor(color));
      colorRow.append(choice);
    });
    const ownColor = document.createElement("label");
    ownColor.title = "自选颜色";
    ownColor.innerHTML = '<input type="color" value="#8a5cc2" aria-label="自选倒计时颜色">';
    const colorInput = ownColor.firstElementChild;
    colorInput.addEventListener("input", () => setColor(colorInput.value.toLowerCase()));
    colorRow.append(ownColor);

    function placeDot() {
      if (!focusImage.naturalWidth) return;
      focusDot.style.left = `${focusImage.offsetLeft + focusImage.offsetWidth * draft.focus[0] / 100}px`;
      focusDot.style.top = `${focusImage.offsetTop + focusImage.offsetHeight * draft.focus[1] / 100}px`;
    }

    // Put the draft on the page and mark the current choices.
    function show() {
      apply(draft);
      panel.querySelectorAll("[data-step]").forEach(row => row.querySelectorAll("button").forEach(choice => {
        choice.setAttribute("aria-pressed", String(draft[row.dataset.step] === Number(choice.dataset.value)));
      }));
      panel.querySelectorAll("[data-style]").forEach(choice => choice.setAttribute("aria-pressed", String(choice.dataset.style === draft.style)));
      panel.querySelectorAll("[data-font]").forEach(choice => choice.setAttribute("aria-pressed", String(choice.dataset.font === draft.clock.font)));
      const preset = COLORS.some(([, color]) => color === draft.clock.color);
      colorRow.querySelectorAll("[data-color]").forEach(choice => choice.setAttribute("aria-pressed", String(choice.dataset.color === (draft.clock.color || "auto"))));
      ownColor.classList.toggle("chosen", Boolean(draft.clock.color) && !preset);
      if (draft.clock.color && !preset) colorInput.value = draft.clock.color;
      button("original").hidden = !draft.photo;
      const src = draft.photo || DEFAULT_PHOTO;
      if (focusImage.getAttribute("src") !== src) focusImage.src = src;
      placeDot();
    }

    async function open() {
      if (!defaultShade) {
        const original = new Image();
        original.src = DEFAULT_PHOTO;
        try { await original.decode(); } catch { return; }
        defaultShade = shadeOf(original, original.naturalWidth, original.naturalHeight);
      }
      if (draft) return;
      draft = { ...(saved || DEFAULT), focus: [...(saved || DEFAULT).focus] };
      draft.clock = { ...DEFAULT.clock, ...draft.clock };
      if (!draft.photo) draft.shade = defaultShade;
      Object.keys(FONTS).forEach(loadFont); // for the samples
      body.classList.add("theme-open");
      panel.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      say("");
      show();
      $(".theme-scroll").scrollTop = 0;
      panel.querySelector(`[data-style="${draft.style}"]`).focus({ preventScroll: true });
    }

    function close() {
      draft = null;
      panel.hidden = true;
      wall.hidden = true;
      button("wall").setAttribute("aria-expanded", "false");
      body.classList.remove("theme-open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.focus({ preventScroll: true });
    }

    toggle.addEventListener("click", open);
    focusImage.addEventListener("load", () => { if (draft) placeDot(); });
    button("cancel").addEventListener("click", () => { close(); apply(saved); });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && draft && !button("save").disabled) { close(); apply(saved); }
    });
    panel.querySelectorAll("[data-step] button").forEach(choice => choice.addEventListener("click", () => {
      draft[choice.parentElement.dataset.step] = Number(choice.dataset.value);
      show();
    }));

    /* ---------- which part of the photo stays in view ---------- */

    const clamp = value => Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
    function pickFocus(event) {
      const box = focusImage.getBoundingClientRect();
      if (!box.width || !box.height) return;
      draft.focus = [clamp((event.clientX - box.left) / box.width * 100), clamp((event.clientY - box.top) / box.height * 100)];
      show();
    }
    focusBox.addEventListener("pointerdown", event => { focusBox.setPointerCapture(event.pointerId); pickFocus(event); });
    focusBox.addEventListener("pointermove", event => { if (focusBox.hasPointerCapture(event.pointerId)) pickFocus(event); });
    focusBox.addEventListener("keydown", event => {
      const move = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
      if (!move) return;
      event.preventDefault();
      draft.focus = [clamp(draft.focus[0] + move[0]), clamp(draft.focus[1] + move[1])];
      show();
    });

    /* ---------- choosing a photo ---------- */

    function shadeOf(source, width, height) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = GRID;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, GRID, GRID);
      const { data } = context.getImageData(0, 0, GRID, GRID);
      let map = "";
      for (let i = 0; i < data.length; i += 4) {
        map += Math.round(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722).toString(16).padStart(2, "0");
      }
      return { ratio: Math.round(width / height * 1000) / 1000, map };
    }

    const MAX_SIDE = 2048, QUALITY = 0.82; // enough for a full-screen background, usually well under 1 MB

    async function toBackground(file) {
      let bitmap;
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      } catch {
        throw new Error("浏览器打不开这张照片，请换一张 JPG 或 PNG。");
      }
      const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff"; // transparent PNG areas would otherwise turn black in a JPEG
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", QUALITY));
      if (!blob) throw new Error("这张照片没有处理成功，请换一张试试。");
      return { blob, shade: shadeOf(canvas, canvas.width, canvas.height) };
    }

    let choosing = 0; // only the last photo clicked counts
    async function usePhoto(getFile) {
      const turn = ++choosing;
      say("正在准备照片…");
      try {
        const { blob, shade } = await toBackground(await getFile());
        if (!draft || turn !== choosing) return;
        // A photo someone just picked is meant to be seen, so it starts out sharp.
        Object.assign(draft, { photo_key: null, photo: URL.createObjectURL(blob), blob, shade, focus: [50, 40], blur: draft.photo ? draft.blur : 0 });
        say("");
        show();
      } catch (error) {
        if (draft && turn === choosing) say(explain(error));
      }
    }

    button("upload").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      const file = fileInput.files[0];
      fileInput.value = "";
      if (file) usePhoto(async () => file);
    });
    button("original").addEventListener("click", () => {
      choosing += 1;
      Object.assign(draft, { photo_key: null, photo: null, blob: null, shade: defaultShade, focus: [...DEFAULT.focus], blur: DEFAULT.blur });
      say("");
      show();
    });

    function loadScript(src) {
      return new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = resolve;
        script.onerror = () => reject(new Error("照片墙没有加载出来，请稍后再试。"));
        document.head.append(script);
      });
    }

    async function fillWall() {
      wall.replaceChildren(Object.assign(document.createElement("p"), { textContent: "正在打开照片墙…" }));
      try {
        if (!window.US_PHOTOS) await loadScript("photos-manifest.js");
        const { online, photos } = await api.loadPhotos();
        wallLoaded = online;
        const note = online ? "照片墙还没有照片。" : "没有连上照片墙，只显示了一部分照片。";
        const tiles = [...photos].reverse().map(photo => {
          const tile = document.createElement("button");
          tile.type = "button";
          tile.setAttribute("aria-label", `用「${photo.name}」做底片`);
          const image = Object.assign(document.createElement("img"), { alt: "", loading: "lazy", decoding: "async", src: photo.src });
          image.addEventListener("error", () => { tile.hidden = true; });
          tile.append(image);
          tile.addEventListener("click", () => usePhoto(async () => {
            // The extra parameter keeps the browser from reusing the copy it cached for the wall's <img>,
            // which a script isn't allowed to read.
            const response = photo.uploaded ? await api.request(`${photo.src}?for=home`) : await fetch(photo.src);
            if (!response.ok) throw new Error("这张照片没有打开，请换一张试试。");
            return response.blob();
          }));
          return tile;
        });
        wall.replaceChildren(...tiles, ...(tiles.length && online ? [] : [Object.assign(document.createElement("p"), { textContent: note })]));
      } catch (error) {
        wall.replaceChildren(Object.assign(document.createElement("p"), { textContent: explain(error) }));
      }
    }

    button("wall").addEventListener("click", () => {
      wall.hidden = !wall.hidden;
      button("wall").setAttribute("aria-expanded", String(!wall.hidden));
      if (!wall.hidden && !wallLoaded) fillWall();
    });

    /* ---------- saving ---------- */

    async function send(path, init, fallback) {
      const response = await api.request(path, init);
      const result = await api.readJson(response);
      if (!response.ok) throw new Error(result.error || fallback);
      return result;
    }

    function busy(on) {
      panel.querySelectorAll("button").forEach(item => { item.disabled = on; });
    }

    button("save").addEventListener("click", async () => {
      busy(true);
      choosing += 1;
      try {
        if (draft.blob) {
          say("正在上传底片…");
          const uploaded = await send("/api/home-theme/photo?filename=home.jpg", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: draft.blob }, "底片没有上传成功，请稍后再试");
          draft.photo_key = uploaded.photo_key;
          draft.blob = null; // if the next step fails, saving again doesn't upload it twice
        }
        say("正在保存…");
        const { style, photo_key, focus, blur, veil, shade, clock } = draft;
        const result = await send("/api/home-theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ style, photo_key, focus, blur, veil, shade, clock }) }, "没有保存成功，请稍后再试");
        saved = result.theme;
        writeCache(saved);
        // Keep showing the local copy until the stored one has loaded, so the background doesn't blink.
        const preload = new Image();
        preload.onload = () => { if (!draft) apply(saved); };
        if (saved.photo) preload.src = saved.photo;
        busy(false);
        close();
      } catch (error) {
        busy(false);
        say(explain(error));
      }
    });

    button("reset").addEventListener("click", async () => {
      if (!confirm("恢复成原来的底片和抹茶风格吗？\n两个人看到的首页都会变回默认的样子。")) return;
      busy(true);
      choosing += 1;
      say("正在恢复…");
      try {
        await send("/api/home-theme", { method: "DELETE" }, "没有恢复成功，请稍后再试");
        saved = null;
        writeCache(null);
        busy(false);
        close();
        apply(null);
      } catch (error) {
        busy(false);
        say(explain(error));
      }
    });

    /* ---------- the look the other one may have chosen ---------- */

    api.request("/api/home-theme", { cache: "no-store" })
      .then(response => (response.ok ? response.json() : null))
      .then(data => {
        if (!data) return;
        const theme = data.theme && Object.hasOwn(STYLES, data.theme.style) ? data.theme : null;
        if (JSON.stringify(theme) === JSON.stringify(saved)) return;
        saved = theme;
        writeCache(saved);
        if (!draft) apply(saved);
      })
      .catch(() => {});
  });
})();
