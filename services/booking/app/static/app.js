const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const CITIES = {
  Alger: "ALG",
  Oran: "ORN",
  Constantine: "CZL",
  Annaba: "AAE",
  Blida: "BLD",
  "Sétif": "SET",
  Tlemcen: "TLM",
  "Béjaïa": "BJA",
  Batna: "BTN",
  Ouargla: "OGX",
};

// The validation service listens on the next port: 8001 with Docker Compose, 30081 on Kubernetes.
const params = new URLSearchParams(location.search);
if (params.get("validation")) localStorage.setItem("validationUrl", params.get("validation"));
const VALIDATION_URL =
  localStorage.getItem("validationUrl") ||
  `${location.protocol}//${location.hostname}:${Number(location.port || 80) + 1}`;

const FAKE_QR = "TICKET:00000000-0000-0000-0000-000000000000";
const ICONS = {
  ready: '<svg viewBox="0 0 24 24"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M7 12h10"/></svg>',
  checking: '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-6.2-8.6"/></svg>',
  accepted: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  used: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  unknown: '<svg viewBox="0 0 24 24"><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5M12 18h.01"/></svg>',
  offline: '<svg viewBox="0 0 24 24"><path d="M12 22v-5M9 8V2M15 8V2M18 8v4a6 6 0 0 1-12 0V8z"/></svg>',
};
const ARROW = '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

let currentTicket = null;
let ticketsById = new Map();
let gateTimer = null;
let busy = false;

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const cityCode = (name) =>
  CITIES[name] || String(name).normalize("NFD").replace(/[̀-ͯ]/g, "").slice(0, 3).toUpperCase();
