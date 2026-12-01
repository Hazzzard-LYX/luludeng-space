const wall = document.getElementById("photo-loop");
const wallSide = wall.closest(".wall-side");
const total = document.getElementById("stream-total");
const api = window.LULU_API;
let photoServiceOnline = false;
let galleryPhotos = [];

function seed(text) {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return Math.abs(value);
}

const captionOf = photo => photo.name.replace(/[（_]/g, " ").replace(/[）]/g, "");

// The wall no longer rolls by itself: it is a normal scrolling area (wheel, trackpad, finger), and clicking a photo
// opens it large in the viewer below.
async function buildGallery() {
  const { online, photos } = await api.loadPhotos();
  photoServiceOnline = online;
  setUploadAvailability();

  const ordered = [...photos].sort((a, b) => seed(a.src) - seed(b.src));
  galleryPhotos = ordered;
  const columnCount = matchMedia("(max-width:760px)").matches ? 3 : 5;
  const columns = Array.from({ length: columnCount }, (_, index) => {
    const column = document.createElement("section"), track = document.createElement("div"), set = document.createElement("div");
    column.className = "moving-column";
    track.className = "column-track";
    set.className = "column-set";
    column.style.setProperty("--column-width", `${index % 2 ? 1.06 : .94}fr`);
    track.appendChild(set);
    column.appendChild(track);
    wall.appendChild(column);
    return { set };
  });
  total.textContent = String(ordered.length).padStart(2, "0");

  ordered.forEach((photo, index) => {
    const target = columns[index % columnCount], figure = document.createElement("figure"), img = document.createElement("img"),
      caption = document.createElement("figcaption"), number = document.createElement("span"), remove = document.createElement("button"),
      random = seed(photo.src);
    figure.style.setProperty("--tilt", `${(random % 31 - 15) / 10}deg`);
    figure.style.setProperty("--width", `${88 + random % 15}%`);
    figure.style.setProperty("--gap", `${7 + random % 13}px`);
    figure.style.setProperty("--side", `${random % 2 ? "auto 0 0 auto" : "auto auto 0 0"}`);
    figure.tabIndex = 0;
    figure.setAttribute("role", "button");
    figure.setAttribute("aria-label", `放大查看：${captionOf(photo)}`);
    figure.addEventListener("click", () => openViewer(index));
    figure.addEventListener("keydown", event => {
      if (event.target === figure && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        openViewer(index);
      }
    });
    img.src = photo.src;
    img.alt = photo.name;
    img.loading = "eager";
    caption.textContent = captionOf(photo);
    number.textContent = String(index + 1).padStart(2, "0");
    remove.type = "button";
    remove.className = "delete-photo";
    remove.textContent = "删除照片";
    remove.hidden = !online;
    remove.addEventListener("click", event => deletePhoto(event, photo));
    figure.append(img, caption, number, remove);
    target.set.appendChild(figure);
  });

  updateCounter();
}

async function deletePhoto(event, photo) {
  event.preventDefault();
  event.stopPropagation();
  if (!confirm(`确定从照片墙删除“${photo.name}”吗？`)) return;
  const query = photo.uploaded ? `id=${encodeURIComponent(photo.id)}` : `path=${encodeURIComponent(photo.src)}`;
  try {
    const response = await api.request(`/api/photos?${query}`, { method: "DELETE" });
    const result = await api.readJson(response);
    if (!response.ok) return alert(result.error || "删除失败");
    location.reload();
  } catch {
    alert("无法连接照片服务，请检查网络后再试。");
  }
}

// The corner counter follows how far down the wall has been scrolled (01 at the top, the last number at the bottom).
function updateCounter() {
  const count = galleryPhotos.length;
  const room = wallSide.scrollHeight - wallSide.clientHeight;
  const progress = room > 0 ? wallSide.scrollTop / room : 0;
  const current = count ? Math.round(progress * (count - 1)) + 1 : 0;
  document.getElementById("stream-current").textContent = String(current).padStart(2, "0");
}
wallSide.addEventListener("scroll", updateCounter, { passive: true });
window.addEventListener("resize", updateCounter);

