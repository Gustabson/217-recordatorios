// Aviso diario al celular (opcional).
// Lo ejecuta GitHub Actions todos los días: lee datos.json (rama "datos"), busca gastos y entregas de bingos
// que vencen pronto y manda una notificación a la app ntfy. No necesita instalar nada: solo Node (ya viene en Actions).
//
// Variables: NTFY_TOPIC (obligatoria), GITHUB_TOKEN y GITHUB_REPOSITORY (las pone Actions),
//            DIAS_AVISO (opcional, por defecto 3), HOY / LOCAL_DATA / DRY_RUN (solo para pruebas).

const fs = require("fs");

const TOPIC = process.env.NTFY_TOPIC;
const DAYS = Number(process.env.DIAS_AVISO || 3);
const TZ = "America/Argentina/Jujuy";
const BRANCH = process.env.DATA_BRANCH || "datos";
const FILE = process.env.DATA_FILE || "datos.json";

function todayKey() {
  if (process.env.HOY) return process.env.HOY;
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function dueDateFor(month, day) {
  if (day == null || day === "") return null;
  const parts = month.split("-").map(Number);
  const last = new Date(parts[0], parts[1], 0).getDate();
  const clamped = Math.max(1, Math.min(Number(day), last));
  return month + "-" + String(clamped).padStart(2, "0");
}

function daysUntil(dateKey, today) {
  const a = dateKey.split("-").map(Number);
  const b = today.split("-").map(Number);
  return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000);
}

function label(days) {
  if (days < 0) return "venció hace " + Math.abs(days) + (Math.abs(days) === 1 ? " día" : " días");
  if (days === 0) return "vence hoy";
  if (days === 1) return "vence mañana";
  return "vence en " + days + " días";
}

// Misma lógica que el panel "Próximos" de la app.
function collect(state, today) {
  const month = today.slice(0, 7);
  const found = [];
  const seen = new Set();
  Object.values(state.entries || {}).forEach(function (entry) {
    if (entry.month !== month) return;
    seen.add(entry.templateId);
    if (!entry.paid && entry.dueDate) found.push({ title: entry.title, due: entry.dueDate });
  });
  (state.expenseTemplates || []).forEach(function (template) {
    if (seen.has(template.id)) return;
    if (month < template.activeFrom) return;
    if (template.archivedFrom && month > template.archivedFrom) return;
    const due = dueDateFor(month, template.dueDay);
    if (due) found.push({ title: template.title, due: due });
  });
  (state.bingos || []).forEach(function (item) {
    const remaining = Math.max(0, (Number(item.received) || 0) - (Number(item.sold) || 0));
    if (item.delivered || remaining <= 0 || !item.returnDueOn) return;
    found.push({ title: "Bingos: " + item.title, due: item.returnDueOn });
  });
  return found
    .map(function (item) { return { title: item.title, days: daysUntil(item.due, today) }; })
    .filter(function (item) { return item.days <= DAYS; })
    .sort(function (a, b) { return a.days - b.days || a.title.localeCompare(b.title, "es"); });
}

async function loadData() {
  if (process.env.LOCAL_DATA) return JSON.parse(fs.readFileSync(process.env.LOCAL_DATA, "utf8"));
  const repo = process.env.GITHUB_REPOSITORY;
  const res = await fetch("https://api.github.com/repos/" + repo + "/contents/" + FILE + "?ref=" + BRANCH, {
    headers: { Accept: "application/vnd.github.raw+json", Authorization: "Bearer " + process.env.GITHUB_TOKEN }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("GitHub respondió " + res.status + " al leer " + FILE);
  return JSON.parse(await res.text());
}

async function main() {
  if (!TOPIC && !process.env.DRY_RUN) {
    console.log("::warning::Falta el secreto NTFY_TOPIC, no se envía ningún aviso. Mirá el README (paso de avisos).");
    return;
  }
  const data = await loadData();
  if (!data || !data.state) {
    console.log("Todavía no hay datos en la rama '" + BRANCH + "'. Conectá la sincronización en la app y volvé a probar.");
    return;
  }
  const today = todayKey();
  const items = collect(data.state, today);
  console.log("Hoy es " + today + ". Pendientes a avisar: " + items.length);
  if (!items.length) return;

  const lines = items.slice(0, 8).map(function (item) { return "• " + item.title + ": " + label(item.days); });
  if (items.length > 8) lines.push("… y " + (items.length - 8) + " más");
  const urgent = items.some(function (item) { return item.days <= 0; });
  const message = {
    topic: TOPIC || "prueba",
    title: urgent ? "217 · Hay cosas para hoy o vencidas" : "217 · Para tener en cuenta",
    message: lines.join("\n"),
    priority: urgent ? 4 : 3,
    tags: [urgent ? "warning" : "bell"]
  };
  if (process.env.DRY_RUN) { console.log(JSON.stringify(message, null, 2)); return; }
  const res = await fetch("https://ntfy.sh/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(message) });
  if (!res.ok) throw new Error("ntfy respondió " + res.status);
  console.log("Aviso enviado.");
}

main().catch(function (error) { console.error(error.message); process.exit(1); });