const shortId = (id) => (id ? id.slice(0, 8).toUpperCase() : "—");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const parseDate = (value) => new Date(/Z|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
const timeOf = (value) => parseDate(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const dayOf = (value) =>
  new Date(`${value}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const localIsoDate = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

async function api(url, options = {}) {
  const init = { ...options };
  if (init.body) init.headers = { "Content-Type": "application/json" };
  const response = await fetch(url, init);
  const isJson = (response.headers.get("content-type") || "").includes("json");
  const body = isJson ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(errorText(body) || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function errorText(body) {
  if (!body) return "";
  if (typeof body.detail === "string") return body.detail;
  if (Array.isArray(body.detail)) return body.detail.map((d) => String(d.msg).replace(/^Value error, /, "")).join(". ");
  return "";
}

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 3200);
}

/* navigation */
function showView(name) {
  if (!$(`#view-${name}`)) name = "book";
  $$(".tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.view === name));
  $$(".view").forEach((view) => view.classList.toggle("active", view.id === `view-${name}`));
  moveInk();
  history.replaceState(null, "", `#${name}`);
  if (name !== "gate") stopCamera();
  if (name === "gate") refreshScanLog();
  if (name === "board") refreshBoard();
}

function moveInk() {
  const active = $(".tab.active");
  const ink = $(".tab-ink");
  ink.style.width = `${active.offsetWidth}px`;
  ink.style.transform = `translateX(${active.offsetLeft}px)`;
}

/* service health */
async function checkHealth() {
  const targets = [
    ["#health-booking", ""],
    ["#health-validation", VALIDATION_URL],
  ];
  await Promise.all(
    targets.map(async ([selector, base]) => {
      const pill = $(selector);
      try {
        const health = await api(`${base}/health`);
        pill.className = "pill up";
        $("b", pill).textContent = health.version;
      } catch {
        pill.className = "pill down";
        $("b", pill).textContent = "down";
      }
    }),
  );
}

/* booking */
function fillCities() {
  const options = Object.keys(CITIES).map((city) => `<option>${esc(city)}</option>`).join("");
  $("#origin").innerHTML = options;
  $("#destination").innerHTML = options;
  $("#origin").value = "Alger";
  $("#destination").value = "Oran";
  const tomorrow = new Date(Date.now() + 86400000);
  $("#travel-date").value = localIsoDate(tomorrow);
  $("#travel-date").min = localIsoDate(new Date());
}

function drawPlaceholderQr() {
  let seed = 7;
  const random = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const size = 21;
  let cells = "";
  const finder = (x, y) =>
    `<rect x="${x}" y="${y}" width="7" height="7" rx="1.2"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3"/>`;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inFinder = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
      if (!inFinder && random() > 0.52) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
    }
  }
  $("#t-qr-placeholder").innerHTML =
    `<svg viewBox="0 0 21 21">${cells}${finder(0, 0)}${finder(14, 0)}${finder(0, 14)}</svg>`;
}

function previewDraft() {
  if (currentTicket) return;
  const origin = $("#origin").value;
  const destination = $("#destination").value;
  $("#t-from-code").textContent = cityCode(origin);
  $("#t-from").textContent = origin;
  $("#t-to-code").textContent = cityCode(destination);
  $("#t-to").textContent = destination;
  $("#t-name").textContent = $("#passenger").value.trim() || "Your name";
  $("#t-date").textContent = $("#travel-date").value ? dayOf($("#travel-date").value) : "—";
}

function showTicket(ticket, { animate = false } = {}) {
  currentTicket = ticket;
  const el = $("#ticket");
  el.classList.remove("draft");
  $("#t-from-code").textContent = cityCode(ticket.origin);
  $("#t-from").textContent = ticket.origin;
  $("#t-to-code").textContent = cityCode(ticket.destination);
  $("#t-to").textContent = ticket.destination;
  $("#t-name").textContent = ticket.passenger_name;
  $("#t-date").textContent = dayOf(ticket.travel_date);
  $("#t-price").textContent = `${Number(ticket.price).toLocaleString("en-US")} DA`;
  $("#t-id").textContent = shortId(ticket.ticket_id);

  const qrUrl = `/bookings/${ticket.ticket_id}/qr`;
  const img = $("#t-qr");
  if (img.getAttribute("src") !== qrUrl) img.src = qrUrl;
  img.hidden = false;
  $("#t-qr-placeholder").hidden = true;

  const stamp = $("#t-stamp");
  stamp.textContent = ticket.status === "valid" ? "VALID" : "USED";
  stamp.className = `stamp ${ticket.status}`;

  const download = $("#download-qr");
  download.href = qrUrl;
  download.download = `ticket-${shortId(ticket.ticket_id)}.png`;
  $("#ticket-actions").hidden = false;

  if (animate) {
    el.classList.remove("printing");
    void el.offsetWidth;
    el.classList.add("printing");
  }
}

function resetTicket() {
  currentTicket = null;
  const el = $("#ticket");
  el.classList.add("draft");
  el.classList.remove("printing");
  $("#t-qr").hidden = true;
  $("#t-qr").removeAttribute("src");
  $("#t-qr-placeholder").hidden = false;
  $("#t-price").textContent = "—";
  $("#t-id").textContent = "— — — —";
  $("#t-stamp").textContent = "DRAFT";
  $("#t-stamp").className = "stamp";
  $("#ticket-actions").hidden = true;
  previewDraft();
  $("#passenger").focus();
}

async function issueTicket(event) {
  event.preventDefault();
  const button = $("#issue");
  const errorBox = $("#form-error");
  errorBox.hidden = true;
  button.disabled = true;
  button.classList.add("loading");
  try {
    const ticket = await api("/bookings", {
      method: "POST",
      body: JSON.stringify({
        passenger_name: $("#passenger").value.trim(),
        origin: $("#origin").value,
        destination: $("#destination").value,
        travel_date: $("#travel-date").value,
      }),
    });
    currentTicket = null;
    showTicket(ticket, { animate: true });
    refreshTickets();
  } catch (error) {
    errorBox.textContent = error.status ? error.message : "The booking service is not reachable.";
    errorBox.hidden = false;
  } finally {
    button.disabled = false;
    button.classList.remove("loading");
  }
}

async function refreshTickets() {
  try {
    const tickets = await api("/bookings");
    ticketsById = new Map(tickets.map((t) => [t.ticket_id, t]));
    renderRecent(tickets);
    renderQuick(tickets);
    if (currentTicket && ticketsById.has(currentTicket.ticket_id)) {
      const fresh = ticketsById.get(currentTicket.ticket_id);
      if (fresh.status !== currentTicket.status) showTicket(fresh);
    }
    return tickets;
  } catch {
    return [];
  }
}

function renderRecent(tickets) {
  $("#recent-count").textContent = tickets.length ? `${tickets.length} latest` : "";
  $("#recent-tickets").innerHTML = tickets.length
    ? tickets
        .slice(0, 12)
        .map(
          (t) => `
      <button class="mini" data-id="${esc(t.ticket_id)}">
        <div class="codes">${esc(cityCode(t.origin))}${ARROW}${esc(cityCode(t.destination))}</div>
        <div class="who">${esc(t.passenger_name)}</div>
        <div class="foot"><span>${esc(dayOf(t.travel_date))}</span><span class="badge ${esc(t.status)}">${t.status === "valid" ? "Valid" : "Used"}</span></div>
      </button>`,
        )
        .join("")
    : '<div class="empty">No ticket yet. Issue the first one above.</div>';
}

function renderQuick(tickets) {
  const chips = tickets.slice(0, 5).map(
    (t) =>
      `<button class="chip ${t.status === "used" ? "used" : ""}" data-id="${esc(t.ticket_id)}"><i></i>${esc(t.passenger_name.split(" ")[0])} · ${esc(shortId(t.ticket_id))}</button>`,
  );
  chips.push('<button class="chip fake" data-fake="1"><i></i>Fake QR code</button>');
  $("#quick-tickets").innerHTML = chips.join("");
}

/* gate */
function setGate(state, title, subtitle, ticket = null) {
  const gate = $("#gate");
  gate.dataset.state = state;
  gate.classList.remove("flash", "open");
  void gate.offsetWidth;
  if (!["ready", "checking"].includes(state)) gate.classList.add("flash");
  if (state === "accepted") gate.classList.add("open");
  $("#gate-icon").innerHTML = ICONS[state];
  $("#gate-title").textContent = title;
  $("#gate-sub").textContent = subtitle;
  const info = $("#gate-ticket");
  if (ticket) {
    info.innerHTML = `<b>${esc(ticket.passenger_name)}</b><span>${esc(ticket.origin)} → ${esc(ticket.destination)}</span><span class="mono">${esc(shortId(ticket.ticket_id))}</span>`;
    info.hidden = false;
  } else {
    info.hidden = true;
  }
  clearTimeout(gateTimer);
  if (state === "accepted") gateTimer = setTimeout(() => gate.classList.remove("open"), 3500);
  if (!["ready", "checking"].includes(state)) {
    gateTimer = setTimeout(() => setGate("ready", "READY", "Scan a ticket to open the gate"), 9000);
  }
}

const RESULTS = {
  accepted: ["accepted", "ACCEPTED", "Welcome on board, have a good trip"],
  already_used: ["used", "ALREADY USED", "This ticket has already been used"],
  unknown: ["unknown", "UNKNOWN", "This QR code is not a valid ticket"],
};

async function validate(qrData) {
  if (busy) return;
  busy = true;
  setGate("checking", "CHECKING", "Asking the booking service…");
  try {
    const [result] = await Promise.all([
      api(`${VALIDATION_URL}/validate`, { method: "POST", body: JSON.stringify({ qr_data: qrData }) }),
      wait(650),
    ]);
    const known = result.ticket_id && result.result !== "unknown";
    const ticket = known ? await api(`/bookings/${result.ticket_id}`).catch(() => null) : null;
    const [state, title, subtitle] = RESULTS[result.result] || RESULTS.unknown;
    setGate(state, title, subtitle, ticket);
    beep(result.result);
    if (ticket && currentTicket && ticket.ticket_id === currentTicket.ticket_id) showTicket(ticket);
  } catch (error) {
    setGate("offline", "OFFLINE", error.status ? error.message : "validation-service is not reachable");
    beep("error");
  } finally {
    busy = false;
    refreshTickets();
    refreshScanLog();
  }
}

let audio = null;
function beep(result) {
  try {
    audio = audio || new AudioContext();
    const ok = result === "accepted";
    const notes = ok ? [740, 1110] : result === "unknown" ? [440, 330] : [240, 200];
    notes.forEach((frequency, i) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + i * 0.14;
      osc.type = ok ? "sine" : "triangle";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.13);
      osc.connect(gain).connect(audio.destination);
      osc.start(start);
      osc.stop(start + 0.14);
    });
  } catch {
    /* sound is optional */
  }
}