/* ---------- photo viewer ---------- */
// Click a photo to see it large. ‹ › buttons, arrow keys or a sideways swipe go to the previous / next photo (wrapping
// around); ×, Esc or clicking outside the photo closes it.
const viewer = document.getElementById("photo-viewer");
const viewerImage = document.getElementById("viewer-image");
const viewerCaption = document.getElementById("viewer-caption");
const viewerIndex = document.getElementById("viewer-index");
const viewerStage = viewer.querySelector(".viewer-stage");
let viewerAt = -1;
let viewerReturnFocus = null;

function showInViewer(index) {
  const count = galleryPhotos.length;
  if (!count) return;
  viewerAt = (index + count) % count;
  const photo = galleryPhotos[viewerAt];
  viewerImage.src = photo.src;
  viewerImage.alt = photo.name;
  viewerCaption.textContent = captionOf(photo);
  viewerIndex.textContent = `${String(viewerAt + 1).padStart(2, "0")} / ${String(count).padStart(2, "0")}`;
  // Warm up the neighbours so the arrows feel instant.
  [viewerAt - 1, viewerAt + 1].forEach(near => { new Image().src = galleryPhotos[(near + count) % count].src; });
}

function openViewer(index) {
  viewerReturnFocus = document.activeElement;
  showInViewer(index);
  viewer.hidden = false;
  document.body.classList.add("viewer-open");
  document.getElementById("viewer-close").focus();
}

function closeViewer() {
  if (viewer.hidden) return;
  viewer.hidden = true;
  document.body.classList.remove("viewer-open");
  viewerImage.removeAttribute("src");
  viewerAt = -1;
  if (viewerReturnFocus && document.contains(viewerReturnFocus)) viewerReturnFocus.focus({ preventScroll: true });
}

document.getElementById("viewer-close").addEventListener("click", closeViewer);
document.getElementById("viewer-prev").addEventListener("click", () => showInViewer(viewerAt - 1));
document.getElementById("viewer-next").addEventListener("click", () => showInViewer(viewerAt + 1));
viewer.addEventListener("click", event => {
  if (event.target === viewer || event.target === viewerStage) closeViewer();
});
document.addEventListener("keydown", event => {
  if (viewer.hidden) return;
  if (event.key === "Escape") { event.preventDefault(); closeViewer(); }
  else if (event.key === "ArrowLeft") { event.preventDefault(); showInViewer(viewerAt - 1); }
  else if (event.key === "ArrowRight") { event.preventDefault(); showInViewer(viewerAt + 1); }
});

let swipeStart = null;
viewer.addEventListener("touchstart", event => {
  if (event.touches.length !== 1) { swipeStart = null; return; }
  swipeStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
}, { passive: true });
viewer.addEventListener("touchend", event => {
  if (!swipeStart) return;
  const dx = event.changedTouches[0].clientX - swipeStart.x, dy = event.changedTouches[0].clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) showInViewer(viewerAt + (dx < 0 ? 1 : -1));
}, { passive: true });

const form = document.getElementById("upload-form"), fileInput = document.getElementById("photo-file"), addressInput = document.getElementById("photo-address"),
  fileLabel = document.getElementById("file-label"), status = document.getElementById("upload-status");
const fileDrop = form.querySelector(".file-drop");
// Several photos can go up together; they all get the same address (one footprint on the map).
const MAX_PHOTOS_PER_UPLOAD = 20;
const EMPTY_FILE_LABEL = matchMedia("(hover:hover) and (pointer:fine)").matches ? "选择或拖入照片（可多张）" : "选择本地照片（可多张）";
fileLabel.textContent = EMPTY_FILE_LABEL;
fileInput.addEventListener("change", () => {
  const files = [...fileInput.files];
  fileLabel.textContent = files.length > 1 ? `已选 ${files.length} 张照片` : files[0]?.name || EMPTY_FILE_LABEL;
  if (files.length > MAX_PHOTOS_PER_UPLOAD) status.textContent = `一次最多上传 ${MAX_PHOTOS_PER_UPLOAD} 张，请少选一些。`;
  else if (status.textContent.startsWith("一次最多上传")) status.textContent = "";
});

