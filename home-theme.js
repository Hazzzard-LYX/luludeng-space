// 换装 (home page): the background photo, the day counter's look, and the panel that changes them for both of us.
// The style itself is site-wide and lives in theme.js / theme.css.
//
// This file loads at the very top of <body>, so the last known photo is put on before the page is drawn. The
// panel is built once the page is ready.
//
// A look is { style, photo_key, photo, focus: [x, y], zoom, blur, veil, shade, clock }; null means the built-in
// one. A photo, whether uploaded or picked from 照片墙, is shrunk in the browser first and stored as its own copy,
// so the home page loads quickly and keeps its background even if the wall photo is deleted later.
//
// zoom 1 fills the screen. Below 1 more of the photo shows, and a blurred copy of it fills the rest. crop() works
// out what is visible; the background, the frame in the panel and readability() all use it.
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
  const site = window.LULU_THEME;
  const STYLES = site.styles;
  const film = document.createElement("div");
  film.className = "home-film";
  film.setAttribute("aria-hidden", "true");
  body.append(film);
  const DEFAULT_PHOTO = "assets/home/home-bg.jpg";
  const DEFAULT = { style: "matcha", photo_key: null, photo: null, focus: [50, 38], zoom: 1, blur: 2, veil: 1, clock: { font: "auto", color: null } };
  const BLUR = ["0px", "3px", "9px"];
  // 底片 更明显 / 适中 / 更淡: contrast to aim for (a bit above 3, 4.5 and 7, because the samples miss small
  // highlights), and a faint wash over the whole photo
  const CONTRAST = [4.6, 6, 8.5];
  const BASE_WASH = [0, 0.06, 0.24];
  const GRID = 24;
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

  // Brightness (0-1) of each style's own text and wash, and what its photo filter (--tone) does to brightness.
  const INKS = {
    matcha: { ink: 0.26, wash: 0.96, tone: 1.04 },
    editorial: { ink: 0.19, wash: 0.94, tone: 0.99 },
    album: { ink: 0.22, wash: 0.93, tone: 1 },
    noir: { ink: 0.18, wash: 0.96, tone: 0.66, light: true }, // light text, unless a dark 倒计时 colour was picked
    blush: { ink: 0.24, wash: 0.96, tone: 1.05 }
  };
  const LIGHT_INK = 0.93, DARK_WASH = 0.07;
  const phone = matchMedia("(max-width:760px)");

  const isDefault = theme => !theme || (theme.style === DEFAULT.style && !theme.photo
    && String(theme.focus) === String(DEFAULT.focus) && (theme.zoom ?? 1) === 1 && theme.blur === DEFAULT.blur && theme.veil === DEFAULT.veil
    && !theme.clock?.color); // another number font alone leaves the rest of the built-in page as it is

  /* ---------- readable text on any photo ---------- */

  const linear = value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  // How much brighter a is than b (below 1 when it is darker).
  const ratioOf = (a, b) => (linear(a) + 0.05) / (linear(b) + 0.05);

  // Focus is a fraction of the available travel, as in CSS background-position.
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const BUFFER = 72;
  function crop(theme) {
    const ratio = theme.shade.ratio;
    const cover = Math.max(innerWidth / ratio, innerHeight);
    const min = Math.max(0.1, Math.min(innerWidth / ratio, innerHeight) / cover);
    const zoom = clamp(theme.zoom ?? 1, min, 3);
    const layer = (height, pad) => {
      const width = height * ratio;
      const offset = (space, focus) => space * (space > 0 ? 0.5 : focus / 100) - pad;
      return {
        width, height,
        x: offset(innerWidth + pad * 2 - width, theme.focus[0]),
        y: offset(innerHeight + pad * 2 - height, theme.focus[1])
      };
    };
    // The untouched home page uses an oversized pseudo-element to hide the blur edges.
    const expanded = pad => layer(Math.max((innerWidth + 2 * pad) / ratio, innerHeight + 2 * pad), pad);
    const front = isDefault(theme) ? expanded(40) : layer(cover * zoom, 0);
    const back = expanded(BUFFER);
    const horizontal = front.width < innerWidth - 0.01;
    const gap = horizontal ? front.x : front.y;
    const fade = gap > 0.01 ? Math.min(64, Math.min(front.width, front.height) * 0.14, gap * 2) : 0;
    return { front, back, min, zoom, horizontal, gap, fade };
  }

  function positionFilm(theme) {
    const { front, horizontal, gap, fade } = crop(theme);
    film.style.backgroundSize = `${front.width}px ${front.height}px`;
    film.style.backgroundPosition = `${front.x}px ${front.y}px`;
    const mask = fade ? `linear-gradient(to ${horizontal ? "right" : "bottom"},transparent ${gap}px,#000 ${gap + fade}px,#000 calc(100% - ${gap + fade}px),transparent calc(100% - ${gap}px))` : "none";
    film.style.webkitMaskImage = film.style.maskImage = mask;
  }

  function shadesIn(theme, box) {
    const { front, back, fade, horizontal } = crop(theme);
    const { map } = theme.shade, { tone } = INKS[theme.style];
    const cell = n => clamp(Math.floor(n * GRID), 0, GRID - 1);
    function sample(layer, x, y) {
      const col = cell((x - layer.x) / layer.width), row = cell((y - layer.y) / layer.height);
      return parseInt(map.slice((row * GRID + col) * 2, (row * GRID + col) * 2 + 2), 16) / 255;
    }
    // Sample in screen space so the feathered margin and blurred fill count in proportion.
    const values = [];
    for (let row = 0; row <= GRID; row += 1) {
      const y = (box.top + (box.bottom - box.top) * row / GRID) * innerHeight;
      for (let col = 0; col <= GRID; col += 1) {
        const x = (box.left + (box.right - box.left) * col / GRID) * innerWidth;
        const edge = horizontal ? Math.min(x - front.x, front.x + front.width - x)
          : Math.min(y - front.y, front.y + front.height - y);
        const alpha = fade ? clamp(edge / fade, 0, 1) : 1;
        let value = sample(front, x, y) * alpha;
        if (alpha < 1) {
          let blurred = 0;
          for (const dx of [-32, 0, 32]) {
            for (const dy of [-32, 0, 32]) blurred += sample(back, x + dx, y + dy);
          }
          value += blurred / 9 * (1 - alpha);
        }
        values.push(Math.min(1, value * tone));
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
    if (shown) positionFilm(shown);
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
    const on = !isDefault(theme) && Object.hasOwn(STYLES, theme.style);
    const measured = on && theme.shade?.ratio > 0 && theme.shade.map?.length === GRID * GRID * 2;
    site.preview(theme);
    const style = document.documentElement.dataset.style;
    body.classList.toggle("home-themed", on);
    body.classList.toggle("home-styled", style !== "matcha");
    body.style.setProperty("--film-buffer", BUFFER + "px");
    body.classList.toggle("film-ready", Boolean(measured));
    const set = (name, value) => (value ? body.style.setProperty(name, value) : body.style.removeProperty(name));
    set("--home-photo", on && theme.photo ? `url("${theme.photo}")` : "");
    set("--home-focus", on && theme.focus ? `${theme.focus[0]}% ${theme.focus[1]}%` : "");
    set("--home-blur", on ? BLUR[theme.blur] : "");
    set("--wash-base", on ? String(measured ? BASE_WASH[theme.veil] : 0.85) : "");
    const fontKey = theme && Object.hasOwn(FONTS, theme.clock?.font) ? theme.clock.font : "auto";
    const [, family, weight, scale, spacing] = FONTS[fontKey];
    loadFont(fontKey);
    body.classList.toggle("clock-font", Boolean(family));
    set("--clock-font", family ? `"${family}"` : "");
    set("--clock-weight", family ? String(weight) : "");
    set("--clock-scale", family ? String(scale) : "");
    set("--clock-spacing", family ? spacing : "");
    shown = measured ? theme : null;
    fitText();
  }

  function restore() {
    try { apply(site.saved); } catch { apply(null); }
  }
  restore();
  window.addEventListener("themechange", () => {
    if (!body.classList.contains("theme-open")) restore();
  });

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
    toggle.title = "更换全站风格、首页底片和倒计时";
    toggle.setAttribute("aria-expanded", "false");

    const panel = document.createElement("section");
    panel.className = "theme-panel";
    panel.hidden = true;
    panel.setAttribute("aria-label", "换装");
    panel.innerHTML = `
      <div class="theme-scroll">
        <h2>换装</h2>
        <div class="theme-photo-row">
          <button type="button" class="theme-focus" aria-label="底片取景框，用方向键移动，加减键缩放"><img alt=""><i aria-hidden="true"></i></button>
          <div class="theme-photo-buttons">
            <button type="button" class="plain" data-do="upload">上传照片</button>
            <button type="button" class="plain" data-do="wall" aria-expanded="false">从照片墙选</button>
            <button type="button" class="plain" data-do="original">用原来的底片</button>
          </div>
        </div>
        <label class="theme-zoom">缩放<input type="range" min="0.1" max="3" step="0.05" aria-label="底片缩放"><output></output></label>
        <p class="theme-hint">拖动取景框或点小图移动，用滚轮或双指缩放。</p>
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
    const focusBox = $(".theme-focus"), focusImage = focusBox.querySelector("img"), focusFrame = focusBox.querySelector("i");
    const slider = $(".theme-zoom input"), scaleLabel = $(".theme-zoom output");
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

    function placeFrame() {
      if (!draft) return;
      const { front, min, zoom } = crop(draft);
      // The last slider tick snaps to contain, even when the two ratios are not a multiple of .05.
      slider.min = Math.floor(min * 20 + 1e-8) / 20;
      slider.value = Math.max(Number(slider.min), draft.zoom);
      scaleLabel.textContent = Math.round(zoom * 100) + "%";
      slider.setAttribute("aria-valuetext", scaleLabel.textContent);
      const image = focusImage.getBoundingClientRect(), box = focusBox.getBoundingClientRect();
      const sx = image.width / front.width, sy = image.height / front.height;
      focusFrame.style.left = image.left - box.left + Math.max(0, -front.x) * sx + "px";
      focusFrame.style.top = image.top - box.top + Math.max(0, -front.y) * sy + "px";
      focusFrame.style.width = Math.min(image.width, innerWidth * sx) + "px";
      focusFrame.style.height = Math.min(image.height, innerHeight * sy) + "px";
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
      placeFrame();
    }

    async function open() {
      if (!defaultShade) {
        const original = new Image();
        original.src = DEFAULT_PHOTO;
        try { await original.decode(); } catch { return; }
        defaultShade = shadeOf(original, original.naturalWidth, original.naturalHeight);
      }
      if (draft) return;
      const saved = site.saved || DEFAULT;
      draft = { ...DEFAULT, ...saved, focus: [...(saved.focus || DEFAULT.focus)] };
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
      choosing += 1;
      pointers.clear();
      draft = null;
      panel.hidden = true;
      wall.hidden = true;
      button("wall").setAttribute("aria-expanded", "false");
      body.classList.remove("theme-open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.focus({ preventScroll: true });
    }

    toggle.addEventListener("click", open);
    focusImage.addEventListener("load", placeFrame);
    window.addEventListener("resize", placeFrame);
    button("cancel").addEventListener("click", () => { close(); restore(); });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && draft && !button("save").disabled) { close(); restore(); }
    });
    panel.querySelectorAll("[data-step] button").forEach(choice => choice.addEventListener("click", () => {
      draft[choice.parentElement.dataset.step] = Number(choice.dataset.value);
      show();
    }));

    /* ---------- which part of the photo stays in view ---------- */

    function reframe() {
      apply(draft);
      placeFrame();
    }

    function zoomTo(value) {
      if (!draft || slider.disabled) return;
      draft.zoom = clamp(Math.round(value * 20) / 20, Number(slider.min), 3);
      reframe();
    }
    slider.addEventListener("input", () => zoomTo(Number(slider.value)));
    focusBox.addEventListener("wheel", event => {
      event.preventDefault();
      if (event.deltaY) zoomTo(Number(slider.value) - Math.sign(event.deltaY) * 0.05);
    }, { passive: false });

    const pointers = new Map();
    let drag, pinch;
    function distance() {
      const [a, b] = pointers.values();
      return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }

    function startDrag(event, resume) {
      const frame = focusFrame.getBoundingClientRect();
      const dx = event.clientX - frame.left - frame.width / 2, dy = event.clientY - frame.top - frame.height / 2;
      const inside = resume || (Math.abs(dx) <= frame.width / 2 && Math.abs(dy) <= frame.height / 2);
      drag = { dx: inside ? dx : 0, dy: inside ? dy : 0, tap: !inside };
    }

    function moveFrame(event) {
      const image = focusImage.getBoundingClientRect(), frame = focusFrame.getBoundingClientRect();
      const travelX = image.width - frame.width, travelY = image.height - frame.height;
      const percent = fraction => Math.round(clamp(fraction, 0, 1) * 1000) / 10;
      if (travelX > 0.1) draft.focus[0] = percent((event.clientX - drag.dx - image.left - frame.width / 2) / travelX);
      if (travelY > 0.1) draft.focus[1] = percent((event.clientY - drag.dy - image.top - frame.height / 2) / travelY);
      reframe();
    }

    focusBox.addEventListener("pointerdown", event => {
      if (!draft || slider.disabled || event.button !== 0 || pointers.size >= 2) return;
      focusBox.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, event);
      if (pointers.size === 1) startDrag(event, false);
      else pinch = { distance: Math.max(1, distance()), zoom: crop(draft).zoom };
    });
    focusBox.addEventListener("pointermove", event => {
      if (!pointers.has(event.pointerId) || !draft || slider.disabled) return;
      pointers.set(event.pointerId, event);
      if (pointers.size === 2) zoomTo(pinch.zoom * distance() / pinch.distance);
      else moveFrame(event);
    });
    function endDrag(event) {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size) startDrag(pointers.values().next().value, true);
      else if (drag.tap && event.type === "pointerup" && draft && !slider.disabled) moveFrame(event);
    }
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) focusBox.addEventListener(type, endDrag);

    focusBox.addEventListener("keydown", event => {
      if (["+", "=", "-"].includes(event.key)) {
        event.preventDefault();
        zoomTo(Number(slider.value) + (event.key === "-" ? -0.05 : 0.05));
        return;
      }
      const move = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
      if (!move) return;
      event.preventDefault();
      const { front } = crop(draft);
      if (front.width > innerWidth + 0.01) draft.focus[0] = clamp(draft.focus[0] + move[0], 0, 100);
      if (front.height > innerHeight + 0.01) draft.focus[1] = clamp(draft.focus[1] + move[1], 0, 100);
      reframe();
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
        Object.assign(draft, { photo_key: null, photo: URL.createObjectURL(blob), blob, shade, focus: [50, 40], zoom: 1, blur: draft.photo ? draft.blur : 0 });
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
      Object.assign(draft, { photo_key: null, photo: null, blob: null, shade: defaultShade, focus: [...DEFAULT.focus], zoom: 1, blur: DEFAULT.blur });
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
      panel.querySelectorAll("button, input").forEach(item => { item.disabled = on; });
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
        const { style, photo_key, focus, zoom, blur, veil, shade, clock } = draft;
        const result = await send("/api/home-theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ style, photo_key, focus, zoom, blur, veil, shade, clock }) }, "没有保存成功，请稍后再试");
        if (!result.theme) throw new Error("没有保存成功，请稍后再试");
        site.commit(result.theme);
        // Keep showing the local copy until the stored one has loaded, so the background doesn't blink.
        const preload = new Image();
        preload.onload = () => { if (!draft) restore(); };
        if (site.saved.photo) preload.src = site.saved.photo;
        busy(false);
        close();
      } catch (error) {
        busy(false);
        say(explain(error));
      }
    });

    button("reset").addEventListener("click", async () => {
      if (!confirm("恢复成原来的底片和抹茶风格吗？\n全站风格和首页底片都会恢复默认。")) return;
      busy(true);
      choosing += 1;
      say("正在恢复…");
      try {
        await send("/api/home-theme", { method: "DELETE" }, "没有恢复成功，请稍后再试");
        site.commit(null);
        busy(false);
        close();
        apply(null);
      } catch (error) {
        busy(false);
        say(explain(error));
      }
    });
  });
})();