function setMode(mode) {
  $$("#scan-modes button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $$(".scan-pane").forEach((p) => p.classList.toggle("active", p.dataset.pane === mode));
  if (mode !== "camera") stopCamera();
}

function decodeImage(image) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1000 / Math.max(image.naturalWidth || image.videoWidth, image.naturalHeight || image.videoHeight));
  canvas.width = Math.round((image.naturalWidth || image.videoWidth) * scale);
  canvas.height = Math.round((image.naturalHeight || image.videoHeight) * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(data.data, data.width, data.height);
  return code ? code.data : null;
}

function hit() {
  const finder = $("#viewfinder");
  finder.classList.add("hit");
  setTimeout(() => finder.classList.remove("hit"), 700);
}

async function scanTicket(ticketId) {
  showView("gate");
  setMode("camera");
  const finder = $("#viewfinder");
  const sim = $("#sim-qr");
  $("#camera-idle").hidden = true;
  sim.hidden = false;
  sim.src = `/bookings/${ticketId}/qr`;
  finder.classList.add("scanning");
  try {
    await sim.decode();
    await wait(1100);
    const data = decodeImage(sim);
    hit();
    await validate(data || "");
  } catch {
    toast("Could not read this ticket");
  } finally {
    finder.classList.remove("scanning");
    setTimeout(() => {
      if (!stream) {
        sim.hidden = true;
        $("#camera-idle").hidden = false;
      }
    }, 1500);
  }
}