/* ---------- drag and drop (desktop) ---------- */
// A photo dragged anywhere onto the page opens the upload panel and lands in the file picker.
const hasFiles = event => [...(event.dataTransfer?.types || [])].includes("Files");
let dragDepth = 0;
function setDragging(on) {
  document.body.classList.toggle("photo-dragging", on);
  fileDrop.classList.toggle("dragover", on);
}
window.addEventListener("dragenter", event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  if (dragDepth++ === 0) {
    if (document.body.classList.contains("manager-collapsed")) setPanel(true);
    setDragging(true);
  }
});
window.addEventListener("dragover", event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});
window.addEventListener("dragleave", event => {
  if (!hasFiles(event)) return;
  if (--dragDepth <= 0) { dragDepth = 0; setDragging(false); }
});
window.addEventListener("drop", event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  setDragging(false);
  const images = [...event.dataTransfer.files].filter(file => file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|avif)$/i.test(file.name));
  if (!images.length) { status.textContent = "拖进来的不是照片，请拖入 JPG、PNG、WEBP、GIF 或 AVIF。"; return; }
  const picked = new DataTransfer();
  images.slice(0, MAX_PHOTOS_PER_UPLOAD).forEach(file => picked.items.add(file));
  fileInput.files = picked.files;
  fileInput.dispatchEvent(new Event("change"));
  status.textContent = images.length > MAX_PHOTOS_PER_UPLOAD ? `一次最多上传 ${MAX_PHOTOS_PER_UPLOAD} 张，已选前 ${MAX_PHOTOS_PER_UPLOAD} 张。` : "";
  addressInput.focus();
});

/* ---------- collapsible upload panel ---------- */
// Phones: starts collapsed and opens as a bottom sheet. Desktop: remembers the last choice in this browser.
const manager = document.getElementById("gallery-manager");
const managerOpen = document.getElementById("manager-open");
const managerClose = document.getElementById("manager-close");
const PANEL_KEY = "lulu-dengdeng-upload-panel";
const isPhone = () => matchMedia("(max-width:760px)").matches;

function setPanel(open, { remember = true, focus = false } = {}) {
  document.body.classList.toggle("manager-collapsed", !open);
  managerOpen.setAttribute("aria-expanded", String(open));
  managerClose.setAttribute("aria-expanded", String(open));
  if (remember && !isPhone()) {
    try { localStorage.setItem(PANEL_KEY, open ? "open" : "closed"); } catch {}
  }
  if (focus) (open ? managerClose : managerOpen).focus();
}

let savedPanel = null;
try { savedPanel = localStorage.getItem(PANEL_KEY); } catch {}
setPanel(!isPhone() && savedPanel !== "closed", { remember: false });

managerOpen.addEventListener("click", () => setPanel(true, { focus: true }));
managerClose.addEventListener("click", () => setPanel(false, { focus: true }));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && isPhone() && !document.body.classList.contains("manager-collapsed")) setPanel(false, { focus: true });
});
// On phones, tapping the dimmed photos behind the sheet closes it.
document.addEventListener("click", event => {
  if (!isPhone() || document.body.classList.contains("manager-collapsed")) return;
  if (!manager.contains(event.target) && !managerOpen.contains(event.target)) setPanel(false);
});

function setUploadAvailability() {
  form.querySelector("button").disabled = !photoServiceOnline;
  status.textContent = photoServiceOnline ? "" : "照片服务暂时连不上，现在只能浏览照片。";
}

function uploadPhoto(file, address, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest(),
      url = api.url(`/api/photos?address=${encodeURIComponent(address)}&filename=${encodeURIComponent(file.name)}`);
    request.open("POST", url);
    request.withCredentials = true;
    request.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    request.upload.addEventListener("progress", event => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round(event.loaded / event.total * 100)));
    });
    request.addEventListener("load", () => {
      let result;
      try { result = JSON.parse(request.responseText); } catch { reject(new Error(`服务器返回异常（${request.status || "无状态码"}）`)); return; }
      if (request.status === 401) { location.replace(`login.html?next=us.html`); return; }
      if (request.status < 200 || request.status >= 300) { reject(new Error(result.error || `上传失败（${request.status}）`)); return; }
      resolve(result);
    });
    request.addEventListener("error", () => reject(new Error("无法连接照片服务，请检查网络后再试。")));
    request.addEventListener("abort", () => reject(new Error("上传已取消。")));
    request.send(file);
  });
}

