/*
 * Sincronización con GitHub + avisos locales.
 *
 * Idea general (simple a propósito):
 *  - La app sigue guardando todo en el dispositivo (localStorage), así funciona sin internet.
 *  - Cada vez que cambian los datos, se sube un archivo datos.json a la rama "datos" de tu repositorio.
 *  - Al abrir la app (o volver a ella) se revisa si hay una versión más nueva en GitHub y se descarga.
 *  - Si dos dispositivos cambiaron cosas a la vez, la app te pregunta con cuál quedarte (no mezcla en silencio).
 *  - El token vive solo en este dispositivo: no entra en los respaldos ni se sube a GitHub.
 */
(function () {
  "use strict";

  const app = window.MiOrden;
  if (!app) return;

  const CFG_KEY = "mi-orden-sync-config";
  const META_KEY = "mi-orden-sync-meta";
  const AVISOS_KEY = "mi-orden-avisos";
  const BRANCH = "datos";
  const FILE = "datos.json";
  const API = "https://api.github.com";
  const PUSH_DELAY = 2500;
  const PULL_MIN_GAP = 30000;
  const AVISOS_DAYS = 3;

  let cfg = readJson(CFG_KEY, null);
  if (!cfg || !cfg.repo || !cfg.token) cfg = null;
  let meta = readJson(META_KEY, null) || { sha: null, remoteSavedAt: null, lastSyncAt: null, dirty: false };
  let lastFp = fingerprint();
  let busy = false;
  let pushTimer = null;
  let lastPullAt = 0;
  let pendingChoice = null; // { kind: "first" | "conflict", remote }
  let state = cfg ? { kind: "idle", message: "" } : { kind: "off", message: "" };
  let confirmingDisconnect = false;
  let firstSyncDone = false;

  /* ---------- utilidades ---------- */

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* sin espacio o bloqueado */ }
  }

  function stable(value) {
    if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).sort().map(function (key) {
        return JSON.stringify(key) + ":" + stable(value[key]);
      }).join(",") + "}";
    }
    return JSON.stringify(value === undefined ? null : value);
  }

  // Datos "de verdad" (sin pantalla actual, mes elegido, etc.).
  function dataOnly() {
    const current = app.getState();
    const data = {};
    Object.keys(current).forEach(function (key) {
      if (app.uiKeys.indexOf(key) < 0) data[key] = current[key];
    });
    return data;
  }

  // Los gastos sin pagar se generan solos al abrir cada mes, así que no cuentan como cambio del usuario.
  function fingerprint() {
    const data = dataOnly();
    const kept = {};
    Object.keys(data.entries || {}).forEach(function (key) {
      const entry = data.entries[key];
      if (entry && (entry.paid || entry.paidAt || entry.paidAmount != null)) kept[key] = entry;
    });
    data.entries = kept;
    return stable(data);
  }

  function encodeBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }

  function decodeBase64(base64) {
    const binary = atob(String(base64).replace(/\s/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function formatDateTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" });
  }

  function localDayKey() {
    const date = new Date();
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  }

  function saveMeta() { writeJson(META_KEY, meta); }

  /* ---------- API de GitHub ---------- */

  function gh(path, options) {
    const settings = options || {};
    const headers = { Accept: "application/vnd.github+json", Authorization: "Bearer " + cfg.token };
    if (settings.body) headers["Content-Type"] = "application/json";
    return fetch(API + path, { method: settings.method || "GET", headers: headers, body: settings.body, cache: "no-store" });
  }

  function httpError(res) {
    const error = new Error("");
    error.status = res.status;
    if (res.status === 401) error.message = "El token no es válido o venció. Generá uno nuevo y volvé a conectar.";
    else if (res.status === 403) error.message = "GitHub rechazó el acceso (permisos del token o límite de uso).";
    else if (res.status === 404) error.message = "No se encontró el repositorio. Revisá el nombre y que el token tenga acceso a él.";
    else error.message = "GitHub respondió con el error " + res.status + ".";
    return error;
  }

  function isNetworkError(error) {
    return error && !error.status && (error.name === "TypeError" || navigator.onLine === false);
  }

  async function fetchRemote() {
    const res = await gh("/repos/" + cfg.repo + "/contents/" + FILE + "?ref=" + BRANCH);
    if (res.status === 404) return { missing: true };
    if (!res.ok) throw httpError(res);
    const json = await res.json();
    let payload;
    try { payload = JSON.parse(decodeBase64(json.content)); } catch (error) { payload = null; }
    if (!payload || payload.format !== "mi-orden-sync" || !app.isValidSyncState(payload.state)) {
      const bad = new Error("El archivo datos.json de GitHub no tiene el formato esperado. No lo toqué.");
      bad.status = 0;
      bad.fatal = true;
      throw bad;
    }
    return { sha: json.sha, payload: payload };
  }

  async function ensureBranch() {
    const repoRes = await gh("/repos/" + cfg.repo);
    if (!repoRes.ok) throw httpError(repoRes);
    const repoInfo = await repoRes.json();
    const refRes = await gh("/repos/" + cfg.repo + "/git/ref/heads/" + encodeURIComponent(repoInfo.default_branch));
    if (!refRes.ok) throw httpError(refRes);
    const ref = await refRes.json();
    const createRes = await gh("/repos/" + cfg.repo + "/git/refs", {
      method: "POST",
      body: JSON.stringify({ ref: "refs/heads/" + BRANCH, sha: ref.object.sha })
    });
    if (!createRes.ok && createRes.status !== 422) throw httpError(createRes);
  }

  async function putFile(body) {
    return gh("/repos/" + cfg.repo + "/contents/" + FILE, { method: "PUT", body: JSON.stringify(body) });
  }

  async function push() {
    const sentFp = fingerprint();
    const savedAt = new Date().toISOString();
    const payload = { format: "mi-orden-sync", version: 1, savedAt: savedAt, state: dataOnly() };
    const body = {
      message: "Datos " + savedAt.slice(0, 16).replace("T", " "),
      content: encodeBase64(JSON.stringify(payload, null, 1)),
      branch: BRANCH
    };
    if (meta.sha) body.sha = meta.sha;
    let res = await putFile(body);
    if (res.status === 404) {
      // Puede ser que todavía no exista la rama "datos": la creo y reintento una vez.
      await ensureBranch();
      res = await putFile(body);
    }
    if (res.status === 409 || res.status === 422) {
      const conflict = new Error("conflict");
      conflict.code = "conflict";
      throw conflict;
    }
    if (!res.ok) throw httpError(res);
    const json = await res.json();
    meta.sha = json.content && json.content.sha ? json.content.sha : meta.sha;
    meta.remoteSavedAt = savedAt;
    meta.lastSyncAt = Date.now();
    if (lastFp === sentFp) meta.dirty = false;
    saveMeta();
  }

  function applyRemote(remote) {
    app.applyRemoteState(remote.payload.state);
    meta.sha = remote.sha;
    meta.remoteSavedAt = remote.payload.savedAt || null;
    meta.lastSyncAt = Date.now();
    meta.dirty = false;
    saveMeta();
    lastFp = fingerprint();
  }

  /* ---------- lógica principal ---------- */

  async function sync(reason) {
    if (!cfg || busy || pendingChoice) return;
    busy = true;
    setState("sync");
    try {
      if (reason === "save" && meta.sha && meta.dirty) {
        try {
          await push();
          setState("ok");
          return;
        } catch (error) {
          if (error.code !== "conflict") throw error;
        }
      }
      const remote = await fetchRemote();
      lastPullAt = Date.now();
      if (remote.missing) {
        meta.sha = null;
        await push();
        setState("ok");
      } else if (!meta.sha) {
        pendingChoice = { kind: "first", remote: remote };
        setState("choice");
        showChoice();
      } else if (remote.sha !== meta.sha) {
        if (meta.dirty) {
          pendingChoice = { kind: "conflict", remote: remote };
          setState("choice");
          showChoice();
        } else {
          applyRemote(remote);
          setState("ok");
          if (reason !== "silent") app.toast("Se cargaron los datos más recientes de GitHub.");
        }
      } else if (meta.dirty) {
        await push();
        setState("ok");
      } else {
        meta.lastSyncAt = Date.now();
        saveMeta();
        setState("ok");
      }
      if (reason === "manual" && state.kind === "ok") app.toast("Todo sincronizado con GitHub.");
    } catch (error) {
      if (error.code === "conflict") {
        // Alguien subió algo justo en el medio: volvemos a empezar con datos frescos.
        busy = false;
        return await sync("conflict-retry");
      }
      if (isNetworkError(error)) setState("offline");
      else setState("error", error.message || "No se pudo sincronizar.");
      if (reason === "manual" || reason === "connect") app.toast(state.kind === "offline" ? "Sin conexión. Queda pendiente." : state.message);
    } finally {
      busy = false;
      firstSyncDone = true;
      if (state.kind === "ok" && meta.dirty && !pendingChoice) schedulePush();
      refreshModal();
      if (state.kind === "ok" || state.kind === "offline" || state.kind === "error") checkAvisos(false);
    }
  }

  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { sync("save"); }, PUSH_DELAY);
  }

  function onSave() {
    if (!cfg) return;
    const fp = fingerprint();
    if (fp === lastFp) return;
    lastFp = fp;
    meta.dirty = true;
    saveMeta();
    if (!busy && !pendingChoice) setState("pending");
    schedulePush();
  }

  function useRemote() {
    if (!pendingChoice) return;
    const remote = pendingChoice.remote;
    pendingChoice = null;
    try {
      applyRemote(remote);
      setState("ok");
      app.closeModal();
      app.toast("Se cargaron los datos de GitHub.");
    } catch (error) {
      setState("error", error.message);
    }
  }

  async function useLocal() {
    if (!pendingChoice) return;
    const remote = pendingChoice.remote;
    pendingChoice = null;
    meta.sha = remote.sha;
    saveMeta();
    app.closeModal();
    busy = true;
    setState("sync");
    try {
      await push();
      setState("ok");
      app.toast("GitHub quedó con los datos de este dispositivo.");
    } catch (error) {
      if (error.code === "conflict") { busy = false; return await sync("conflict-retry"); }
      setState(isNetworkError(error) ? "offline" : "error", error.message);
    } finally {
      busy = false;
      refreshModal();
    }
  }

  /* ---------- estado visible ---------- */

  const LABELS = {
    off: "Sin sincronizar",
    idle: "Sincronizado",
    ok: "Sincronizado",
    sync: "Sincronizando…",
    pending: "Cambios pendientes",
    offline: "Sin conexión",
    error: "Error de sincronización",
    choice: "Falta decidir"
  };

  function setState(kind, message) {
    state = { kind: kind, message: message || "" };
    renderStatus();
  }

  function statusDetail() {
    if (state.kind === "off") return "Guardado solo en este dispositivo";
    if (state.kind === "error") return state.message;
    if (state.kind === "offline") return "Se subirá cuando vuelva internet";
    if (state.kind === "choice") return "Tocá para elegir qué datos conservar";
    if (state.kind === "pending") return "Se subirán en unos segundos";
    if (state.kind === "sync") return "Hablando con GitHub…";
    return meta.lastSyncAt ? "Última vez: " + formatDateTime(meta.lastSyncAt) : "Conectado a GitHub";
  }

  function renderStatus() {
    const button = document.getElementById("sync-button");
    if (button) {
      button.dataset.state = state.kind;
      button.title = LABELS[state.kind] + " · " + statusDetail();
      const label = document.getElementById("sync-label");
      if (label) label.textContent = state.kind === "error" ? "Error" : (state.kind === "pending" ? "Pendiente" : (state.kind === "offline" ? "Sin conexión" : LABELS[state.kind]));
    }
    const strong = document.querySelector(".privacy-card strong");
    if (strong) strong.textContent = !cfg ? "Solo en este dispositivo" : (state.kind === "error" ? "Problema de sincronización" : (state.kind === "choice" ? "Falta decidir qué datos usar" : (state.kind === "offline" ? "Sin conexión" : "Sincronizado con GitHub")));
    const small = document.getElementById("storage-status");
    if (small) small.textContent = cfg ? LABELS[state.kind] + " · " + statusDetail() : "Guardado automáticamente";
    const footer = document.querySelector(".app-footer");
    if (footer) footer.textContent = cfg
      ? "Tus datos se guardan en este dispositivo y se sincronizan con tu repositorio de GitHub."
      : "Tus datos se guardan en este navegador y no se envían a internet.";
  }

  /* ---------- ventanas ---------- */

  let modalMode = null; // "settings" | "choice"

  function openSettings() {
    confirmingDisconnect = false;
    if (pendingChoice) { showChoice(); return; }
    renderSettings();
  }

  function refreshModal() {
    if (modalMode === "settings" && document.getElementById("sync-modal-marker")) renderSettings();
  }

  function renderSettings() {
    const esc = app.escapeHtml;
    modalMode = "settings";
    if (!cfg) {
      const body = '<form id="sync-form"><div class="modal-body" id="sync-modal-marker"><div class="form-grid">' +
        '<div class="field full"><label for="sync-repo">Repositorio de GitHub</label><input id="sync-repo" name="repo" placeholder="tu-usuario/217-recordatorios" autocomplete="off" autocapitalize="off" spellcheck="false" required></div>' +
        '<div class="field full"><label for="sync-token">Token de acceso</label><input id="sync-token" name="token" type="password" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false" required></div>' +
        '</div><div class="modal-note"><strong>Cómo crear el token (una sola vez):</strong><br>' +
        '1. En GitHub: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.<br>' +
        '2. Repository access: «Only select repositories» y elegí tu repositorio.<br>' +
        '3. Permissions → Repository permissions → <strong>Contents: Read and write</strong>.<br>' +
        '4. Generalo, copialo y pegalo acá. Se guarda solo en este dispositivo; en el otro tenés que pegarlo de nuevo.</div></div>' +
        '<div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button button-primary" type="submit">Conectar</button></div></div></form>';
      app.showModal("Sincronizar con GitHub", "Tus datos se guardan en tu repositorio y se actualizan solos en tus dispositivos.", body, "");
      return;
    }
    const avisos = readJson(AVISOS_KEY, {});
    const supportsNotifications = "Notification" in window;
    const avisosOn = Boolean(avisos.enabled) && supportsNotifications && Notification.permission === "granted";
    const dot = { ok: "#5f9c75", idle: "#5f9c75", sync: "#c9a13a", pending: "#c9a13a", offline: "#9aa39c", error: "#c4574f", choice: "#c4574f" }[state.kind] || "#9aa39c";
    const body = '<div class="modal-body" id="sync-modal-marker">' +
      '<div class="sync-summary"><span class="sync-dot" style="background:' + dot + '"></span><div><strong>' + esc(LABELS[state.kind]) + '</strong><small>' + esc(statusDetail()) + '</small></div></div>' +
      '<div class="sync-facts"><span>Repositorio</span><strong>' + esc(cfg.repo) + '</strong><span>Rama de datos</span><strong>' + BRANCH + '</strong></div>' +
      '<div class="sync-actions"><button class="button button-primary" type="button" data-action="sync-now"' + (busy ? " disabled" : "") + '>Sincronizar ahora</button></div>' +
      '<div class="sync-section"><h3>Avisos en este dispositivo</h3><p>' +
      (supportsNotifications
        ? (avisosOn ? "Activados: al abrir la app cada día te muestro lo que vence en los próximos " + AVISOS_DAYS + " días o ya venció." : "Recibí una notificación al abrir la app si algo vence en los próximos " + AVISOS_DAYS + " días o ya venció.")
        : "Este navegador no admite notificaciones.") + '</p>' +
      (supportsNotifications ? '<button class="button button-secondary" type="button" data-action="' + (avisosOn ? "avisos-off" : "avisos-on") + '">' + (avisosOn ? "Desactivar avisos" : "Activar avisos") + '</button>' : "") + '</div>' +
      '<div class="sync-section"><h3>Respaldo manual</h3><p>Una copia en tu dispositivo, por las dudas.</p><div class="sync-row"><button class="button button-secondary" type="button" data-action="export-backup">Descargar respaldo</button><button class="button button-secondary" type="button" data-action="import-backup">Restaurar respaldo</button></div></div>' +
      '</div><div class="modal-footer"><button class="button button-danger" type="button" data-action="sync-disconnect">' + (confirmingDisconnect ? "Sí, desconectar" : "Desconectar") + '</button><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cerrar</button></div></div>';
    app.showModal("Sincronización", "Tus datos se guardan en este dispositivo y en GitHub.", body, "");
  }

  function showChoice() {
    if (!pendingChoice) return;
    modalMode = "choice";
    const remoteDate = formatDateTime(pendingChoice.remote.payload.savedAt);
    const first = pendingChoice.kind === "first";
    const text = first
      ? "Ya hay datos guardados en GitHub (del " + remoteDate + "). Si este dispositivo es nuevo, lo normal es usar esos."
      : "GitHub tiene cambios más nuevos (del " + remoteDate + ") y este dispositivo también tiene cambios que todavía no se subieron. Hay que elegir con cuáles quedarte.";
    const body = '<div class="modal-body"><p class="sync-choice-text">' + app.escapeHtml(text) + '</p>' +
      '<div class="sync-choice-actions">' +
      '<button class="button button-primary" type="button" data-action="sync-use-remote">Usar los datos de GitHub</button>' +
      '<button class="button button-danger" type="button" data-action="sync-use-local">Usar los de este dispositivo y reemplazar GitHub</button></div>' +
      '<div class="modal-note">Lo que no elijas se pierde. Si tenés dudas, descargá antes un respaldo de este dispositivo.</div></div>' +
      '<div class="modal-footer"><button class="button button-secondary" type="button" data-action="export-backup">Descargar respaldo</button><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Decidir después</button></div></div>';
    app.showModal(first ? "Ya hay datos en GitHub" : "Datos distintos en dos lugares", "", body, "");
  }

  async function connect(form) {
    const repoInput = form.elements.repo.value.trim()
      .replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const token = form.elements.token.value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repoInput)) { app.toast("El repositorio debe verse así: usuario/nombre."); return; }
    if (!token) { app.toast("Falta pegar el token."); return; }
    const submit = form.querySelector('button[type="submit"]');
    if (submit) { submit.disabled = true; submit.textContent = "Probando…"; }
    const previous = cfg;
    cfg = { repo: repoInput, token: token };
    try {
      const res = await gh("/repos/" + repoInput);
      if (!res.ok) throw httpError(res);
      const info = await res.json();
      if (info.permissions && info.permissions.push === false) {
        throw new Error("El token puede leer pero no escribir. Activá «Contents: Read and write».");
      }
    } catch (error) {
      cfg = previous;
      if (submit) { submit.disabled = false; submit.textContent = "Conectar"; }
      app.toast(isNetworkError(error) ? "No hay conexión con GitHub." : error.message);
      return;
    }
    if (!previous || previous.repo !== repoInput) meta = { sha: null, remoteSavedAt: null, lastSyncAt: null, dirty: false };
    writeJson(CFG_KEY, cfg);
    saveMeta();
    lastFp = fingerprint();
    setState("idle");
    app.closeModal();
    app.toast("Conectado. Sincronizando…");
    sync("connect");
  }

  function disconnect() {
    clearTimeout(pushTimer);
    try { localStorage.removeItem(CFG_KEY); localStorage.removeItem(META_KEY); } catch (error) { /* nada */ }
    cfg = null;
    meta = { sha: null, remoteSavedAt: null, lastSyncAt: null, dirty: false };
    pendingChoice = null;
    confirmingDisconnect = false;
    setState("off");
    app.closeModal();
    app.toast("Desconectado. Tus datos siguen en este dispositivo.");
  }

  /* ---------- avisos (notificaciones locales) ---------- */

  async function enableAvisos() {
    if (!("Notification" in window)) { app.toast("Este navegador no admite notificaciones."); return; }
    let permission = Notification.permission;
    if (permission !== "granted") permission = await Notification.requestPermission();
    if (permission !== "granted") { app.toast("No se dio permiso para notificaciones."); renderSettings(); return; }
    writeJson(AVISOS_KEY, { enabled: true, lastDay: null });
    app.toast("Avisos activados.");
    renderSettings();
    checkAvisos(true);
  }

  function disableAvisos() {
    writeJson(AVISOS_KEY, { enabled: false, lastDay: null });
    app.toast("Avisos desactivados.");
    renderSettings();
  }

  async function checkAvisos(force) {
    const avisos = readJson(AVISOS_KEY, {});
    if (!avisos.enabled || !("Notification" in window) || Notification.permission !== "granted") return;
    const today = localDayKey();
    if (avisos.lastDay === today && !force) return;
    const items = app.getReminders(AVISOS_DAYS);
    avisos.lastDay = today;
    writeJson(AVISOS_KEY, avisos);
    if (!items.length) return;
    const lines = items.slice(0, 5).map(function (item) { return "• " + item.title + ": " + item.dueText; });
    if (items.length > 5) lines.push("… y " + (items.length - 5) + " más");
    const title = items.some(function (item) { return item.days < 0; }) ? "217 · Hay cosas vencidas" : "217 · Para tener en cuenta";
    const options = { body: lines.join("\n"), icon: "icon-192.png", badge: "icon-192.png", tag: "mi-orden-" + today, data: { url: "./" } };
    try {
      const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (registration) await registration.showNotification(title, options);
      else new Notification(title, options);
    } catch (error) { /* si falla, no pasa nada: el resumen sigue visible en la app */ }
  }

  /* ---------- eventos ---------- */

  document.addEventListener("click", function (event) {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action;
    if (action === "open-sync") openSettings();
    else if (action === "sync-now") sync("manual");
    else if (action === "sync-use-remote") useRemote();
    else if (action === "sync-use-local") useLocal();
    else if (action === "avisos-on") enableAvisos();
    else if (action === "avisos-off") disableAvisos();
    else if (action === "sync-disconnect") {
      if (confirmingDisconnect) disconnect();
      else { confirmingDisconnect = true; renderSettings(); }
    } else if (action === "close-modal") { confirmingDisconnect = false; }
  });

  document.addEventListener("submit", function (event) {
    if (event.target && event.target.id === "sync-form") {
      event.preventDefault();
      connect(event.target);
    }
  });

  document.addEventListener("visibilitychange", function () {
    if (!cfg) { if (document.visibilityState === "visible") checkAvisos(false); return; }
    if (document.visibilityState === "hidden") {
      if (meta.dirty && !busy && !pendingChoice) { clearTimeout(pushTimer); sync("save"); }
    } else if (Date.now() - lastPullAt > PULL_MIN_GAP) {
      sync("silent");
    } else {
      checkAvisos(false);
    }
  });

  window.addEventListener("online", function () { sync("silent"); });
  window.addEventListener("offline", function () { if (cfg && meta.dirty) setState("offline"); });

  // Reintento automático si algo quedó pendiente (por falta de conexión o un error pasajero).
  setInterval(function () {
    if (cfg && meta.dirty && !busy && !pendingChoice && navigator.onLine !== false && firstSyncDone) sync("save");
  }, 60000);

  window.MiOrdenSync = {
    active: function () { return Boolean(cfg); }
  };

  app.setOnSave(onSave);
  renderStatus();
  if (cfg) setTimeout(function () { sync("silent"); }, 400);
  else checkAvisos(false);
})();