async function scanFile(file) {
  if (!file || !file.type.startsWith("image/")) return toast("Please choose an image file");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const data = decodeImage(image);
    if (!data) return toast("No QR code found in this image");
    await validate(data);
  } catch {
    toast("This image could not be read");
  } finally {
    URL.revokeObjectURL(url);
  }
}

let stream = null;
let scanLoop = null;
let lastCode = "";
let lastCodeAt = 0;

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) return toast("The camera is not available in this browser");
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch {
    return toast("Camera access was refused");
  }
  const video = $("#camera");
  video.srcObject = stream;
  await video.play();
  $("#sim-qr").hidden = true;
  $("#camera-idle").hidden = true;
  $("#viewfinder").classList.add("live", "scanning");
  $("#camera-toggle").textContent = "Stop camera";
  scanLoop = setInterval(() => {
    if (busy || video.readyState < 2) return;
    const data = decodeImage(video);
    if (!data) return;
    if (data === lastCode && Date.now() - lastCodeAt < 4000) return;
    lastCode = data;
    lastCodeAt = Date.now();
    hit();
    validate(data);
  }, 250);
}

function stopCamera() {
  clearInterval(scanLoop);
  scanLoop = null;
  if (stream) stream.getTracks().forEach((track) => track.stop());
  stream = null;
  const finder = $("#viewfinder");
  finder.classList.remove("live", "scanning");
  $("#camera").srcObject = null;
  $("#camera-idle").hidden = false;
  $("#camera-toggle").textContent = "Start camera";
}

async function refreshScanLog() {
  try {
    const validations = await api(`${VALIDATION_URL}/validations`);
    const labels = { accepted: "Accepted", already_used: "Already used", unknown: "Unknown" };
    $("#scan-log").innerHTML = validations.length
      ? validations
          .slice(0, 8)
          .map((v) => {
            const t = ticketsById.get(v.ticket_id);
            const what = t
              ? `<b>${esc(t.passenger_name)}</b> · ${esc(t.origin)} → ${esc(t.destination)}<span class="mono">${esc(shortId(v.ticket_id))}</span>`
              : `<span class="mono">${esc(v.qr_data.slice(0, 48))}</span>`;
            return `<li><span class="badge ${esc(v.result)}">${labels[v.result] || esc(v.result)}</span><span class="what">${what}</span><time>${esc(timeOf(v.validated_at))}</time></li>`;
          })
          .join("")
      : '<li class="empty">No scan yet.</li>';
  } catch {
    $("#scan-log").innerHTML = '<li class="empty">validation-service is not reachable.</li>';
  }
}

