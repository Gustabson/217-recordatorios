(function () {
  "use strict";

  const STORAGE_KEY = "mi-orden-local-v1";
  const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const MONEY = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });
  const NUMBER = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
  const state = loadState();
  state.selectedMonth = currentMonth();
  let activeFilter = "all";
  let pendingConfirmation = null;
  let toastTimer = null;
  let installPrompt = null;
  let agencyDetailsOpen = false;

  function defaultRows() {
    return Array.from({ length: 12 }, function () {
      return { income: null, salary: null, costs: null, forms: null };
    });
  }

  function yearBlock(rows, commissionRate, formValue) {
    return { label: "2026", commissionRate: commissionRate, formValue: formValue, months: rows };
  }

  function agencyRowsOne() {
    return [
      { income: 16976490, salary: 900000, costs: 280000, forms: 30 },
      { income: 14421100, salary: 800000, costs: 280000, forms: 30 },
      { income: 11567500, salary: 800000, costs: 280000, forms: 69 },
      { income: 13755242, salary: 800000, costs: 280000, forms: 139 },
      { income: 15080000, salary: 850000, costs: 300000, forms: 65 },
      { income: 19342000, salary: 1100000, costs: 300000, forms: 70 },
      { income: 18850000, salary: 930000, costs: 350000, forms: 30 },
      { income: 17000000, salary: 870000, costs: 350000, forms: 20 },
      { income: 16000000, salary: 840000, costs: 350000, forms: 20 },
      { income: 19500000, salary: 1000000, costs: 350000, forms: 25 },
      { income: null, salary: null, costs: 350000, forms: null },
      { income: null, salary: null, costs: 350000, forms: null }
    ];
  }

  function agencyRowsTwo() {
    return [
      { income: null, salary: null, costs: 650000, forms: null },
      { income: null, salary: null, costs: 650000, forms: null },
      { income: null, salary: null, costs: 650000, forms: null },
      { income: null, salary: null, costs: 650000, forms: null },
      { income: null, salary: null, costs: 650000, forms: null },
      { income: 12420800, salary: 700000, costs: 700000, forms: null },
      { income: 19200000, salary: 1030000, costs: 750000, forms: 1 },
      { income: 17200000, salary: 880000, costs: 750000, forms: 3 },
      { income: 16600000, salary: 900000, costs: 750000, forms: 6 },
      { income: 17800000, salary: 1040000, costs: 750000, forms: 2 },
      { income: null, salary: null, costs: 750000, forms: 3 },
      { income: null, salary: null, costs: 750000, forms: null }
    ];
  }

  function freshState() {
    return {
      version: 1,
      page: "dashboard",
      selectedMonth: currentMonth(),
      expenseTemplates: [],
      entries: {},
      bingos: [],
      agencyNoteDismissed: false,
      agencies: [
        { id: "agency-1", name: "Agencia 1", years: { "2026": yearBlock(agencyRowsOne(), 14, 2200) } },
        { id: "agency-2", name: "Agencia 2", years: { "2026": yearBlock(agencyRowsTwo(), 14, 2200) } }
      ],
      selectedAgencyId: "agency-1",
      selectedAgencyYears: { "agency-1": "2026", "agency-2": "2026" }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const initial = freshState();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
        return initial;
      }
      const saved = JSON.parse(raw);
      if (!saved || saved.version !== 1 || !Array.isArray(saved.agencies)) return freshState();
      if (!Array.isArray(saved.expenseTemplates)) saved.expenseTemplates = [];
      if (!saved.entries || typeof saved.entries !== "object") saved.entries = {};
      if (!Array.isArray(saved.bingos)) saved.bingos = [];
      if (!saved.selectedAgencyYears) saved.selectedAgencyYears = {};
      return normalizeSavedState(saved);
    } catch (error) {
      return freshState();
    }
  }

  function normalizeSavedState(saved) {
    saved.expenseTemplates.forEach(normalizeReferenceOwner);
    Object.values(saved.entries).forEach(normalizeReferenceOwner);
    saved.bingos.forEach(function (item) {
      if (item.sold == null) item.sold = 0;
      if (!Object.prototype.hasOwnProperty.call(item, "returnDueOn")) item.returnDueOn = item.dueOn || "";
      if (!Object.prototype.hasOwnProperty.call(item, "delivered")) {
        const oldReturned = Number(item.returned) || 0;
        item.delivered = Math.max(0, (Number(item.received) || 0) - (Number(item.sold) || 0) - oldReturned) === 0;
      }
    });
    saved.agencies.forEach(function (agency) {
      Object.values(agency.years || {}).forEach(function (year) {
        (year.months || []).forEach(function (row) {
          if (!Object.prototype.hasOwnProperty.call(row, "commissionReceived")) row.commissionReceived = null;
        });
      });
    });
    return saved;
  }

  function normalizeReferenceOwner(owner) {
    if (Array.isArray(owner.references)) {
      owner.references = owner.references.slice(0, 2).map(function (reference) {
        return {
          label: String(reference && reference.label || ""),
          value: String(reference && reference.value || "")
        };
      });
      while (owner.references.length < 2) owner.references.push({ label: "", value: "" });
    } else {
      const legacyCode = String(owner.serviceCode || "");
      owner.references = [
        { label: legacyCode ? "N.º de cliente" : "", value: legacyCode },
        { label: "", value: "" }
      ];
    }
    if (!owner.serviceCode) owner.serviceCode = owner.references[0].value || "";
  }

  function referenceItems(owner) {
    let references = Array.isArray(owner.references) ? owner.references : [];
    if (!references.length && owner.serviceCode) references = [{ label: "N.º de cliente", value: owner.serviceCode }];
    return references.slice(0, 2).map(function (reference, index) {
      return {
        label: String(reference.label || "").trim() || "Referencia " + (index + 1),
        value: String(reference.value || "").trim()
      };
    }).filter(function (reference) { return reference.value; });
  }

  function renderReferences(owner) {
    return referenceItems(owner).map(function (reference) {
      return '<div class="payment-service"><span><strong>' + escapeHtml(reference.label) + ':</strong> ' + escapeHtml(reference.value) + '</span><button class="copy-inline" type="button" data-action="copy-service" data-value="' + escapeHtml(reference.value) + '">Copiar</button></div>';
    }).join("");
  }

  function currentMonth() {
    const date = new Date();
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
  }

  function currentYear() {
    return String(new Date().getFullYear());
  }

  function todayKey() {
    const date = new Date();
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  }

  function monthIndex(monthKey) {
    return Number(String(monthKey).slice(5, 7)) - 1;
  }

  function monthTitle(monthKey, includeYear) {
    const parts = String(monthKey).split("-");
    const year = Number(parts[0]);
    const month = Number(parts[1]) - 1;
    if (!Number.isFinite(year) || month < 0 || month > 11) return monthKey;
    const label = MONTHS[month];
    return includeYear === false ? label : label + " " + year;
  }

  function shiftMonth(monthKey, amount) {
    const parts = String(monthKey).split("-");
    const date = new Date(Number(parts[0]), Number(parts[1]) - 1 + amount, 1);
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
  }

  function monthStart(monthKey) {
    return monthKey + "-01";
  }

  function monthCompare(a, b) {
    return String(a).localeCompare(String(b));
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function money(value) {
    return value == null || !Number.isFinite(Number(value)) ? "—" : MONEY.format(Number(value));
  }

  function compactMoney(value) {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    const number = Number(value);
    if (Math.abs(number) >= 1000000) return "$" + NUMBER.format(number / 1000000) + " M";
    if (Math.abs(number) >= 10000) return "$" + NUMBER.format(number / 1000) + " mil";
    return MONEY.format(number);
  }

  function fmtNumber(value) {
    return value == null || !Number.isFinite(Number(value)) ? "—" : NUMBER.format(Number(value));
  }

  const hooks = { onSave: null };

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      return false;
    }
  }

  function saveState() {
    const ok = persist();
    const status = document.getElementById("storage-status");
    if (status && !(window.MiOrdenSync && window.MiOrdenSync.active())) {
      status.textContent = ok ? "Guardado automáticamente" : "No se pudo guardar";
    }
    if (ok && hooks.onSave) {
      try { hooks.onSave(); } catch (error) { /* la sincronización nunca debe romper la app */ }
    }
  }

  function id(prefix) {
    const random = window.crypto && typeof window.crypto.randomUUID === "function"
      ? window.crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2);
    return prefix + "-" + random;
  }

  function normalizeDay(day, year, month) {
    const last = new Date(year, month, 0).getDate();
    return Math.max(1, Math.min(Number(day), last));
  }

  function dueDateFor(monthKey, dueDay) {
    if (dueDay == null || dueDay === "") return null;
    const parts = monthKey.split("-");
    const day = normalizeDay(dueDay, Number(parts[0]), Number(parts[1]));
    return monthKey + "-" + String(day).padStart(2, "0");
  }

  function entryKey(templateId, monthKey) {
    return templateId + "::" + monthKey;
  }

  function makeMonthEntries(monthKey) {
    let changed = false;
    state.expenseTemplates.forEach(function (template) {
      if (monthCompare(monthKey, template.activeFrom) < 0) return;
      if (template.archivedFrom && monthCompare(monthKey, template.archivedFrom) > 0) return;
      const key = entryKey(template.id, monthKey);
      if (state.entries[key]) return;
      state.entries[key] = {
        id: key,
        templateId: template.id,
        month: monthKey,
        title: template.title,
        subtitle: template.subtitle || "",
        category: template.category || "Gastos",
        amount: template.amount,
        dueDay: template.dueDay,
        dueDate: dueDateFor(monthKey, template.dueDay),
        serviceCode: template.serviceCode || "",
        references: (template.references || []).map(function (reference) { return { label: reference.label || "", value: reference.value || "" }; }),
        paid: false,
        paidAt: null,
        paidAmount: null
      };
      changed = true;
    });
    if (changed) saveState();
  }

  function entriesForMonth(monthKey) {
    makeMonthEntries(monthKey);
    return Object.values(state.entries).filter(function (entry) {
      return entry.month === monthKey;
    }).sort(function (a, b) {
      if (a.paid !== b.paid) return a.paid ? 1 : -1;
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return a.title.localeCompare(b.title, "es");
    });
  }

  function entryStatus(entry) {
    if (entry.paid) return { text: "Pagado", className: "paid-label" };
    if (entry.dueDate) {
      const days = daysUntil(entry.dueDate);
      return { text: countdownLabel(days) + " · " + shortDate(entry.dueDate), className: days < 0 ? "overdue" : (days <= 3 ? "due-soon" : "") };
    }
    return { text: "Sin vencimiento", className: "" };
  }

  function shortDate(value) {
    if (!value) return "";
    const parts = value.split("-");
    return Number(parts[2]) + " " + MONTHS[Number(parts[1]) - 1].slice(0, 3).toLowerCase();
  }

  function daysUntil(dateKey) {
    if (!dateKey) return null;
    const parts = dateKey.split("-").map(Number);
    const today = todayKey().split("-").map(Number);
    const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const todayUtc = Date.UTC(today[0], today[1] - 1, today[2]);
    return Math.round((targetUtc - todayUtc) / 86400000);
  }

  function countdownLabel(days) {
    if (days == null) return "Sin fecha límite";
    if (days < 0) return "Vencido hace " + Math.abs(days) + (Math.abs(days) === 1 ? " día" : " días");
    if (days === 0) return "Vence hoy";
    if (days === 1) return "Falta 1 día";
    return "Faltan " + days + " días";
  }

  function paidCount(entries) {
    return entries.filter(function (entry) { return entry.paid; }).length;
  }

  function totalAmount(entries, paid) {
    return entries.reduce(function (sum, entry) {
      if (Boolean(entry.paid) !== Boolean(paid)) return sum;
      const amount = entry.paid && entry.paidAmount != null ? entry.paidAmount : entry.amount;
      return sum + (Number(amount) || 0);
    }, 0);
  }

  function monthSwitch() {
    const selected = state.selectedMonth || currentMonth();
    return '<div class="month-switch" aria-label="Cambiar mes">' +
      '<button type="button" data-action="month-shift" data-direction="-1" aria-label="Mes anterior">‹</button>' +
      '<strong>' + escapeHtml(monthTitle(selected, true)) + '</strong>' +
      '<button type="button" data-action="month-shift" data-direction="1" aria-label="Mes siguiente">›</button>' +
      '</div>';
  }

  function statCard(label, value, note, symbol, symbolClass) {
    return '<div class="stat-card"><div class="stat-top"><span>' + label + '</span><span class="stat-symbol ' + (symbolClass || "") + '">' + symbol + '</span></div>' +
      '<strong class="stat-value">' + value + '</strong><div class="stat-note">' + note + '</div></div>';
  }

  function paymentItem(entry) {
    const status = entryStatus(entry);
    const references = renderReferences(entry);
    return '<div class="payment-row ' + (entry.paid ? "is-paid" : "") + '">' +
      '<button class="payment-check ' + (entry.paid ? "is-paid" : "") + '" type="button" data-action="' + (entry.paid ? "unmark-paid" : "mark-paid") + '" data-entry="' + escapeHtml(entry.id) + '" aria-label="' + (entry.paid ? "Desmarcar pago" : "Marcar como pagado") + '">' + (entry.paid ? "✓" : "") + '</button>' +
      '<div class="payment-copy"><div class="payment-name-line"><span class="payment-name">' + escapeHtml(entry.title) + '</span><span class="payment-category">' + escapeHtml(entry.category || "Gastos") + '</span></div>' +
      (entry.subtitle ? '<div class="payment-description">' + escapeHtml(entry.subtitle) + '</div>' : "") + references + '</div>' +
      '<div class="payment-meta"><span class="payment-amount">' + money(entry.paid && entry.paidAmount != null ? entry.paidAmount : entry.amount) + '</span><span class="payment-due ' + status.className + '">' + status.text + '</span></div></div>';
  }

  function agencyCalculation(row, settings) {
    const hasIncome = row && row.income != null && row.income !== "";
    const hasCommission = row && row.commissionReceived != null && row.commissionReceived !== "";
    const rate = Number(settings.commissionRate || 0);
    const commission = hasIncome
      ? Number(row.income) * rate / 100
      : (hasCommission ? Number(row.commissionReceived) : null);
    const income = hasIncome
      ? Number(row.income)
      : (hasCommission && rate > 0 ? Number(row.commissionReceived) / (rate / 100) : null);
    const formGain = row && row.forms != null && row.forms !== "" ? Number(row.forms) * Number(settings.formValue || 0) : null;
    const net = commission != null
      ? commission - (Number(row.salary) || 0) - (Number(row.costs) || 0) + (Number(row.forms) || 0) * Number(settings.formValue || 0)
      : null;
    return { income: income, incomeEstimated: !hasIncome && hasCommission && rate > 0, commission: commission, formGain: formGain, net: net };
  }

  function getYearData(agency, year) {
    if (!agency || !agency.years) return null;
    return agency.years[String(year)] || null;
  }

  function activeAgencies() {
    return state.agencies.filter(function (agency) { return !agency.archived; });
  }

  function agencyForDashboard(monthKey) {
    const year = monthKey.slice(0, 4);
    const index = monthIndex(monthKey);
    let sum = 0;
    let found = 0;
    activeAgencies().forEach(function (agency) {
      const data = getYearData(agency, year);
      const row = data && data.months ? data.months[index] : null;
      if (!row) return;
      const calc = agencyCalculation(row, data);
      if (calc.net == null) return;
      sum += calc.net;
      found += 1;
    });
    return found ? { total: sum, count: found } : null;
  }

  function dashboardPage() {
    const month = state.selectedMonth || currentMonth();
    const entries = entriesForMonth(month);
    const pending = entries.filter(function (entry) { return !entry.paid; });
    const done = paidCount(entries);
    const percent = entries.length ? Math.round((done / entries.length) * 100) : 0;
    const agencySummary = agencyForDashboard(month);
    const agencyBlock = agencySummary
      ? '<div class="glance-main"><div><div class="glance-amount">' + compactMoney(agencySummary.total) + '</div><div class="glance-label">ganancia neta combinada · ' + agencySummary.count + ' ' + (agencySummary.count === 1 ? "agencia con datos" : "agencias con datos") + '</div></div><button class="glance-action" data-page="agency">Ver datos&nbsp; →</button></div>'
      : '<div class="glance-main"><div><div class="glance-amount">Aún sin datos</div><div class="glance-label">Carga la recaudación de este mes.</div></div><button class="glance-action" data-page="agency">Ir a datos&nbsp; →</button></div>';
    const serviceTemplates = state.expenseTemplates.filter(function (template) { return referenceItems(template).length && !template.archivedFrom; }).slice(0, 3);
    const serviceContent = serviceTemplates.length
      ? serviceTemplates.map(function (template) {
          return '<div class="service-item"><div><strong>' + escapeHtml(template.title) + '</strong>' + referenceItems(template).map(function (reference) {
            return '<div class="service-reference"><small>' + escapeHtml(reference.label) + ': ' + escapeHtml(reference.value) + '</small><button data-action="copy-service" data-value="' + escapeHtml(reference.value) + '">Copiar</button></div>';
          }).join("") + '</div></div>';
        }).join("")
      : '<div class="empty-state" style="padding:18px 4px 22px"><p style="margin-bottom:0">Guarda un número de cliente en un gasto para tenerlo a mano acá.</p></div>';
    const pendingBingoCount = state.bingos.reduce(function (sum, item) { return sum + bingoPending(item); }, 0);
    const openBingoLots = state.bingos.filter(function (item) { return bingoPending(item) > 0; }).length;
    const bingoPanel = '<div class="panel progress-panel"><div class="progress-top"><div class="progress-copy"><strong>Bingos por entregar</strong><span>' + pendingBingoCount + (pendingBingoCount === 1 ? " unidad pendiente" : " unidades pendientes") + '</span></div><span class="stat-symbol amber">◉</span></div><div class="progress-caption"><span>' + openBingoLots + (openBingoLots === 1 ? " entrega abierta" : " entregas abiertas") + '</span><button class="text-link" data-page="bingos">Ver bingos&nbsp; →</button></div></div>';
    const upcomingPanel = upcomingReminders();
    const list = entries.length
      ? entries.slice(0, 5).map(paymentItem).join("")
      : '<div class="empty-state"><div class="empty-icon">✓</div><h3>Este mes todavía está libre</h3><p>Agrega tus gastos recurrentes. Se crearán de nuevo en cada mes y podrás consultar el historial.</p><button class="button button-primary" data-action="new-expense"><span class="plus">+</span> Agregar primer gasto</button></div>';
    return '<section class="dashboard-toolbar"><div class="heading-actions">' + monthSwitch() + '</div></section>' +
      '<section class="stats-grid">' +
      statCard("Pendiente de pago", money(totalAmount(entries, false)), pending.length + (pending.length === 1 ? " gasto pendiente" : " gastos pendientes"), "◷", "amber") +
      statCard("Ya pagado", money(totalAmount(entries, true)), done + (done === 1 ? " gasto completado" : " gastos completados"), "✓", "") +
      statCard("Gastos del mes", String(entries.length), entries.length ? "Los meses se guardan por separado" : "Sin gastos cargados todavía", "▦", "") +
      '</section>' +
      upcomingPanel +
      '<section class="dashboard-grid"><div class="panel"><div class="panel-header"><div><h2 class="panel-title">Gastos de ' + escapeHtml(monthTitle(month, false)) + '</h2><p class="panel-subtitle">' + (entries.length ? "Marca cada pago cuando lo completes." : "Tu lista recurrente va a aparecer aquí.") + '</p></div><button class="text-link" data-page="expenses">Ver todos&nbsp; →</button></div><div class="payment-list">' + list + '</div></div>' +
      '<div class="side-stack"><div class="panel progress-panel"><div class="progress-top"><div class="progress-copy"><strong>Avance del mes</strong><span>' + done + " de " + entries.length + (entries.length === 1 ? " gasto resuelto" : " gastos resueltos") + '</span></div><div class="progress-ring" style="--progress:' + percent + '%"><span>' + percent + '%</span></div></div><div class="progress-track"><span style="width:' + percent + '%"></span></div><div class="progress-caption"><span>Pendientes: ' + pending.length + '</span><span>Pagados: ' + done + '</span></div></div>' + bingoPanel +
      '<div class="panel agency-glance"><div class="glance-kicker">Recaudación de agencias · ' + escapeHtml(monthTitle(month, false)) + '</div>' + agencyBlock + '</div>' +
      '<div class="panel service-panel"><div class="panel-header"><div><h2 class="panel-title">Datos a mano</h2><p class="panel-subtitle">Números de cliente para copiar.</p></div><button class="text-link" data-page="expenses">Administrar</button></div><div class="service-list">' + serviceContent + '</div></div></div></section>';
  }

  function collectReminders(windowDays) {
    const limit = windowDays == null ? 7 : windowDays;
    const reminders = [];
    entriesForMonth(currentMonth()).forEach(function (entry) {
      if (entry.paid || !entry.dueDate) return;
      const days = daysUntil(entry.dueDate);
      if (days <= limit) reminders.push({ title: entry.title, kind: "Gasto", detail: money(entry.amount), dueText: countdownLabel(days), days: days, page: "expenses" });
    });
    state.bingos.forEach(function (item) {
      const remaining = bingoToReturn(item);
      if (item.delivered || remaining <= 0 || !item.returnDueOn) return;
      const days = daysUntil(item.returnDueOn);
      if (days <= limit) reminders.push({
        title: item.title,
        kind: "Bingos · " + agencyNameById(item.agencyId),
        detail: fmtNumber(remaining) + (remaining === 1 ? " unidad por entregar" : " unidades por entregar"),
        dueText: countdownLabel(days),
        days: days,
        page: "bingos"
      });
    });
    reminders.sort(function (a, b) { return a.days - b.days || a.title.localeCompare(b.title, "es"); });
    return reminders;
  }

  function upcomingReminders() {
    const reminders = collectReminders(7);
    const content = reminders.length
      ? '<div class="upcoming-list">' + reminders.map(function (item) {
          const className = item.days < 0 ? "overdue" : (item.days <= 3 ? "soon" : "");
          return '<button class="upcoming-item ' + className + '" data-page="' + item.page + '"><span class="upcoming-copy"><span class="upcoming-title">' + escapeHtml(item.title) + '</span><span class="upcoming-meta">' + escapeHtml(item.kind) + ' · ' + escapeHtml(item.detail) + '</span></span><span class="upcoming-countdown">' + escapeHtml(item.dueText) + '</span></button>';
        }).join("") + '</div>'
      : '<p class="upcoming-empty">No hay vencimientos ni entregas pendientes en los próximos 7 días.</p>';
    return '<section class="panel upcoming-panel"><div class="panel-header"><div><h2 class="panel-title">Próximos</h2><p class="panel-subtitle">Vencimientos y devoluciones pendientes</p></div><span class="upcoming-window">7 días</span></div>' + content + '</section>';
  }

  function expenseListItem(entry) {
    const status = entryStatus(entry);
    const references = renderReferences(entry);
    return '<div class="expense-row"><div class="payment-row ' + (entry.paid ? "is-paid" : "") + '">' +
      '<button class="payment-check ' + (entry.paid ? "is-paid" : "") + '" type="button" data-action="' + (entry.paid ? "unmark-paid" : "mark-paid") + '" data-entry="' + escapeHtml(entry.id) + '" aria-label="' + (entry.paid ? "Desmarcar pago" : "Marcar como pagado") + '">' + (entry.paid ? "✓" : "") + '</button>' +
      '<div class="payment-copy"><div class="payment-name-line"><span class="payment-name">' + escapeHtml(entry.title) + '</span><span class="payment-category">' + escapeHtml(entry.category || "Gastos") + '</span></div>' +
      (entry.subtitle ? '<div class="payment-description">' + escapeHtml(entry.subtitle) + '</div>' : "") + references + '</div>' +
      '<div class="payment-meta"><span class="payment-amount">' + money(entry.paid && entry.paidAmount != null ? entry.paidAmount : entry.amount) + '</span><span class="payment-due ' + status.className + '">' + status.text + '</span></div></div>' +
      '<div class="expense-actions"><button class="mini-action" data-action="edit-expense" data-template="' + escapeHtml(entry.templateId) + '">Editar datos</button><button class="mini-action archive" data-action="archive-expense" data-template="' + escapeHtml(entry.templateId) + '">Dejar de repetir</button></div></div>';
  }

  function expensePage() {
    const month = state.selectedMonth || currentMonth();
    let entries = entriesForMonth(month);
    if (activeFilter === "pending") entries = entries.filter(function (entry) { return !entry.paid; });
    if (activeFilter === "paid") entries = entries.filter(function (entry) { return entry.paid; });
    const archived = state.expenseTemplates.filter(function (template) { return Boolean(template.archivedFrom); });
    let content = "";
    if (entries.length) {
      content = entries.map(expenseListItem).join("");
    } else if (activeFilter !== "all") {
      content = '<div class="empty-state"><div class="empty-icon">✓</div><h3>No hay gastos en este filtro</h3><p>Prueba con otra vista para revisar los gastos del mes.</p><button class="button button-secondary" data-action="filter" data-filter="all">Ver todos</button></div>';
    } else {
      content = '<div class="empty-state"><div class="empty-icon">＋</div><h3>No hay gastos para este mes</h3><p>Agrega un gasto mensual con vencimiento opcional y guarda el número de cliente si quieres copiarlo después.</p><button class="button button-primary" data-action="new-expense"><span class="plus">+</span> Nuevo gasto mensual</button></div>';
    }
    const filterButton = function (filter, label) {
      return '<button class="filter-chip ' + (activeFilter === filter ? "active" : "") + '" data-action="filter" data-filter="' + filter + '">' + label + '</button>';
    };
    const archivedHtml = archived.length
      ? '<div class="section-kicker">Gastos archivados</div><div class="panel expense-list-panel">' + archived.map(function (template) {
          return '<div class="expense-row"><div class="payment-copy"><div class="payment-name-line"><span class="payment-name">' + escapeHtml(template.title) + '</span><span class="payment-category">Ya no se repite</span></div>' +
            (template.subtitle ? '<div class="payment-description">' + escapeHtml(template.subtitle) + '</div>' : "") +
            '<div class="payment-description">Se conserva el historial desde ' + escapeHtml(monthTitle(template.activeFrom, true)) + '.</div></div>' +
            '<div class="expense-actions"><button class="mini-action" data-action="edit-expense" data-template="' + escapeHtml(template.id) + '">Editar</button><button class="mini-action" data-action="restore-expense" data-template="' + escapeHtml(template.id) + '">Reanudar</button></div></div>';
        }).join("") + '</div>'
      : "";
    return '<section class="list-toolbar"><div class="page-heading"><div><h1>Gastos</h1></div><div class="heading-actions">' + monthSwitch() + '</div></div><div class="expense-toolbar-right"><div class="expense-filters">' + filterButton("all", "Todos") + filterButton("pending", "Pendientes") + filterButton("paid", "Pagados") + '</div><button class="button button-primary button-small" data-action="new-expense"><span class="plus">+</span> Nuevo gasto</button></div></section>' +
      '<section class="panel expense-list-panel"><div class="panel-header"><div><h2 class="panel-title">' + escapeHtml(monthTitle(month, true)) + '</h2><p class="panel-subtitle">' + entries.length + (entries.length === 1 ? " gasto en esta vista" : " gastos en esta vista") + '</p></div><span class="small-note">' + paidCount(entriesForMonth(month)) + " pagados · " + (entriesForMonth(month).length - paidCount(entriesForMonth(month))) + " pendientes" + '</span></div>' + content + '</section>' + archivedHtml;
  }

  function agencyYear(agency) {
    const selected = state.selectedAgencyYears[agency.id];
    if (selected && agency.years[selected]) return String(selected);
    const years = Object.keys(agency.years || {}).sort(function (a, b) { return Number(b) - Number(a); });
    const year = years[0] || currentYear();
    state.selectedAgencyYears[agency.id] = year;
    return year;
  }

  function agencyTotals(agency, year) {
    const data = getYearData(agency, year);
    if (!data) return null;
    const rows = data.months || [];
    const total = { income: 0, commission: 0, salary: 0, costs: 0, forms: 0, formsGain: 0, net: 0, monthsWithData: 0 };
    rows.forEach(function (row) {
      const calc = agencyCalculation(row, data);
      if (calc.net != null) {
        total.income += calc.income || 0;
        total.commission += calc.commission || 0;
        total.net += calc.net || 0;
        total.monthsWithData += 1;
      }
      total.salary += Number(row.salary) || 0;
      total.costs += Number(row.costs) || 0;
      total.forms += Number(row.forms) || 0;
      total.formsGain += row.forms == null ? 0 : Number(row.forms) * Number(data.formValue || 0);
    });
    return total;
  }

  function agencyStats(data, totals) {
    const countNote = totals.monthsWithData + (totals.monthsWithData === 1 ? " mes con datos" : " meses con datos");
    return '<section class="agency-summary-grid">' +
      '<div class="agency-stat"><span>Recaudación estimada o anotada</span><strong>' + (totals.monthsWithData ? compactMoney(totals.income) : "—") + '</strong><small>' + countNote + '</small></div>' +
      '<div class="agency-stat"><span>Comisión</span><strong>' + (totals.monthsWithData ? compactMoney(totals.commission) : "—") + '</strong><small>' + NUMBER.format(Number(data.commissionRate || 0)) + '% sobre recaudación</small></div>' +
      '<div class="agency-stat"><span>Formularios</span><strong>' + (totals.forms ? fmtNumber(totals.forms) : "—") + '</strong><small>Ganancia: ' + (totals.forms ? compactMoney(totals.formsGain) : "—") + '</small></div>' +
      '<div class="agency-stat"><span>Ganancia neta</span><strong>' + (totals.monthsWithData ? compactMoney(totals.net) : "—") + '</strong><small>Después de sueldo y gastos</small></div>' +
      '</section>';
  }

  function agencyTable(data) {
    const rows = data.months || defaultRows();
    const detailsButton = '<button class="outline-button agency-detail-toggle" data-action="toggle-agency-details">' + (agencyDetailsOpen ? "Ocultar detalle" : "Ver detalle") + '</button>';
    if (!agencyDetailsOpen) {
      const simpleRows = MONTHS.map(function (name, index) {
        const row = rows[index] || { income: null, commissionReceived: null, salary: null, costs: null, forms: null };
        const calc = agencyCalculation(row, data);
        const netClass = calc.net == null ? "empty-net" : (calc.net < 0 ? "negative" : "");
        return '<tr><td class="month-cell"><button class="month-edit" data-action="edit-agency-row" data-month="' + index + '" aria-label="Editar ' + escapeHtml(name) + '">' + name + '</button></td><td class="net-cell ' + netClass + '">' + money(calc.net) + '</td></tr>';
      }).join("");
      return '<div class="agency-table-toolbar">' + detailsButton + '</div><div class="agency-table-wrap"><table class="agency-table agency-table-simple"><thead><tr><th>Mes</th><th>Ganancia neta</th></tr></thead><tbody>' + simpleRows + '</tbody></table></div>';
    }
    const tableRows = MONTHS.map(function (name, index) {
      const row = rows[index] || { income: null, commissionReceived: null, salary: null, costs: null, forms: null };
      const calc = agencyCalculation(row, data);
      const netClass = calc.net == null ? "empty-net" : (calc.net < 0 ? "negative" : "");
      return '<tr><td class="month-cell">' + name + '</td><td>' + money(calc.income) + (calc.incomeEstimated ? ' <small>(estimada)</small>' : '') + '</td><td>' + money(row.salary) + '</td><td>' + money(row.costs) + '</td><td>' + fmtNumber(row.forms) + '</td><td>' + money(calc.commission) + '</td><td>' + money(calc.formGain) + '</td><td class="net-cell ' + netClass + '">' + money(calc.net) + '</td><td><button class="row-edit" data-action="edit-agency-row" data-month="' + index + '">Editar</button></td></tr>';
    }).join("");
    return '<div class="agency-table-toolbar">' + detailsButton + '</div><div class="agency-table-wrap"><table class="agency-table"><thead><tr><th>Mes</th><th>Recaudación</th><th>Sueldo</th><th>Gastos agencia</th><th>Formularios</th><th>Comisión</th><th>Ganancia formularios</th><th>Ganancia neta</th><th></th></tr></thead><tbody>' + tableRows + '</tbody></table></div>';
  }

  function agencyPage() {
    const agencies = activeAgencies();
    if (!agencies.length) {
      return '<section class="page-heading"><div><h1>Datos</h1><p>Organiza la recaudación de cada agencia por separado.</p></div><button class="button button-primary button-small" data-action="new-agency"><span class="plus">+</span> Agregar agencia</button></section><div class="panel empty-state"><div class="empty-icon">▤</div><h3>Agrega tu primera agencia</h3><p>Cada una tendrá sus propios meses, gastos y cálculos.</p><button class="button button-primary" data-action="new-agency">Crear agencia</button></div>';
    }
    let selected = agencies.find(function (agency) { return agency.id === state.selectedAgencyId; });
    if (!selected) {
      selected = agencies[0];
      state.selectedAgencyId = selected.id;
    }
    const year = agencyYear(selected);
    const data = getYearData(selected, year);
    const totals = agencyTotals(selected, year);
    const yearOptions = Object.keys(selected.years || {}).sort(function (a, b) { return Number(b) - Number(a); }).map(function (key) {
      const label = selected.years[key].label || key;
      return '<option value="' + escapeHtml(key) + '"' + (key === year ? " selected" : "") + '>' + escapeHtml(label) + '</option>';
    }).join("");
    const tabs = agencies.map(function (agency) {
      return '<button class="agency-tab ' + (agency.id === selected.id ? "active" : "") + '" data-action="select-agency" data-agency="' + escapeHtml(agency.id) + '">' + escapeHtml(agency.name) + '</button>';
    }).join("");
    const selectedInfo = data
      ? '<div class="panel"><div class="panel-header"><div><h2 class="panel-title">' + escapeHtml(selected.name) + ' · ' + escapeHtml(data.label || year) + '</h2><p class="panel-subtitle">La vista simple muestra mes y ganancia neta. Toca el mes para editar sus datos.</p></div><button class="text-link" data-action="edit-agency-profile" data-agency="' + escapeHtml(selected.id) + '">Editar nombre</button></div>' + agencyTable(data) + '<div class="agency-footnote">Ganancia neta = comisión − sueldo − gastos de agencia + formularios × ' + money(data.formValue || 0) + '. Si anotas solo la comisión, se estima la recaudación con la tasa configurada (' + NUMBER.format(Number(data.commissionRate || 0)) + '%).</div></div>'
      : '<div class="panel empty-state"><div class="empty-icon">▤</div><h3>Este año todavía no tiene datos</h3><p>Agrega un año para registrar la recaudación mensual de ' + escapeHtml(selected.name) + '.</p><button class="button button-primary" data-action="new-agency-year">Agregar año</button></div>';
    return '<section class="page-heading"><div><h1>Datos</h1></div><button class="button button-primary button-small" data-action="new-agency"><span class="plus">+</span> Agregar agencia</button></section>' +
      '<section class="agency-toolbar"><div class="agency-tabs">' + tabs + '</div><div class="agency-controls">' +
      (data ? '<div class="year-wrap"><select class="select-control" id="agency-year" aria-label="Año">' + yearOptions + '</select></div><button class="outline-button" data-action="edit-agency-year">⚙ Cálculos</button>' : "") +
      '<button class="outline-button" data-action="new-agency-year">＋ Año</button></div></section>' +
      (data ? agencyStats(data, totals) : "") + selectedInfo;
  }

  function bingoPending(item) {
    return item.delivered ? 0 : bingoToReturn(item);
  }

  function bingoToReturn(item) {
    return Math.max(0, (Number(item.received) || 0) - (Number(item.sold) || 0));
  }

  function agencyNameById(agencyId) {
    const agency = state.agencies.find(function (item) { return item.id === agencyId; });
    return agency ? agency.name : "Agencia archivada";
  }

  function bingoMonthItems(month) {
    return state.bingos.filter(function (item) { return String(item.deliveredOn || "").slice(0, 7) === month; }).sort(function (a, b) {
      return String(b.deliveredOn || "").localeCompare(String(a.deliveredOn || ""));
    });
  }

  function bingoDateLabel(value) {
    if (!value) return "Fecha sin indicar";
    const parts = value.split("-");
    return Number(parts[2]) + " " + MONTHS[Number(parts[1]) - 1].toLowerCase() + " " + parts[0];
  }

  function bingoPage() {
    const month = state.selectedMonth || currentMonth();
    const items = bingoMonthItems(month);
    const pendingUnits = items.reduce(function (sum, item) { return sum + bingoPending(item); }, 0);
    const openLots = items.filter(function (item) { return bingoPending(item) > 0; }).length;
    const collection = items.reduce(function (sum, item) { return sum + (Number(item.collection) || 0); }, 0);
    const content = items.length
      ? items.map(function (item) {
          const pending = bingoPending(item);
          const remaining = bingoToReturn(item);
          const status = remaining === 0
            ? '<span class="bingo-complete">Sin devolución pendiente</span>'
            : (item.delivered ? '<span class="bingo-complete">Marcada como entregada</span>' : '<span class="bingo-pending">' + pending + " por entregar" + '</span>');
          const due = item.returnDueOn
            ? '<div class="bingo-deadline ' + (item.delivered ? "delivered" : (daysUntil(item.returnDueOn) < 0 ? "overdue" : (daysUntil(item.returnDueOn) <= 3 ? "soon" : ""))) + '"><span>Fecha límite: ' + escapeHtml(bingoDateLabel(item.returnDueOn)) + '</span><strong>' + (item.delivered || remaining === 0 ? "Listo" : countdownLabel(daysUntil(item.returnDueOn))) + '</strong></div>'
            : '<div class="payment-description">Sin fecha límite de entrega</div>';
          const deliveredToggle = remaining > 0
            ? '<label class="bingo-toggle"><input type="checkbox" data-bingo-delivered="' + escapeHtml(item.id) + '"' + (item.delivered ? " checked" : "") + '><span>Entregada</span></label>'
            : "";
          return '<div class="bingo-row"><div class="bingo-main"><div class="payment-name-line"><span class="payment-name">' + escapeHtml(item.title) + '</span><span class="payment-category">' + escapeHtml(agencyNameById(item.agencyId)) + '</span></div><div class="payment-description">Entregado el ' + escapeHtml(bingoDateLabel(item.deliveredOn)) + '</div>' +
            '<div class="bingo-counts"><span>Recibidos <strong>' + fmtNumber(item.received) + '</strong></span><span>Vendidos <strong>' + fmtNumber(item.sold) + '</strong></span><span>A devolver <strong>' + fmtNumber(remaining) + '</strong> <small>automático</small></span></div>' +
            (item.collection != null ? '<div class="payment-service">Recaudación anotada: ' + money(item.collection) + '</div>' : "") +
            due + (item.notes ? '<div class="payment-description">' + escapeHtml(item.notes) + '</div>' : "") + '</div><div class="bingo-side">' + status + deliveredToggle + '<button class="mini-action" data-action="edit-bingo" data-bingo="' + escapeHtml(item.id) + '">Actualizar</button></div></div>';
        }).join("")
      : '<div class="empty-state"><div class="empty-icon">◉</div><h3>No hay entregas anotadas en ' + escapeHtml(monthTitle(month, false)) + '</h3><p>Registra cuántos bingos recibiste y vendiste. La cantidad por devolver se calcula sola.</p><button class="button button-primary" data-action="new-bingo"><span class="plus">+</span> Anotar entrega</button></div>';
    return '<section class="page-heading"><div><h1>Bingos</h1></div><div class="heading-actions">' + monthSwitch() + '</div></section>' +
      '<section class="stats-grid">' +
      statCard("Pendiente de entregar", fmtNumber(pendingUnits), openLots + (openLots === 1 ? " entrega abierta" : " entregas abiertas"), "◉", "amber") +
      statCard("Entregas anotadas", String(items.length), "En " + escapeHtml(monthTitle(month, false)), "▤", "") +
      statCard("Dinero anotado", collection ? money(collection) : "—", "Dato opcional por entrega", "$", "") +
      '</section><section class="panel expense-list-panel"><div class="panel-header"><div><h2 class="panel-title">Entregas de ' + escapeHtml(monthTitle(month, true)) + '</h2><p class="panel-subtitle">Cada entrega tiene su propio saldo pendiente.</p></div><button class="button button-primary button-small" data-action="new-bingo"><span class="plus">+</span> Nueva entrega</button></div>' + content + '</section>';
  }

  function bingoForm(bingo) {
    const editing = Boolean(bingo);
    const monthDate = state.selectedMonth === currentMonth() ? todayKey() : (state.selectedMonth || currentMonth()) + "-01";
    const agencies = activeAgencies();
    const selectedAgency = editing ? bingo.agencyId : (state.selectedAgencyId || (agencies[0] && agencies[0].id) || "");
    const autoReturned = editing ? bingoToReturn(bingo) : "—";
    const options = agencies.map(function (agency) {
      return '<option value="' + escapeHtml(agency.id) + '"' + (agency.id === selectedAgency ? " selected" : "") + '>' + escapeHtml(agency.name) + '</option>';
    }).join("");
    const body = '<form data-form="bingo" data-bingo="' + (editing ? escapeHtml(bingo.id) : "") + '"><div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label for="bingo-title">Nombre de la entrega</label><input id="bingo-title" name="title" maxlength="70" required value="' + (editing ? escapeHtml(bingo.title) : "") + '" placeholder="Ej.: Bingo de noviembre"></div>' +
      '<div class="field"><label for="bingo-agency">Agencia</label><select id="bingo-agency" name="agencyId" required>' + options + '</select></div>' +
      '<div class="field"><label for="bingo-date">Fecha de entrega</label><input id="bingo-date" name="deliveredOn" type="date" required value="' + escapeHtml(editing ? bingo.deliveredOn : monthDate) + '"></div>' +
      '<div class="field"><label for="bingo-received">Cantidad recibida</label><input id="bingo-received" name="received" type="number" min="1" step="1" required value="' + (editing ? escapeHtml(bingo.received) : "") + '" placeholder="0"></div>' +
      '<div class="field"><label for="bingo-sold">Cantidad vendida</label><input id="bingo-sold" name="sold" type="number" min="0" step="1" value="' + (editing ? escapeHtml(bingo.sold) : "0") + '" placeholder="0"></div>' +
      '<div class="field"><label for="bingo-returned-preview">A devolver (automático)</label><output id="bingo-returned-preview" class="field-output">' + fmtNumber(autoReturned) + '</output><span class="field-hint">Recibidos menos vendidos.</span></div>' +
      '<div class="field"><label for="bingo-return-due">Fecha límite para entregar</label><input id="bingo-return-due" name="returnDueOn" type="date" value="' + escapeHtml(editing ? bingo.returnDueOn || "" : "") + '"><span class="field-hint">Opcional; aparece en Próximos del resumen.</span></div>' +
      '<div class="field full"><label class="bingo-form-toggle"><input id="bingo-delivered" name="delivered" type="checkbox"' + (editing && bingo.delivered ? " checked" : "") + '> Ya entregué los bingos que faltaban</label><span class="field-hint">Es solo una marca personal para acordarte.</span></div>' +
      '<div class="field full"><label for="bingo-collection">Dinero recaudado (opcional)</label><input id="bingo-collection" name="collection" type="number" min="0" step="0.01" value="' + (editing && bingo.collection != null ? escapeHtml(bingo.collection) : "") + '" placeholder="Importe total"></div>' +
      '<div class="field full"><label for="bingo-notes">Nota (opcional)</label><input id="bingo-notes" name="notes" maxlength="120" value="' + (editing ? escapeHtml(bingo.notes || "") : "") + '" placeholder="Talonario, persona o detalle para acordarte"></div>' +
      '</div><div class="modal-note">La cantidad devuelta se calcula como recibido − vendido. El tilde solo sirve para que recuerdes si ya entregaste esa cantidad; no modifica los números.</div></div>' +
      '<div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button button-primary" type="submit">' + (editing ? "Guardar cambios" : "Anotar entrega") + '</button></div></div></form>';
    showModal(editing ? "Actualizar entrega" : "Nueva entrega de bingos", "Lleva el conteo separado por agencia y entrega.", body, "");
  }

  function submitBingo(form) {
    const formData = new FormData(form);
    const title = String(formData.get("title") || "").trim();
    const agencyId = String(formData.get("agencyId") || "");
    const deliveredOn = String(formData.get("deliveredOn") || "");
    const received = Number(formData.get("received"));
    const soldRaw = String(formData.get("sold") || "").trim();
    const sold = soldRaw ? Number(soldRaw) : 0;
    const returned = Math.max(0, received - sold);
    const returnDueOn = String(formData.get("returnDueOn") || "").trim();
    const delivered = formData.get("delivered") === "on";
    const collectionRaw = String(formData.get("collection") || "").trim();
    const collection = collectionRaw ? Number(collectionRaw) : null;
    const notes = String(formData.get("notes") || "").trim();
    const agencyExists = activeAgencies().some(function (agency) { return agency.id === agencyId; });
    if (!title || !agencyExists || !isValidDateKey(deliveredOn) || (returnDueOn && !isValidDateKey(returnDueOn)) || !Number.isInteger(received) || received < 1 || !Number.isInteger(sold) || sold < 0 || (collection != null && (!Number.isFinite(collection) || collection < 0))) {
      toast("Revisa el nombre, la fecha y las cantidades.");
      return;
    }
    if (sold > received) {
      toast("La cantidad vendida no puede superar lo recibido.");
      return;
    }
    const record = {
      title: title,
      agencyId: agencyId,
      deliveredOn: deliveredOn,
      received: received,
      sold: sold,
      returned: returned,
      returnDueOn: returnDueOn,
      delivered: delivered,
      collection: collection,
      notes: notes
    };
    const bingoId = form.dataset.bingo;
    if (bingoId) {
      const existing = state.bingos.find(function (item) { return item.id === bingoId; });
      if (!existing) return;
      Object.assign(existing, record);
    } else {
      record.id = id("bingo");
      state.bingos.push(record);
    }
    state.selectedMonth = deliveredOn.slice(0, 7);
    saveState();
    closeModal();
    render();
    toast(bingoId ? "Se actualizaron los datos de la entrega." : "Se anotó la entrega.");
  }

  function isValidDateKey(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parts = value.split("-").map(Number);
    const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return date.getUTCFullYear() === parts[0] && date.getUTCMonth() === parts[1] - 1 && date.getUTCDate() === parts[2];
  }

  function render() {
    const page = state.page || "dashboard";
    document.querySelectorAll(".nav-link").forEach(function (button) {
      button.classList.toggle("active", button.dataset.page === page);
    });
    const topAdd = document.querySelector(".top-add-button");
    if (topAdd) {
      const hideTopAdd = page === "agency";
      topAdd.hidden = hideTopAdd;
      topAdd.style.display = hideTopAdd ? "none" : "inline-flex";
      topAdd.dataset.action = page === "bingos" ? "new-bingo" : "new-expense";
      topAdd.innerHTML = page === "bingos" ? '<span class="plus">+</span> Nueva entrega' : '<span class="plus">+</span> Nuevo gasto';
    }
    const today = document.getElementById("today-label");
    if (today) today.textContent = new Intl.DateTimeFormat("es-AR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
    const root = document.getElementById("page-root");
    if (!root) return;
    root.innerHTML = page === "expenses" ? expensePage() : page === "agency" ? agencyPage() : page === "bingos" ? bingoPage() : dashboardPage();
  }

  function showModal(title, description, body, footer) {
    document.getElementById("modal-root").innerHTML =
      '<div class="modal-backdrop" data-close-backdrop><section class="modal-card" role="dialog" aria-modal="true" aria-label="' + escapeHtml(title) + '">' +
      '<div class="modal-heading"><div><h2>' + escapeHtml(title) + '</h2>' + (description ? '<p>' + escapeHtml(description) + '</p>' : "") + '</div><button class="modal-close" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>' +
      body + (footer || "") + '</section></div>';
    const firstInput = document.querySelector("#modal-root input:not([type=hidden]), #modal-root select");
    if (firstInput) setTimeout(function () { firstInput.focus(); }, 30);
  }

  function closeModal() {
    document.getElementById("modal-root").innerHTML = "";
    pendingConfirmation = null;
  }

  function expenseForm(template) {
    const editing = Boolean(template);
    const references = editing && Array.isArray(template.references) ? template.references : [];
    const reference1 = references[0] || { label: "", value: template && template.serviceCode || "" };
    const reference2 = references[1] || { label: "", value: "" };
    const dueDateValue = editing && template.dueDay != null ? dueDateFor(currentMonth(), template.dueDay) : "";
    const body = '<form id="expense-form" data-form="expense" data-template="' + (editing ? escapeHtml(template.id) : "") + '">' +
      '<div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label for="expense-title">Nombre del gasto</label><input id="expense-title" name="title" maxlength="70" required value="' + (editing ? escapeHtml(template.title) : "") + '" placeholder="Ej.: Luz, internet, alquiler"></div>' +
      '<div class="field"><label for="expense-category">Categoría</label><input id="expense-category" name="category" maxlength="35" value="' + (editing ? escapeHtml(template.category || "Servicios") : "Servicios") + '" placeholder="Servicios"></div>' +
      '<div class="field"><label for="expense-subtitle">Subtítulo</label><input id="expense-subtitle" name="subtitle" maxlength="70" value="' + (editing ? escapeHtml(template.subtitle || "") : "") + '" placeholder="Ej.: Casa, local, personal"></div>' +
      '<div class="field"><label for="expense-amount">Importe habitual</label><input id="expense-amount" name="amount" type="number" min="0" step="0.01" value="' + (editing && template.amount != null ? escapeHtml(template.amount) : "") + '" placeholder="Opcional"><span class="field-hint">Puedes dejarlo vacío si cambia todos los meses.</span></div>' +
      '<div class="field"><label for="expense-due">Fecha de vencimiento</label><input id="expense-due" name="dueDate" type="date" value="' + escapeHtml(dueDateValue) + '"><span class="field-hint">Opcional. Se repetirá el día elegido cada mes; en meses más cortos se usa el último día.</span></div>' +
      '<div class="reference-heading field full"><label>Referencias opcionales</label><span class="field-hint">Puedes guardar una o dos; cada una tiene su propio botón para copiar.</span></div>' +
      '<div class="field"><label for="expense-ref1-label">Referencia 1 · tipo</label><input id="expense-ref1-label" name="ref1Label" maxlength="35" value="' + escapeHtml(reference1.label || (reference1.value ? "N.º de cliente" : "")) + '" placeholder="Ej.: DNI"></div>' +
      '<div class="field"><label for="expense-ref1-value">Referencia 1 · número</label><input id="expense-ref1-value" name="ref1Value" maxlength="80" value="' + escapeHtml(reference1.value || "") + '" placeholder="Número o código"></div>' +
      '<div class="field"><label for="expense-ref2-label">Referencia 2 · tipo</label><input id="expense-ref2-label" name="ref2Label" maxlength="35" value="' + escapeHtml(reference2.label || "") + '" placeholder="Ej.: N.º de cliente"></div>' +
      '<div class="field"><label for="expense-ref2-value">Referencia 2 · número</label><input id="expense-ref2-value" name="ref2Value" maxlength="80" value="' + escapeHtml(reference2.value || "") + '" placeholder="Número o código"></div>' +
      '</div><div class="modal-note">' + (editing ? "Los cambios se aplican a este mes y a meses futuros que aún estén pendientes. Los meses pasados y los pagos ya realizados conservan sus datos." : "Este gasto empezará en el mes seleccionado y aparecerá de nuevo cada mes. Vas a poder marcar cada pago sin modificar los demás meses.") + '</div></div>' +
      '<div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button button-primary" type="submit">' + (editing ? "Guardar cambios" : "Agregar gasto") + '</button></div></div></form>';
    showModal(editing ? "Editar gasto recurrente" : "Nuevo gasto mensual", editing ? "Actualiza los datos que se usarán en adelante." : "Configura un gasto que se repite una vez por mes.", body, "");
  }

  function archiveExpenseConfirmation(template) {
    showConfirmation(
      "Dejar de repetir este gasto",
      "Se conservarán todos los meses anteriores. El gasto dejará de aparecer desde el próximo mes y se quitarán los meses futuros pendientes que ya se hubieran creado.",
      "Dejar de repetir",
      "button-danger",
      function () {
        template.archivedFrom = currentMonth();
        Object.keys(state.entries).forEach(function (key) {
          const entry = state.entries[key];
          if (entry.templateId === template.id && monthCompare(entry.month, currentMonth()) > 0 && !entry.paid) delete state.entries[key];
        });
        saveState();
        closeModal();
        render();
        toast("Se archivó el gasto. El historial se conservó.");
      }
    );
  }

  function showConfirmation(title, description, label, buttonClass, handler) {
    pendingConfirmation = handler;
    const footer = '<div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button ' + buttonClass + '" type="button" data-action="confirm-modal">' + escapeHtml(label) + '</button></div></div>';
    showModal(title, description, '<div class="modal-body"><p class="confirm-mark">Puedes revisar y cancelar antes de aplicar este cambio.</p></div>', footer);
  }

  function markPaid(entryId) {
    const entry = state.entries[entryId];
    if (!entry) return;
    entry.paid = true;
    entry.paidAt = new Date().toISOString();
    entry.paidAmount = entry.amount == null ? null : Number(entry.amount);
    saveState();
    render();
    toast("Pago marcado como realizado.");
  }

  function unmarkPaid(entryId) {
    const entry = state.entries[entryId];
    if (!entry) return;
    showConfirmation("Desmarcar este pago", "El gasto volverá a aparecer como pendiente en este mes. El resto del historial no cambia.", "Desmarcar", "button-danger", function () {
      entry.paid = false;
      entry.paidAt = null;
      entry.paidAmount = null;
      saveState();
      closeModal();
      render();
      toast("El gasto volvió a pendientes.");
    });
  }

  function submitExpense(form) {
    const data = new FormData(form);
    const title = String(data.get("title") || "").trim();
    const category = String(data.get("category") || "").trim() || "Gastos";
    const subtitle = String(data.get("subtitle") || "").trim();
    const amountRaw = String(data.get("amount") || "").trim();
    const dueRaw = String(data.get("dueDate") || "").trim();
    const references = [
      { label: String(data.get("ref1Label") || "").trim(), value: String(data.get("ref1Value") || "").trim() },
      { label: String(data.get("ref2Label") || "").trim(), value: String(data.get("ref2Value") || "").trim() }
    ];
    const serviceCode = references[0].value;
    const amount = amountRaw === "" ? null : Number(amountRaw);
    const dueDay = dueRaw === "" ? null : Number(dueRaw.slice(-2));
    if (!title) return;
    if (amount != null && (!Number.isFinite(amount) || amount < 0)) {
      toast("Revisa el importe.");
      return;
    }
    if (dueDay != null && !isValidDateKey(dueRaw)) {
      toast("Selecciona una fecha válida para el vencimiento.");
      return;
    }
    const templateId = form.dataset.template;
    if (templateId) {
      const template = state.expenseTemplates.find(function (item) { return item.id === templateId; });
      if (!template) return;
      Object.assign(template, { title: title, category: category, subtitle: subtitle, amount: amount, dueDay: dueDay, serviceCode: serviceCode, references: references });
      Object.values(state.entries).forEach(function (entry) {
        if (entry.templateId !== template.id || entry.paid || monthCompare(entry.month, currentMonth()) < 0) return;
        entry.title = title;
        entry.category = category;
        entry.subtitle = subtitle;
        entry.amount = amount;
        entry.dueDay = dueDay;
        entry.dueDate = dueDateFor(entry.month, dueDay);
        entry.serviceCode = serviceCode;
        entry.references = references.map(function (reference) { return { label: reference.label, value: reference.value }; });
      });
      toast("Se actualizaron los datos futuros del gasto.");
    } else {
      const newTemplate = {
        id: id("expense"),
        title: title,
        category: category,
        subtitle: subtitle,
        amount: amount,
        dueDay: dueDay,
        serviceCode: serviceCode,
        references: references,
        activeFrom: state.selectedMonth || currentMonth(),
        archivedFrom: null
      };
      state.expenseTemplates.push(newTemplate);
      if (monthCompare(newTemplate.activeFrom, currentMonth()) > 0) state.selectedMonth = currentMonth();
    }
    saveState();
    closeModal();
    render();
    if (!templateId) toast("Gasto agregado a la lista mensual.");
  }

  function restoreExpense(template) {
    template.archivedFrom = null;
    template.activeFrom = currentMonth();
    makeMonthEntries(currentMonth());
    saveState();
    render();
    toast("El gasto volvió a repetirse desde este mes.");
  }

  function yearDataForSelected() {
    const agency = activeAgencies().find(function (item) { return item.id === state.selectedAgencyId; });
    if (!agency) return null;
    const year = agencyYear(agency);
    return { agency: agency, year: year, data: getYearData(agency, year) };
  }

  function showAgencyRowModal(index) {
    const selected = yearDataForSelected();
    if (!selected || !selected.data) return;
    const row = selected.data.months[index] || { income: null, salary: null, costs: null, forms: null };
    const values = [
      ["income", "Recaudación del mes", "Ingreso total de la agencia."],
      ["commissionReceived", "Comisión recibida", "Opcional. Si no sabes la recaudación, se estima dividiendo la comisión por la tasa configurada."],
      ["salary", "Sueldo", "Importe mensual del sueldo."],
      ["costs", "Gastos de agencia", "Gastos operativos de este mes."],
      ["forms", "Formularios (cantidad)", "Cantidad de formularios vendidos."]
    ];
    const fields = values.map(function (field) {
      const value = row[field[0]];
      return '<div class="field"><label for="agency-' + field[0] + '">' + field[1] + '</label><input id="agency-' + field[0] + '" name="' + field[0] + '" type="number" min="0" step="' + (field[0] === "forms" ? "1" : "0.01") + '" value="' + (value == null ? "" : escapeHtml(value)) + '" placeholder="Opcional"><span class="field-hint">' + field[2] + '</span></div>';
    }).join("");
    const form = '<form data-form="agency-row" data-month="' + index + '"><div class="modal-body"><div class="form-grid">' + fields + '</div><div class="modal-note">La comisión y la ganancia de formularios se calculan con la configuración de este año. Si completas recaudación y comisión, se toma la recaudación para el cálculo.</div></div><div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button button-primary" type="submit">Guardar mes</button></div></div></form>';
    showModal("Editar " + MONTHS[index], selected.agency.name + " · " + (selected.data.label || selected.year), form, "");
  }

  function readOptionalNumber(formData, name, integer) {
    const raw = String(formData.get(name) || "").trim();
    if (!raw) return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || (integer && !Number.isInteger(value))) return NaN;
    return value;
  }

  function submitAgencyRow(form) {
    const selected = yearDataForSelected();
    if (!selected || !selected.data) return;
    const formData = new FormData(form);
    const income = readOptionalNumber(formData, "income", false);
    const commissionReceived = readOptionalNumber(formData, "commissionReceived", false);
    const salary = readOptionalNumber(formData, "salary", false);
    const costs = readOptionalNumber(formData, "costs", false);
    const forms = readOptionalNumber(formData, "forms", true);
    if ([income, commissionReceived, salary, costs, forms].some(function (value) { return Number.isNaN(value); })) {
      toast("Revisa los números ingresados.");
      return;
    }
    const index = Number(form.dataset.month);
    selected.data.months[index] = { income: income, commissionReceived: commissionReceived, salary: salary, costs: costs, forms: forms };
    saveState();
    closeModal();
    render();
    toast("Se guardó " + MONTHS[index] + ".");
  }

  function showAgencySettings() {
    const selected = yearDataForSelected();
    if (!selected || !selected.data) return;
    const data = selected.data;
    const body = '<form data-form="agency-settings"><div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label for="agency-year-label">Nombre del período</label><input id="agency-year-label" name="label" maxlength="25" required value="' + escapeHtml(data.label || selected.year) + '"><span class="field-hint">Solo cambia cómo se muestra; no mueve los datos de mes.</span></div>' +
      '<div class="field"><label for="agency-commission">Comisión (%)</label><input id="agency-commission" name="commissionRate" type="number" min="0" max="100" step="0.01" value="' + escapeHtml(data.commissionRate) + '" required></div>' +
      '<div class="field"><label for="agency-form-value">Ganancia por formulario</label><input id="agency-form-value" name="formValue" type="number" min="0" step="0.01" value="' + escapeHtml(data.formValue) + '" required></div>' +
      '</div><div class="modal-note">Estos cálculos se aplican solo a ' + escapeHtml(selected.agency.name) + ' · ' + escapeHtml(data.label || selected.year) + ' y recalculan los resultados de ese período.</div></div><div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button button-primary" type="submit">Guardar cálculos</button></div></div></form>';
    showModal("Configurar cálculos", "Ajusta las reglas que usa esta agencia durante este año.", body, "");
  }

  function submitAgencySettings(form) {
    const selected = yearDataForSelected();
    if (!selected || !selected.data) return;
    const formData = new FormData(form);
    const label = String(formData.get("label") || "").trim();
    const commission = Number(formData.get("commissionRate"));
    const formValue = Number(formData.get("formValue"));
    if (!label || !Number.isFinite(commission) || commission < 0 || commission > 100 || !Number.isFinite(formValue) || formValue < 0) {
      toast("Revisa el nombre, la comisión y el valor por formulario.");
      return;
    }
    selected.data.label = label;
    selected.data.commissionRate = commission;
    selected.data.formValue = formValue;
    saveState();
    closeModal();
    render();
    toast("Se actualizaron los cálculos de este período.");
  }

  function showAgencyProfile(agencyId) {
    const agency = activeAgencies().find(function (item) { return item.id === agencyId; });
    if (!agency) return;
    const body = '<form data-form="agency-profile" data-agency="' + escapeHtml(agency.id) + '"><div class="modal-body"><div class="form-grid"><div class="field full"><label for="agency-name">Nombre de la agencia</label><input id="agency-name" name="name" maxlength="45" required value="' + escapeHtml(agency.name) + '"><span class="field-hint">El nombre es solo una etiqueta; sus registros mensuales quedan intactos.</span></div></div></div><div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button button-primary" type="submit">Guardar nombre</button></div></div></form>';
    showModal("Editar agencia", "Personaliza el nombre que aparece en las pestañas.", body, "");
  }

  function submitAgencyProfile(form) {
    const agency = activeAgencies().find(function (item) { return item.id === form.dataset.agency; });
    const name = String(new FormData(form).get("name") || "").trim();
    if (!agency || !name) return;
    agency.name = name;
    saveState();
    closeModal();
    render();
    toast("Se guardó el nombre de la agencia.");
  }

  function showNewAgencyModal() {
    const body = '<form data-form="new-agency"><div class="modal-body"><div class="field"><label for="new-agency-name">Nombre</label><input id="new-agency-name" name="name" maxlength="45" required placeholder="Ej.: Agencia centro"></div><div class="modal-note">La nueva agencia empieza vacía. Puedes cargar recaudación, sueldo, gastos y formularios mes a mes.</div></div><div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button button-primary" type="submit">Agregar agencia</button></div></div></form>';
    showModal("Agregar agencia", "Cada agencia mantiene su propia recaudación e historial.", body, "");
  }

  function submitNewAgency(form) {
    const name = String(new FormData(form).get("name") || "").trim();
    if (!name) return;
    const year = currentYear();
    const agency = { id: id("agency"), name: name, years: {} };
    state.agencies.push(agency);
    state.selectedAgencyId = agency.id;
    state.selectedAgencyYears[agency.id] = year;
    agency.years[year] = yearBlock(defaultRows(), 14, 2200);
    agency.years[year].label = year;
    saveState();
    closeModal();
    render();
    toast("Se agregó " + name + ".");
  }

  function showNewAgencyYear() {
    const agencies = activeAgencies();
    const selected = agencies.find(function (agency) { return agency.id === state.selectedAgencyId; }) || agencies[0];
    if (!selected) return;
    const thisYear = currentYear();
    const body = '<form data-form="new-agency-year" data-agency="' + escapeHtml(selected.id) + '"><div class="modal-body"><div class="field"><label for="new-agency-year-name">Año</label><input id="new-agency-year-name" name="year" type="number" min="2000" max="2100" step="1" required value="' + thisYear + '"></div><div class="modal-note">Se crea un período en blanco para ' + escapeHtml(selected.name) + '. Los años anteriores se conservan.</div></div><div class="modal-footer"><span></span><div class="right-actions"><button class="button button-secondary" type="button" data-action="close-modal">Cancelar</button><button class="button button-primary" type="submit">Crear año</button></div></div></form>';
    showModal("Agregar año", "Abre un nuevo período para registrar los meses.", body, "");
  }

  function submitNewAgencyYear(form) {
    const agency = activeAgencies().find(function (item) { return item.id === form.dataset.agency; });
    const year = String(new FormData(form).get("year") || "").trim();
    if (!agency || !/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 2100) {
      toast("El año debe tener cuatro cifras.");
      return;
    }
    if (agency.years[year]) {
      toast("Ese año ya existe para esta agencia.");
      return;
    }
    const previousYears = Object.keys(agency.years).sort(function (a, b) { return Number(b) - Number(a); });
    const previous = previousYears.length ? agency.years[previousYears[0]] : null;
    agency.years[year] = yearBlock(defaultRows(), previous ? previous.commissionRate : 14, previous ? previous.formValue : 2200);
    agency.years[year].label = year;
    state.selectedAgencyYears[agency.id] = year;
    saveState();
    closeModal();
    render();
    toast("Se creó el período " + year + ".");
  }

  async function copyText(value) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
      } else {
        const input = document.createElement("textarea");
        input.value = value;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        input.remove();
      }
      toast("Número copiado.");
    } catch (error) {
      toast("No se pudo copiar. Selecciona el número manualmente.");
    }
  }

  function showToast(message) {
    const toastElement = document.getElementById("toast");
    toastElement.textContent = message;
    toastElement.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastElement.classList.remove("visible"); }, 2400);
  }
  const toast = showToast;

  function exportBackup() {
    const payload = {
      format: "mi-orden-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      state: state
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "mi-orden-respaldo-" + currentMonth() + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 800);
    toast("Se descargó un respaldo de tus datos.");
  }

  function importBackupFile(file) {
    if (!file) return;
    file.text().then(function (text) {
      let backup;
      try { backup = JSON.parse(text); } catch (error) { throw new Error("El archivo no tiene un formato JSON válido."); }
      if (!backup || backup.format !== "mi-orden-backup" || backup.version !== 1 || !backup.state || !Array.isArray(backup.state.agencies) || !Array.isArray(backup.state.expenseTemplates) || !backup.state.entries) {
        throw new Error("El archivo no parece ser un respaldo de Mi Orden.");
      }
      showConfirmation("Restaurar este respaldo", "Se reemplazarán los datos guardados en este navegador por el contenido del archivo. Antes puedes descargar un respaldo del estado actual.", "Restaurar", "button-danger", function () {
        const restored = normalizeSavedState(backup.state);
        Object.keys(state).forEach(function (key) { delete state[key]; });
        Object.assign(state, restored);
        if (!state.selectedAgencyYears) state.selectedAgencyYears = {};
        if (!Array.isArray(state.bingos)) state.bingos = [];
        state.selectedMonth = currentMonth();
        saveState();
        closeModal();
        render();
        toast("Se restauró el respaldo.");
      });
    }).catch(function (error) {
      toast(error.message || "No se pudo leer el respaldo.");
    });
  }

  document.addEventListener("click", function (event) {
    const nav = event.target.closest("[data-page]");
    if (nav) {
      state.page = nav.dataset.page;
      saveState();
      render();
      return;
    }
    const button = event.target.closest("[data-action]");
    if (!button) {
      if (event.target.matches("[data-close-backdrop]")) closeModal();
      return;
    }
    const action = button.dataset.action;
    if (action === "month-shift") {
      state.selectedMonth = shiftMonth(state.selectedMonth || currentMonth(), Number(button.dataset.direction));
      saveState();
      render();
    } else if (action === "new-expense") {
      expenseForm(null);
    } else if (action === "new-bingo") {
      bingoForm(null);
    } else if (action === "edit-bingo") {
      const bingo = state.bingos.find(function (item) { return item.id === button.dataset.bingo; });
      if (bingo) bingoForm(bingo);
    } else if (action === "edit-expense") {
      const template = state.expenseTemplates.find(function (item) { return item.id === button.dataset.template; });
      if (template) expenseForm(template);
    } else if (action === "archive-expense") {
      const template = state.expenseTemplates.find(function (item) { return item.id === button.dataset.template; });
      if (template) archiveExpenseConfirmation(template);
    } else if (action === "restore-expense") {
      const template = state.expenseTemplates.find(function (item) { return item.id === button.dataset.template; });
      if (template) showConfirmation("Reanudar este gasto", "Volverá a aparecer como pendiente desde este mes. El historial anterior se conserva.", "Reanudar", "button-primary", function () { restoreExpense(template); closeModal(); });
    } else if (action === "mark-paid") {
      markPaid(button.dataset.entry);
    } else if (action === "unmark-paid") {
      unmarkPaid(button.dataset.entry);
    } else if (action === "copy-service") {
      copyText(button.dataset.value || "");
    } else if (action === "filter") {
      activeFilter = button.dataset.filter || "all";
      render();
    } else if (action === "close-modal") {
      closeModal();
    } else if (action === "confirm-modal") {
      const handler = pendingConfirmation;
      pendingConfirmation = null;
      if (handler) handler();
    } else if (action === "export-backup") {
      exportBackup();
    } else if (action === "import-backup") {
      document.getElementById("backup-file").click();
    } else if (action === "select-agency") {
      state.selectedAgencyId = button.dataset.agency;
      saveState();
      render();
    } else if (action === "edit-agency-profile") {
      showAgencyProfile(button.dataset.agency);
    } else if (action === "edit-agency-year") {
      showAgencySettings();
    } else if (action === "edit-agency-row") {
      showAgencyRowModal(Number(button.dataset.month));
    } else if (action === "toggle-agency-details") {
      agencyDetailsOpen = !agencyDetailsOpen;
      render();
    } else if (action === "new-agency") {
      showNewAgencyModal();
    } else if (action === "new-agency-year") {
      showNewAgencyYear();
    }
  });

  document.addEventListener("submit", function (event) {
    const form = event.target.closest("form[data-form]");
    if (!form) return;
    event.preventDefault();
    if (form.dataset.form === "expense") submitExpense(form);
    if (form.dataset.form === "bingo") submitBingo(form);
    if (form.dataset.form === "agency-row") submitAgencyRow(form);
    if (form.dataset.form === "agency-settings") submitAgencySettings(form);
    if (form.dataset.form === "agency-profile") submitAgencyProfile(form);
    if (form.dataset.form === "new-agency") submitNewAgency(form);
    if (form.dataset.form === "new-agency-year") submitNewAgencyYear(form);
  });

  document.addEventListener("input", function (event) {
    if (event.target.id === "bingo-received" || event.target.id === "bingo-sold") {
      const form = event.target.closest('form[data-form="bingo"]');
      if (!form) return;
      const received = Number(form.elements.received.value) || 0;
      const sold = Number(form.elements.sold.value) || 0;
      const preview = document.getElementById("bingo-returned-preview");
      if (preview) preview.textContent = fmtNumber(Math.max(0, received - sold));
      const deliveredToggle = document.getElementById("bingo-delivered");
      if (deliveredToggle) deliveredToggle.checked = false;
    }
  });

  document.addEventListener("change", function (event) {
    const deliveredToggle = event.target.closest("[data-bingo-delivered]");
    if (deliveredToggle) {
      const bingo = state.bingos.find(function (item) { return item.id === deliveredToggle.dataset.bingoDelivered; });
      if (bingo) {
        bingo.delivered = deliveredToggle.checked;
        saveState();
        render();
        toast(bingo.delivered ? "Entrega marcada como realizada." : "La entrega volvió a pendientes.");
      }
    }
    if (event.target.id === "agency-year") {
      const agency = activeAgencies().find(function (item) { return item.id === state.selectedAgencyId; });
      if (!agency) return;
      state.selectedAgencyYears[agency.id] = event.target.value;
      saveState();
      render();
    }
    if (event.target.id === "backup-file") {
      importBackupFile(event.target.files && event.target.files[0]);
      event.target.value = "";
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && document.getElementById("modal-root").innerHTML) closeModal();
  });

  const installButton = document.getElementById("install-app");
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    installPrompt = event;
    if (installButton) installButton.hidden = false;
  });
  if (installButton) {
    installButton.addEventListener("click", async function () {
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      installButton.hidden = true;
    });
  }
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  const UI_KEYS = ["page", "selectedMonth", "selectedAgencyId", "selectedAgencyYears", "agencyNoteDismissed"];

  function isValidSyncState(data) {
    return Boolean(data && typeof data === "object" && Array.isArray(data.agencies) && Array.isArray(data.expenseTemplates) && data.entries && typeof data.entries === "object");
  }

  function applyRemoteState(data) {
    if (!isValidSyncState(data)) throw new Error("Los datos de GitHub no tienen el formato esperado.");
    const keep = {};
    UI_KEYS.forEach(function (key) { if (Object.prototype.hasOwnProperty.call(state, key)) keep[key] = state[key]; });
    const restored = normalizeSavedState(JSON.parse(JSON.stringify(data)));
    Object.keys(state).forEach(function (key) { delete state[key]; });
    Object.assign(state, restored, keep);
    state.version = 1;
    if (!state.selectedAgencyYears) state.selectedAgencyYears = {};
    if (!Array.isArray(state.bingos)) state.bingos = [];
    if (!state.agencies.some(function (agency) { return agency.id === state.selectedAgencyId; })) {
      state.selectedAgencyId = state.agencies[0] ? state.agencies[0].id : "";
    }
    if (!state.selectedMonth) state.selectedMonth = currentMonth();
    persist();
    render();
  }

  window.MiOrden = {
    uiKeys: UI_KEYS,
    getState: function () { return state; },
    isValidSyncState: isValidSyncState,
    applyRemoteState: applyRemoteState,
    getReminders: collectReminders,
    setOnSave: function (fn) { hooks.onSave = fn; },
    showModal: showModal,
    closeModal: closeModal,
    toast: showToast,
    escapeHtml: escapeHtml
  };

  render();
})();