const PHOTO_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "avif"];
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
// Phone originals are often 3-6 MB at 4000+ px, far more than the wall or the full-screen viewer can show, and they
// upload slowly. Shrink to at most 2048 px on the long side as a JPEG (quality .88) in the browser first.
const PHOTO_MAX_SIDE = 2048;
const PHOTO_QUALITY = 0.88;

async function shrinkPhoto(file) {
  if (file.type === "image/gif" || /\.gif$/i.test(file.name)) return file; // keep animations
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff"; // transparent PNG areas would otherwise turn black in a JPEG
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", PHOTO_QUALITY));
    if (!blob || blob.size >= file.size) return file; // already small enough: keep the original
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "photo"}.jpg`, { type: "image/jpeg" });
  } catch {
    return file; // the browser can't read it here; send the original and let the server check it
  }
}

function photoProblem(file) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (!PHOTO_EXTENSIONS.includes(extension)) return "格式不支持";
  if (file.size > MAX_PHOTO_BYTES) return "超过 25MB";
  return "";
}

// Photos go up one after another with the same address. A known address shows them right away; a new address keeps
// them waiting until the footprint is placed on the map, where all of them are confirmed together.
form.addEventListener("submit", async event => {
  event.preventDefault();
  const files = [...fileInput.files], address = addressInput.value.trim(), button = form.querySelector("button");
  if (!files.length || !address) { status.textContent = "请选择照片并填写地址。"; return; }
  if (files.length > MAX_PHOTOS_PER_UPLOAD) { status.textContent = `一次最多上传 ${MAX_PHOTOS_PER_UPLOAD} 张，请少选一些。`; return; }
  const problems = files.map(file => [file, photoProblem(file)]).filter(([, problem]) => problem);
  if (problems.length) {
    const list = problems.slice(0, 3).map(([file, problem]) => `${file.name}（${problem}）`).join("、");
    status.textContent = `${files.length > 1 ? "这些照片不能上传" : "这张照片不能上传"}：${list}${problems.length > 3 ? ` 等 ${problems.length} 张` : ""}。支持 JPG、PNG、WEBP、GIF、AVIF，每张最大 25MB。`;
    return;
  }

  button.disabled = true;
  const pendingIds = [], failed = [];
  let saved = 0, placeAddress = address;
  for (const [index, file] of files.entries()) {
    const which = files.length > 1 ? `第 ${index + 1} / ${files.length} 张` : "照片";
    status.textContent = `正在压缩${which}…`;
    try {
      const prepared = await shrinkPhoto(file);
      status.textContent = `正在上传${which}… 0%`;
      const result = await uploadPhoto(prepared, address, percent => { status.textContent = `正在上传${which}… ${percent}%`; });
      saved += 1;
      placeAddress = result.address || placeAddress;
      if (result.needsLocation && result.pendingId) pendingIds.push(result.pendingId);
    } catch (error) {
      failed.push(`${file.name}（${error.message || "上传失败"}）`);
    }
  }

  if (!saved) {
    status.textContent = failed.length === 1 ? `上传失败：${failed[0]}` : `${failed.length} 张都没有上传成功：${failed.slice(0, 2).join("、")}`;
    button.disabled = false;
    return;
  }
  const failedNote = failed.length ? `${failed.length} 张没有上传成功：${failed.slice(0, 2).join("、")}${failed.length > 2 ? " 等" : ""}。` : "";
  const wait = failed.length ? 3500 : 350;
  if (pendingIds.length) {
    status.textContent = `${failedNote}${pendingIds.length > 1 ? `${pendingIds.length} 张照片` : "照片"}已暂存，正在前往地图添加足迹…`;
    setTimeout(() => {
      location.href = `places.html?pending=${pendingIds.map(encodeURIComponent).join(",")}&address=${encodeURIComponent(placeAddress)}`;
    }, wait);
    return;
  }
  status.textContent = `${failedNote}${saved > 1 ? `${saved} 张照片` : "照片"}已保存到现有地址，正在刷新照片墙…`;
  setTimeout(() => location.reload(), wait);
});

buildGallery();