/* live board */
function countTo(el, value) {
  const from = Number(el.textContent) || 0;
  if (from === value) return;
  const start = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - start) / 600);
    el.textContent = Math.round(from + (value - from) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function drawDonut(stats) {
  const svg = $("#donut");
  $$(".seg", svg).forEach((s) => s.remove());
  const circumference = 2 * Math.PI * 48;
  const parts = [
    [stats.accepted, "var(--green)"],
    [stats.already_used, "var(--red)"],
    [stats.unknown, "var(--grey)"],
  ];
  let offset = 0;
  if (stats.total > 0) {
    for (const [value, color] of parts) {
      if (!value) continue;
      const length = (value / stats.total) * circumference;
      const seg = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      seg.setAttribute("class", "seg");
      seg.setAttribute("cx", "60");
      seg.setAttribute("cy", "60");
      seg.setAttribute("r", "48");
      seg.style.stroke = color;
      seg.style.strokeDasharray = `${Math.max(length - 2, 0.5)} ${circumference}`;
      seg.style.strokeDashoffset = `${-offset}`;
      svg.appendChild(seg);
      offset += length;
    }
  }
  $("#rate").textContent = `${Math.round(stats.acceptance_rate * 100)}%`;
}

async function refreshBoard() {
  try {
    const [stats, validations] = await Promise.all([
      api(`${VALIDATION_URL}/stats`),
      api(`${VALIDATION_URL}/validations`),
    ]);
    const tickets = await refreshTickets();
    countTo($("#k-total"), stats.total);
    countTo($("#k-accepted"), stats.accepted);
    countTo($("#k-used"), stats.already_used);
    countTo($("#k-unknown"), stats.unknown);
    drawDonut(stats);

    const labels = { accepted: "Accepted", already_used: "Already used", unknown: "Unknown" };
    $("#validations-body").innerHTML =
      validations
        .slice(0, 8)
        .map(
          (v) =>
            `<tr><td>${esc(timeOf(v.validated_at))}</td><td><span class="badge ${esc(v.result)}">${labels[v.result] || esc(v.result)}</span></td><td class="mono">${esc(v.ticket_id ? shortId(v.ticket_id) : "—")}</td></tr>`,
        )
        .join("") || '<tr><td colspan="3" class="muted">No scan yet</td></tr>';
    $("#tickets-body").innerHTML =
      tickets
        .slice(0, 8)
        .map(
          (t) =>
            `<tr><td><span class="name-cell">${esc(t.passenger_name)}</span></td><td><span class="route-cell">${esc(cityCode(t.origin))} → ${esc(cityCode(t.destination))}</span></td><td><span class="badge ${esc(t.status)}">${t.status === "valid" ? "Valid" : "Used"}</span></td></tr>`,
        )
        .join("") || '<tr><td colspan="3" class="muted">No ticket yet</td></tr>';
    $("#board-updated").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    $("#board-updated").textContent = "validation-service unreachable";
  }
}

/* wiring */
function init() {
  fillCities();
  drawPlaceholderQr();
  previewDraft();
  setGate("ready", "READY", "Scan a ticket to open the gate");
  $("#validation-docs").href = `${VALIDATION_URL}/docs`;

  $$(".tab").forEach((tab) => tab.addEventListener("click", () => showView(tab.dataset.view)));
  window.addEventListener("resize", moveInk);

  $("#booking-form").addEventListener("submit", issueTicket);
  ["#passenger", "#origin", "#destination", "#travel-date"].forEach((s) =>
    $(s).addEventListener("input", () => {
      if (currentTicket) resetTicket();
      previewDraft();
    }),
  );
  $("#swap").addEventListener("click", (event) => {
    const origin = $("#origin").value;
    $("#origin").value = $("#destination").value;
    $("#destination").value = origin;
    event.currentTarget.classList.toggle("spin");
    if (currentTicket) resetTicket();
    previewDraft();
  });
  $("#new-ticket").addEventListener("click", resetTicket);
  $("#send-to-gate").addEventListener("click", () => currentTicket && scanTicket(currentTicket.ticket_id));
  $("#recent-tickets").addEventListener("click", (event) => {
    const card = event.target.closest(".mini");
    if (!card) return;
    showTicket(ticketsById.get(card.dataset.id), { animate: true });
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  $$("#scan-modes button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  $("#camera-toggle").addEventListener("click", () => (stream ? stopCamera() : startCamera()));
  $("#qr-file").addEventListener("change", (event) => {
    scanFile(event.target.files[0]);
    event.target.value = "";
  });
  const drop = $("#dropzone");
  ["dragenter", "dragover"].forEach((type) =>
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add("over");
    }),
  );
  ["dragleave", "drop"].forEach((type) => drop.addEventListener(type, () => drop.classList.remove("over")));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    scanFile(event.dataTransfer.files[0]);
  });
  $("#code-form").addEventListener("submit", (event) => {
    event.preventDefault();
    validate($("#qr-input").value.trim());
  });
  $("#quick-tickets").addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");
    if (!chip) return;
    if (chip.dataset.fake) validate(FAKE_QR);
    else scanTicket(chip.dataset.id);
  });

  showView(location.hash.slice(1) || "book");
  checkHealth();
  refreshTickets();
  setInterval(checkHealth, 10000);
  setInterval(() => {
    if ($("#view-board").classList.contains("active")) refreshBoard();
    if ($("#view-gate").classList.contains("active")) refreshScanLog();
  }, 5000);
}

document.addEventListener("DOMContentLoaded", init);
