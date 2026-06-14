const TOKEN_KEY = "grupo-moreira-token";
const DUE_ORDER_ALERTS_KEY = "grupo-moreira-due-order-alerts";
const ADMIN_NEW_ORDER_ALERTS_KEY = "grupo-moreira-admin-new-order-alerts";
const SNAPSHOT_REFRESH_INTERVAL_MS = 60000;

const api = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  set token(value) {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  },
  async request(path, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const response = await fetch(path, { ...options, headers });
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        this.token = "";
        state.user = null;
        showLogin();
      }
      throw new Error(payload.error || "Falha na requisicao.");
    }
    return payload;
  },
  login(payload) { return this.request("/api/auth/login", { method: "POST", body: JSON.stringify(payload) }); },
  me() { return this.request("/api/auth/me"); },
  logout() { return this.request("/api/auth/logout", { method: "POST" }); },
  getDashboard() { return this.request("/api/dashboard"); },
  importNota(payload) { return this.request("/api/notas/import", { method: "POST", body: JSON.stringify(payload) }); },
  create(resource, payload) { return this.request(`/api/${resource}`, { method: "POST", body: JSON.stringify(payload) }); },
  update(resource, id, payload) { return this.request(`/api/${resource}/${id}`, { method: "PUT", body: JSON.stringify(payload) }); },
  remove(resource, id) { return this.request(`/api/${resource}/${id}`, { method: "DELETE" }); },
};

const state = {
  snapshot: null,
  user: null,
  editing: { empresa: null, clientes: null, tecnicos: null, equipamentos: null, ordens: null, "contas-pagar": null, "notas-entrada": null, repasses: null, usuarios: null },
  whatsappOrderId: null,
  printOrderId: null,
  dueOrderAlerts: [],
  adminOrderAlerts: [],
  snapshotRefreshTimer: null,
  realtimeEvents: null,
};

const els = {
  appShell: document.querySelector("#app-shell"),
  loginScreen: document.querySelector("#login-screen"),
  loginForm: document.querySelector("#login-form"),
  loginError: document.querySelector("#login-error"),
  logoutButton: document.querySelector("#logout-button"),
  navLinks: [...document.querySelectorAll(".nav-link")],
  sections: [...document.querySelectorAll(".section")],
  empresaForm: document.querySelector("#empresa-form"),
  clienteForm: document.querySelector("#cliente-form"),
  tecnicoForm: document.querySelector("#tecnico-form"),
  equipamentoForm: document.querySelector("#equipamento-form"),
  ordemForm: document.querySelector("#ordem-form"),
  pagarForm: document.querySelector("#pagar-form"),
  notaForm: document.querySelector("#nota-form"),
  notaImportFile: document.querySelector("#nota-import-file"),
  notaImportButton: document.querySelector("#nota-import-button"),
  notaImportClear: document.querySelector("#nota-import-clear"),
  repasseForm: document.querySelector("#repasse-form"),
  usuarioForm: document.querySelector("#usuario-form"),
  repasseModal: document.querySelector("#repasse-modal"),
  openRepasseModal: document.querySelector("#open-repasse-modal"),
  closeRepasseModal: document.querySelector("#close-repasse-modal"),
  whatsappModal: document.querySelector("#whatsapp-modal"),
  whatsappForm: document.querySelector("#whatsapp-form"),
  closeWhatsappModal: document.querySelector("#close-whatsapp-modal"),
  printOrderModal: document.querySelector("#print-order-modal"),
  printOrderForm: document.querySelector("#print-order-form"),
  closePrintOrderModal: document.querySelector("#close-print-order-modal"),
  dueOrderAlertModal: document.querySelector("#due-order-alert-modal"),
  closeDueOrderAlertModal: document.querySelector("#close-due-order-alert-modal"),
  dueOrderAlertList: document.querySelector("#due-order-alert-list"),
  dueOrderAlertOpenOrders: document.querySelector("#due-order-alert-open-orders"),
  adminOrderAlertModal: document.querySelector("#admin-order-alert-modal"),
  closeAdminOrderAlertModal: document.querySelector("#close-admin-order-alert-modal"),
  adminOrderAlertList: document.querySelector("#admin-order-alert-list"),
  adminOrderAlertOpenOrders: document.querySelector("#admin-order-alert-open-orders"),
  whatsappContactSelect: document.querySelector("#whatsapp-contact-select"),
  whatsappCustomPhone: document.querySelector("#whatsapp-custom-phone"),
  whatsappMessage: document.querySelector("#whatsapp-message"),
  generateWhatsappPdf: document.querySelector("#generate-whatsapp-pdf"),
  printRepasseReport: document.querySelector("#print-repasse-report"),
  clienteSearch: document.querySelector("#cliente-search"),
  dashboardFilterInicio: document.querySelector("#dashboard-filter-inicio"),
  dashboardFilterFim: document.querySelector("#dashboard-filter-fim"),
  ordemFilterCliente: document.querySelector("#ordem-filter-cliente"),
  ordemFilterEquipamento: document.querySelector("#ordem-filter-equipamento"),
  ordemFormFilterCliente: document.querySelector("#ordem-form-filter-cliente"),
  ordemFormFilterEquipamento: document.querySelector("#ordem-form-filter-equipamento"),
  equipamentoCliente: document.querySelector("#equipamento-cliente"),
  ordemEquipamento: document.querySelector("#ordem-equipamento"),
  ordemTecnico: document.querySelector("#ordem-tecnico"),
  repasseTecnico: document.querySelector("#repasse-tecnico"),
  repasseFilterTecnico: document.querySelector("#repasse-filter-tecnico"),
  repasseFilterDataInicio: document.querySelector("#repasse-filter-data-inicio"),
  repasseFilterDataFim: document.querySelector("#repasse-filter-data-fim"),
  repasseFilterStatus: document.querySelector("#repasse-filter-status"),
  serverStatus: document.querySelector("#server-status"),
  sessionName: document.querySelector("#session-name"),
  sessionRole: document.querySelector("#session-role"),
  heroHighlight: document.querySelector(".hero-highlight"),
};

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const ORDEM_STATUS_OPTIONS = ["Orcamento", "Aberta", "Em andamento", "Aguardando peca", "Finalizada", "Entregue"];
const REPASSE_STATUS_OPTIONS = ["Repasse em aberto", "Repasse atrasado", "Repasse pago"];
const COMPANY_INFO = {
  nome: "Grupo Moreira Assistencia Tecnica",
  documento: "CNPJ nao informado",
  telefone: "Telefone nao informado",
  email: "Email nao informado",
  endereco: "Endereco nao informado",
};

function currentData() {
  return state.snapshot?.entidades || { empresa: [], clientes: [], tecnicos: [], equipamentos: [], ordens: [], contasPagar: [], notasEntrada: [], repasses: [], usuarios: [] };
}

function currentDashboard() {
  return state.snapshot?.dashboard || {
    kpis: { ordens: 0, concluidas: 0, receitaPrevista: 0, aliquotaImposto: 0, impostoEstimado: 0, repasseTotal: 0, custoProdutosEmpresa: 0, ticketMedio: 0, despesasPendentes: 0, saldoOperacional: 0, receitaLiquida: 0, faturamentoConcluido: 0 },
    statusCounts: [],
    receitaPorCategoria: [],
    fluxoMensal: [],
    circulos: [],
  };
}

function activeTecnicos() {
  return currentData().tecnicos.filter((tecnico) => tecnico.ativo !== false);
}

function currentCompany() {
  return currentData().empresa?.[0] || COMPANY_INFO;
}

function currentPrintCompany() {
  return state.snapshot?.printCompany || currentData().empresa?.[0] || COMPANY_INFO;
}

function monthBounds(date = new Date()) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const start = new Date(year, month, 1);
  const end = new Date(year, month + 1, 0);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

function todayIso() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getDashboardPeriod() {
  return {
    inicio: els.dashboardFilterInicio?.value || "",
    fim: els.dashboardFilterFim?.value || "",
  };
}

function inPeriod(dateValue, inicio, fim) {
  if (!dateValue) return false;
  if (inicio && dateValue < inicio) return false;
  if (fim && dateValue > fim) return false;
  return true;
}

function filteredOrdensDetalhadas() {
  const { inicio, fim } = getDashboardPeriod();
  return (state.snapshot?.ordensDetalhadas || []).filter((ordem) => inPeriod(ordem.dataEntrada, inicio, fim));
}

function getFilteredDashboard() {
  const ordens = filteredOrdensDetalhadas();
  const contasPagar = (currentData().contasPagar || []).filter((item) => inPeriod(item.vencimento, getDashboardPeriod().inicio, getDashboardPeriod().fim));
  const empresa = currentCompany();
  const aliquotaImposto = Number(empresa.aliquotaImposto || 0);
  const receitaPrevista = ordens.reduce((sum, item) => sum + Number(item.valorTotal || 0), 0);
  const repasseTotal = ordens.reduce((sum, item) => sum + Number(item.valorRepasse || 0), 0);
  const custoProdutosEmpresa = ordens.reduce((sum, item) => sum + Number(item.valorPecaEmpresa || 0), 0);
  const totalPagar = contasPagar.reduce((sum, item) => sum + Number(item.valor || 0), 0);
  const impostoEstimado = receitaPrevista * (aliquotaImposto / 100);
  const receitaLiquida = receitaPrevista - impostoEstimado - repasseTotal - totalPagar - custoProdutosEmpresa;
  const faturamentoConcluido = ordens.filter((item) => ["Finalizada", "Entregue"].includes(item.status)).reduce((sum, item) => sum + Number(item.valorTotal || 0), 0);
  const ticketMedio = ordens.length ? receitaPrevista / ordens.length : 0;
  const statusCounts = ["Orcamento", "Aberta", "Em andamento", "Aguardando peca", "Finalizada", "Entregue"]
    .map((status) => ({ status, total: ordens.filter((item) => item.status === status).length }))
    .filter((item) => item.total > 0);

  const receitaPorCategoriaMap = new Map();
  ordens.forEach((item) => {
    receitaPorCategoriaMap.set(item.categoria, (receitaPorCategoriaMap.get(item.categoria) || 0) + Number(item.valorTotal || 0));
  });

  const fluxoMensalMap = new Map();
  ordens.forEach((item) => {
    const key = String(item.dataEntrada || "").slice(0, 7);
    if (!key) return;
    if (!fluxoMensalMap.has(key)) {
      const [year, month] = key.split("-");
      const labelDate = new Date(Number(year), Number(month) - 1, 1);
      fluxoMensalMap.set(key, { key, label: labelDate.toLocaleDateString("pt-BR", { month: "short" }), valor: 0 });
    }
    fluxoMensalMap.get(key).valor += Number(item.valorTotal || 0);
  });

  const circulos = [
    { label: "Receber", valor: receitaPrevista },
    { label: "Pagar", valor: totalPagar },
    { label: "Repasses", valor: repasseTotal },
  ];

  return {
    kpis: {
      ordens: ordens.length,
      concluidas: ordens.filter((item) => ["Finalizada", "Entregue"].includes(item.status)).length,
      receitaPrevista,
      aliquotaImposto,
      impostoEstimado,
      repasseTotal,
      custoProdutosEmpresa,
      ticketMedio,
      despesasPendentes: contasPagar.filter((item) => item.status === "Pendente").length,
      saldoOperacional: receitaPrevista - impostoEstimado - totalPagar - repasseTotal,
      receitaLiquida,
      faturamentoConcluido,
      usuariosAtivos: currentData().usuarios.filter((item) => item.ativo).length,
    },
    statusCounts,
    receitaPorCategoria: [...receitaPorCategoriaMap.entries()].map(([categoria, valor]) => ({ categoria, valor })),
    fluxoMensal: [...fluxoMensalMap.values()].sort((a, b) => a.key.localeCompare(b.key)),
    circulos,
  };
}

function can(resource, action) {
  const resources = state.user?.permissions?.resources || {};
  return (resources[resource] || []).includes(action);
}

function canSection(section) {
  return (state.user?.permissions?.sections || []).includes(section);
}

function emptyRow(message, colspan = 7) {
  return `<tr><td colspan="${colspan}">${escapeHtml(message)}</td></tr>`;
}

function formatDate(date) {
  if (!date) return "-";
  return new Date(`${date}T00:00:00`).toLocaleDateString("pt-BR");
}

function statusBadge(status) {
  let tone = "danger";
  if (["Finalizada", "Entregue", "Pago", "Receber", "Liberado", "Ativo", "Repasse pago"].includes(status)) {
    tone = "success";
  } else if (["Orcamento", "Pendente", "Aguardando", "Em aberto", "Aguardando peca", "Repasse em aberto"].includes(status)) {
    tone = "warn";
  } else if (status === "Repasse atrasado") {
    tone = "danger";
  }
  return `<span class="badge ${tone}"><span class="status-dot"></span>${escapeHtml(status)}</span>`;
}

function statusTone(status) {
  if (["Finalizada", "Entregue", "Pago", "Receber", "Liberado", "Ativo", "Repasse pago"].includes(status)) return "success";
  if (["Orcamento", "Pendente", "Aguardando", "Em aberto", "Aguardando peca", "Repasse em aberto"].includes(status)) return "warn";
  return "danger";
}

function isOpenOrderStatus(status) {
  return !["Finalizada", "Entregue"].includes(status);
}

function getDueOpenOrders() {
  const today = todayIso();
  return (state.snapshot?.ordensDetalhadas || []).filter((ordem) => ordem.previsao && ordem.previsao <= today && isOpenOrderStatus(ordem.status));
}

function getDueOrderAlertsStorageKey() {
  const scope = state.user?.id || state.user?.username || state.user?.nome || "anon";
  return `${DUE_ORDER_ALERTS_KEY}:${scope}`;
}

function getAdminNewOrderAlertsStorageKey() {
  const scope = state.user?.id || state.user?.username || state.user?.nome || "anon";
  return `${ADMIN_NEW_ORDER_ALERTS_KEY}:${scope}`;
}

function getDueOrderAlertsShownToday() {
  const today = todayIso();
  try {
    const payload = JSON.parse(localStorage.getItem(getDueOrderAlertsStorageKey()) || "{}");
    if (payload.date !== today || !Array.isArray(payload.orderIds)) return [];
    return payload.orderIds;
  } catch {
    return [];
  }
}

function saveDueOrderAlertsShownToday(orderIds) {
  localStorage.setItem(getDueOrderAlertsStorageKey(), JSON.stringify({ date: todayIso(), orderIds }));
}

function closeDueOrderAlertModal() {
  state.dueOrderAlerts = [];
  if (els.dueOrderAlertList) els.dueOrderAlertList.innerHTML = "";
  els.dueOrderAlertModal?.classList.add("hidden");
}

function openDueOrderAlertModal(ordens) {
  state.dueOrderAlerts = ordens;
  if (els.dueOrderAlertList) {
    els.dueOrderAlertList.innerHTML = ordens.map((ordem) => `
      <div class="permission-note">
        <strong>${escapeHtml(ordem.codigo)}</strong> | Cliente: ${escapeHtml(ordem.clienteNome || "-")} | Tecnico: ${escapeHtml(ordem.tecnicoNome || "-")} | Previsao: ${escapeHtml(formatDate(ordem.previsao))}
      </div>
    `).join("");
  }
  els.dueOrderAlertModal?.classList.remove("hidden");
}

function notifyDueOpenOrders() {
  if (!canSection("ordens") || !can("ordens", "read")) return;
  const dueOrders = getDueOpenOrders();
  if (!dueOrders.length) return;

  const shownIds = new Set(getDueOrderAlertsShownToday());
  const unseenOrders = dueOrders.filter((ordem) => !shownIds.has(ordem.id));
  if (!unseenOrders.length) return;

  saveDueOrderAlertsShownToday([...shownIds, ...unseenOrders.map((ordem) => ordem.id)]);
  openDueOrderAlertModal(unseenOrders);
}

function getAdminNewOrderAlertsSeen() {
  try {
    const payload = JSON.parse(localStorage.getItem(getAdminNewOrderAlertsStorageKey()) || "[]");
    return Array.isArray(payload) ? payload : [];
  } catch {
    return [];
  }
}

function saveAdminNewOrderAlertsSeen(orderIds) {
  localStorage.setItem(getAdminNewOrderAlertsStorageKey(), JSON.stringify(orderIds));
}

function closeAdminOrderAlertModal() {
  state.adminOrderAlerts = [];
  if (els.adminOrderAlertList) els.adminOrderAlertList.innerHTML = "";
  els.adminOrderAlertModal?.classList.add("hidden");
}

function openAdminOrderAlertModal(ordens) {
  state.adminOrderAlerts = ordens;
  if (els.adminOrderAlertList) {
    els.adminOrderAlertList.innerHTML = ordens.map((ordem) => `
      <div class="permission-note">
        <strong>${escapeHtml(ordem.codigo)}</strong> | Cliente: ${escapeHtml(ordem.clienteNome || "-")} | Tecnico: ${escapeHtml(ordem.tecnicoNome || "-")} | Aberta por: ${escapeHtml(ordem.createdByUserName || "Atendimento")} | Entrada: ${escapeHtml(formatDate(ordem.dataEntrada))}
      </div>
    `).join("");
  }
  els.adminOrderAlertModal?.classList.remove("hidden");
}

function notifyAdminNewOrders() {
  if (state.user?.role !== "admin" || !canSection("ordens") || !can("ordens", "read")) return;

  const newOrders = (state.snapshot?.ordensDetalhadas || []).filter((ordem) => ordem.createdByUserRole === "atendimento" && ordem.createdByUserId);
  if (!newOrders.length) return;

  const seenIds = new Set(getAdminNewOrderAlertsSeen());
  const unseenOrders = newOrders.filter((ordem) => !seenIds.has(ordem.id));
  if (!unseenOrders.length) return;

  saveAdminNewOrderAlertsSeen([...seenIds, ...unseenOrders.map((ordem) => ordem.id)]);
  openAdminOrderAlertModal(unseenOrders);
}

async function handleAdminNewOrderEvent() {
  if (state.user?.role !== "admin" || !api.token || document.hidden) return;
  try {
    await loadSnapshot();
  } catch {}
}

function stopSnapshotPolling() {
  if (!state.snapshotRefreshTimer) return;
  clearInterval(state.snapshotRefreshTimer);
  state.snapshotRefreshTimer = null;
}

function startSnapshotPolling() {
  stopSnapshotPolling();
  if (state.user?.role !== "admin") return;
  state.snapshotRefreshTimer = window.setInterval(async () => {
    if (!api.token || document.hidden) return;
    try {
      await loadSnapshot();
    } catch {}
  }, SNAPSHOT_REFRESH_INTERVAL_MS);
}

function stopRealtimeEvents() {
  if (!state.realtimeEvents) return;
  state.realtimeEvents.close();
  state.realtimeEvents = null;
}

function startRealtimeEvents() {
  stopRealtimeEvents();
  if (state.user?.role !== "admin" || !api.token) return;
  const stream = new EventSource(`/api/events?token=${encodeURIComponent(api.token)}`);
  stream.addEventListener("ordem-criada", async () => {
    await handleAdminNewOrderEvent();
  });
  stream.onerror = () => {
    if (state.realtimeEvents === stream) {
      stream.close();
      state.realtimeEvents = null;
      window.setTimeout(() => {
        if (state.user?.role === "admin" && api.token && !state.realtimeEvents) startRealtimeEvents();
      }, 3000);
    }
  };
  state.realtimeEvents = stream;
}

function rowActions(resource, id) {
  const normalized = resource === "contas-pagar" ? "contasPagar" : resource === "notas-entrada" ? "notasEntrada" : resource;
  const safeResource = escapeHtml(resource);
  const safeId = escapeHtml(id);
  const actions = [];
  if (resource === "ordens" && can(normalized, "write")) actions.push(`<button class="ghost-button" data-action="print" data-resource="${safeResource}" data-id="${safeId}" type="button">Imprimir</button>`);
  if (resource === "ordens" && can(normalized, "write")) actions.push(`<button class="ghost-button" data-action="whatsapp" data-resource="${safeResource}" data-id="${safeId}" type="button">WhatsApp</button>`);
  if (can(normalized, "write")) actions.push(`<button class="ghost-button" data-action="edit" data-resource="${safeResource}" data-id="${safeId}" type="button">Editar</button>`);
  if (can(normalized, "delete")) actions.push(`<button class="danger-button" data-action="delete" data-resource="${safeResource}" data-id="${safeId}" type="button">Excluir</button>`);
  return actions.length ? `<div class="row-actions">${actions.join("")}</div>` : `<span class="muted-inline">Sem permissao</span>`;
}

function statusSelect(resource, id, currentValue, options) {
  if (!can(resource, "write")) {
    return statusBadge(currentValue);
  }
  const tone = statusTone(currentValue);
  return `
    <div class="inline-status-wrap ${tone}">
      <span class="status-dot"></span>
      <select class="inline-status-select" data-action="status-change" data-resource="${escapeHtml(resource)}" data-id="${escapeHtml(id)}">
        ${options.map((option) => `<option value="${escapeHtml(option)}" ${option === currentValue ? "selected" : ""}>${escapeHtml(option)}</option>`).join("")}
      </select>
    </div>
  `;
}

function setOptions(select, options, placeholder) {
  select.innerHTML = "";
  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = placeholder;
  select.append(defaultOption);
  options.forEach((item) => {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.label;
    select.append(option);
  });
}

function formToObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function setSubmitLabel(form, editing) {
  const button = form.querySelector('button[type="submit"]');
  if (button) button.textContent = editing ? "Atualizar registro" : "Salvar registro";
}

function resetEditing(resource, form) {
  state.editing[resource] = null;
  form.reset();
  if (resource === "notas-entrada" && els.notaImportFile) els.notaImportFile.value = "";
  setSubmitLabel(form, false);
  if (resource === "repasses") closeRepasseModal();
}

function fillForm(form, record) {
  Object.entries(record).forEach(([key, value]) => {
    const field = form.elements.namedItem(key);
    if (field) field.value = value ?? "";
  });
}

function findRecord(resource, id) {
  const data = currentData();
  const map = {
    clientes: data.clientes,
    tecnicos: data.tecnicos,
    equipamentos: data.equipamentos,
    ordens: data.ordens,
    "contas-pagar": data.contasPagar,
    "notas-entrada": data.notasEntrada,
    repasses: data.repasses,
    usuarios: data.usuarios,
  };
  return (map[resource] || []).find((item) => item.id === id);
}

function showLogin() {
  stopSnapshotPolling();
  els.loginScreen.classList.remove("hidden");
  els.appShell.classList.add("app-hidden");
  els.loginError.textContent = "";
}

function showApp() {
  els.loginScreen.classList.add("hidden");
  els.appShell.classList.remove("app-hidden");
}

function activateSection(sectionId) {
  els.navLinks.forEach((item) => item.classList.toggle("active", item.dataset.section === sectionId));
  els.sections.forEach((section) => section.classList.toggle("active", section.id === sectionId));
}

function toggleFormAvailability(resource, form, section) {
  const writable = can(resource, "write") && canSection(section);
  form.closest(".panel-form")?.classList.toggle("panel-disabled", !writable);
  [...form.elements].forEach((element) => {
    if (element.tagName !== "BUTTON") element.disabled = !writable;
  });
  const submit = form.querySelector('button[type="submit"]');
  if (submit) submit.disabled = !writable;
}

function openRepasseModal() {
  if (!can("repasses", "write")) return;
  els.repasseModal.classList.remove("hidden");
}

function closeRepasseModal() {
  els.repasseModal.classList.add("hidden");
}

function closeWhatsappModal() {
  state.whatsappOrderId = null;
  els.whatsappForm.reset();
  els.whatsappModal.classList.add("hidden");
}

function closePrintOrderModal() {
  state.printOrderId = null;
  els.printOrderForm.reset();
  els.printOrderModal.classList.add("hidden");
}

function sanitizePhoneNumber(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55")) return digits;
  return `55${digits}`;
}

function syncSessionUI() {
  els.sessionName.textContent = state.user?.nome || "-";
  const scopeLabel = state.user?.rota ? ` | rota ${state.user.rota}` : state.user?.cidade ? ` | cidade ${state.user.cidade}` : "";
  els.sessionRole.textContent = `${state.user?.role || "-"}${scopeLabel}`;

  els.navLinks.forEach((button) => button.classList.toggle("hidden", !canSection(button.dataset.section)));
  els.sections.forEach((section) => section.classList.toggle("section-blocked", !canSection(section.id)));
  els.heroHighlight?.classList.toggle("hidden", !canSection("dashboard"));

  const firstVisible = els.navLinks.find((button) => !button.classList.contains("hidden"));
  const activeVisible = els.navLinks.find((button) => button.classList.contains("active") && !button.classList.contains("hidden"));
  if (!activeVisible && firstVisible) activateSection(firstVisible.dataset.section);

  toggleFormAvailability("clientes", els.clienteForm, "clientes");
  toggleFormAvailability("empresa", els.empresaForm, "empresa");
  toggleFormAvailability("tecnicos", els.tecnicoForm, "tecnicos");
  toggleFormAvailability("equipamentos", els.equipamentoForm, "equipamentos");
  toggleFormAvailability("ordens", els.ordemForm, "ordens");
  toggleFormAvailability("contasPagar", els.pagarForm, "financeiro");
  toggleFormAvailability("notasEntrada", els.notaForm, "notas");
  const notasWritable = can("notasEntrada", "write") && canSection("notas");
  if (els.notaImportFile) els.notaImportFile.disabled = !notasWritable;
  if (els.notaImportButton) els.notaImportButton.disabled = !notasWritable;
  if (els.notaImportClear) els.notaImportClear.disabled = !notasWritable;
  toggleFormAvailability("repasses", els.repasseForm, "repasses");
  toggleFormAvailability("usuarios", els.usuarioForm, "usuarios");
}

async function loadSnapshot() {
  state.snapshot = await api.getDashboard();
  if (!els.dashboardFilterInicio.value && !els.dashboardFilterFim.value) {
    const bounds = monthBounds();
    els.dashboardFilterInicio.value = bounds.start;
    els.dashboardFilterFim.value = bounds.end;
  }
  els.serverStatus.textContent = "Servidor conectado";
  renderAll();
  notifyDueOpenOrders();
  notifyAdminNewOrders();
}

function renderClientes() {
  const query = els.clienteSearch.value.trim().toLowerCase();
  const rows = currentData().clientes
    .filter((cliente) => !query || [cliente.nome, cliente.telefone, cliente.documento, cliente.cidade, cliente.rota].join(" ").toLowerCase().includes(query))
    .map((cliente) => `<tr><td>${escapeHtml(cliente.nome)}</td><td>${escapeHtml(cliente.telefone)}<br>${escapeHtml(cliente.email || "-")}</td><td>${escapeHtml(cliente.documento || "-")}</td><td>${escapeHtml(cliente.cidade || "-")}</td><td>${escapeHtml(cliente.rota || "-")}</td><td>${rowActions("clientes", cliente.id)}</td></tr>`)
    .join("");
  document.querySelector("#clientes-table").innerHTML = rows || emptyRow("Nenhum cliente cadastrado.", 6);
}

function renderEmpresa() {
  const empresa = currentData().empresa?.[0];
  if (!empresa) return;
  state.editing.empresa = empresa.id;
  fillForm(els.empresaForm, empresa);
  setSubmitLabel(els.empresaForm, true);
}

function renderTecnicos() {
  const rows = activeTecnicos().map((tecnico) => `<tr><td>${escapeHtml(tecnico.nome)}</td><td>${escapeHtml(tecnico.especialidade || "-")}</td><td>${escapeHtml(Number(tecnico.percentual).toFixed(2))}%</td><td>${escapeHtml(tecnico.telefone)}</td><td>${rowActions("tecnicos", tecnico.id)}</td></tr>`).join("");
  document.querySelector("#tecnicos-table").innerHTML = rows || emptyRow("Nenhum tecnico cadastrado.", 5);
}

function renderEquipamentos() {
  const clientes = new Map(currentData().clientes.map((item) => [item.id, item]));
  const rows = currentData().equipamentos.map((equipamento) => `<tr><td>${escapeHtml(equipamento.tipo)}</td><td>${escapeHtml(clientes.get(equipamento.clienteId)?.nome || "-")}</td><td>${escapeHtml([equipamento.marca, equipamento.modelo].filter(Boolean).join(" / ") || "-")}</td><td>${escapeHtml(equipamento.defeito || "-")}</td><td>${rowActions("equipamentos", equipamento.id)}</td></tr>`).join("");
  document.querySelector("#equipamentos-table").innerHTML = rows || emptyRow("Nenhum equipamento cadastrado.", 5);
}

function renderOrdens() {
  const clienteQuery = els.ordemFilterCliente?.value.trim().toLowerCase() || "";
  const equipamentoQuery = els.ordemFilterEquipamento?.value.trim().toLowerCase() || "";
  const rows = (state.snapshot?.ordensDetalhadas || [])
    .filter((ordem) => {
      if (clienteQuery && !String(ordem.clienteNome || "").toLowerCase().includes(clienteQuery)) return false;
      if (equipamentoQuery && !String(ordem.equipamentoNome || "").toLowerCase().includes(equipamentoQuery)) return false;
      return true;
    })
    .map((ordem) => `<tr><td>${escapeHtml(ordem.codigo)}</td><td>${escapeHtml(ordem.clienteNome)}</td><td>${escapeHtml(ordem.equipamentoNome)}</td><td>${escapeHtml(ordem.tecnicoNome)}</td><td>${statusSelect("ordens", ordem.id, ordem.status, ORDEM_STATUS_OPTIONS)}</td><td>${escapeHtml(currency.format(ordem.valorTotal))}</td><td>${escapeHtml(currency.format(ordem.valorRepasse))}</td><td>${rowActions("ordens", ordem.id)}</td></tr>`)
    .join("");
  document.querySelector("#ordens-table").innerHTML = rows || emptyRow("Nenhuma ordem de servico encontrada.", 8);
}

function renderNotasEntrada() {
  const rows = currentData().notasEntrada
    .map((nota) => `
      <tr>
        <td>${escapeHtml(nota.numeroNota || "-")}</td>
        <td>${escapeHtml(formatDate(nota.dataEmissao))}</td>
        <td>${escapeHtml(nota.emitenteNome || "-")}</td>
        <td>${escapeHtml(nota.produtoDescricao || "-")}</td>
        <td>${escapeHtml(currency.format(Number(nota.valorNota || 0)))}</td>
        <td>${escapeHtml(nota.origemLeitura || "-")}</td>
        <td>${rowActions("notas-entrada", nota.id)}</td>
      </tr>
    `)
    .join("");
  document.querySelector("#notas-table").innerHTML = rows || emptyRow("Nenhuma nota de entrada cadastrada.", 7);
}

function populateOrderEquipmentOptions() {
  const data = currentData();
  const clienteMap = new Map(data.clientes.map((item) => [item.id, item]));
  const clienteQuery = els.ordemFormFilterCliente?.value.trim().toLowerCase() || "";
  const equipamentoQuery = els.ordemFormFilterEquipamento?.value.trim().toLowerCase() || "";
  const currentValue = els.ordemEquipamento.value;
  const options = data.equipamentos
    .filter((item) => {
      const clienteNome = clienteMap.get(item.clienteId)?.nome || "";
      const equipamentoNome = [item.tipo, item.marca, item.modelo, item.serie].filter(Boolean).join(" ");
      if (clienteQuery && !clienteNome.toLowerCase().includes(clienteQuery)) return false;
      if (equipamentoQuery && !equipamentoNome.toLowerCase().includes(equipamentoQuery)) return false;
      return true;
    })
    .map((item) => ({ id: item.id, label: `${item.tipo} - ${clienteMap.get(item.clienteId)?.nome || "Cliente"}` }));

  setOptions(els.ordemEquipamento, options, "Selecione o equipamento");
  if (options.some((item) => item.id === currentValue)) {
    els.ordemEquipamento.value = currentValue;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getDetailedOrder(id) {
  return (state.snapshot?.ordensDetalhadas || []).find((item) => item.id === id);
}

function getOrderPrintHeader(ordem) {
  const company = currentPrintCompany();
  return {
    printRazaoSocial: ordem?.printRazaoSocial || company.razaoSocial || "",
    printNomeFantasia: ordem?.printNomeFantasia || company.nomeFantasia || "",
    printDocumento: ordem?.printDocumento || company.documento || "",
    printTelefone: ordem?.printTelefone || company.telefone || "",
    printEmail: ordem?.printEmail || company.email || "",
    printEndereco: ordem?.printEndereco || company.endereco || "",
    printCidade: ordem?.printCidade || company.cidade || "",
  };
}

function getOrderContacts(id) {
  const ordem = getDetailedOrder(id);
  if (!ordem) return { ordem: null, cliente: null, tecnico: null, equipamento: null, options: [] };

  const clientes = new Map(currentData().clientes.map((item) => [item.id, item]));
  const tecnicos = new Map(currentData().tecnicos.map((item) => [item.id, item]));
  const equipamentos = new Map(currentData().equipamentos.map((item) => [item.id, item]));
  const equipamento = equipamentos.get(ordem.equipamentoId) || null;
  const cliente = equipamento ? clientes.get(equipamento.clienteId) || null : null;
  const tecnico = tecnicos.get(ordem.tecnicoId) || null;
  const options = [];

  if (cliente?.telefone) {
    options.push({ id: "cliente", label: `Cliente: ${cliente.nome} - ${cliente.telefone}`, phone: cliente.telefone });
  }
  if (tecnico?.telefone) {
    options.push({ id: "tecnico", label: `Tecnico: ${tecnico.nome} - ${tecnico.telefone}`, phone: tecnico.telefone });
  }
  options.push({ id: "manual", label: "Numero manual", phone: "" });

  return { ordem, cliente, tecnico, equipamento, options };
}

function buildWhatsappMessage(ordemId) {
  const { ordem, cliente, tecnico, equipamento } = getOrderContacts(ordemId);
  if (!ordem) return "";
  const equipamentoNome = equipamento ? [equipamento.tipo, equipamento.marca, equipamento.modelo].filter(Boolean).join(" / ") : ordem.equipamentoNome;
  const company = currentPrintCompany();
  const lines = [
    `Olá, segue a sua Ordem de Servico para acompanhamento.`,
    "",
    `${company.nomeFantasia || company.razaoSocial || COMPANY_INFO.nome}`,
    `OS: ${ordem.codigo}`,
    `Cliente: ${cliente?.nome || ordem.clienteNome || "-"}`,
    `Tecnico: ${tecnico?.nome || ordem.tecnicoNome || "-"}`,
    `Equipamento: ${equipamentoNome || "-"}`,
    `Status: ${ordem.status}`,
    `Entrada: ${formatDate(ordem.dataEntrada)}`,
    `Previsao: ${formatDate(ordem.previsao)}`,
    `Servico: ${currency.format(Number(ordem.valorTotal || 0))}`,
  ];

  if (ordem.descricaoPecas) {
    lines.push(`Pecas trocadas: ${ordem.descricaoPecas}`);
  }

  if (ordem.descricao) {
    lines.push(`Descricao: ${ordem.descricao}`);
  }

  lines.push("");
  lines.push("Vou encaminhar o PDF da ordem de servico em anexo.");
  lines.push("Qualquer duvida, fico a disposicao.");

  return lines.join("\n");
}

function toggleWhatsappManualPhone() {
  const isManual = els.whatsappContactSelect.value === "manual";
  els.whatsappCustomPhone.disabled = !isManual;
  els.whatsappCustomPhone.required = isManual;
}

function openWhatsappModal(ordemId) {
  const { ordem, options } = getOrderContacts(ordemId);
  if (!ordem) return;

  state.whatsappOrderId = ordemId;
  setOptions(els.whatsappContactSelect, options.map((item) => ({ id: item.id, label: item.label })), "Selecione o contato");
  els.whatsappContactSelect.value = options[0]?.id || "manual";
  els.whatsappMessage.value = buildWhatsappMessage(ordemId);
  toggleWhatsappManualPhone();
  els.whatsappModal.classList.remove("hidden");
}

function openPrintOrderModal(ordemId) {
  const ordem = getDetailedOrder(ordemId);
  if (!ordem) return;
  state.printOrderId = ordemId;
  els.printOrderForm.reset();
  fillForm(els.printOrderForm, getOrderPrintHeader(ordem));
  els.printOrderModal.classList.remove("hidden");
}

function printServiceOrder(id) {
  const ordem = getDetailedOrder(id);
  if (!ordem) return;

  const clientes = new Map(currentData().clientes.map((item) => [item.id, item]));
  const tecnicos = new Map(currentData().tecnicos.map((item) => [item.id, item]));
  const equipamentos = new Map(currentData().equipamentos.map((item) => [item.id, item]));
  const equipamento = equipamentos.get(ordem.equipamentoId) || {};
  const cliente = clientes.get(equipamento.clienteId) || {};
  const tecnico = tecnicos.get(ordem.tecnicoId) || {};
  const company = getOrderPrintHeader(ordem);
  const valorServico = Number(ordem.valorServico || 0);
  const valorPecaTecnico = Number(ordem.valorPecaTecnico || 0);
  const valorServicoImpresso = valorServico + valorPecaTecnico;
  const serviceDescription = [ordem.categoria, ordem.descricao].filter(Boolean).join(" | ") || "Servico tecnico";

  const printWindow = window.open("", "_blank", "width=1200,height=900");
  if (!printWindow) return;

  printWindow.document.write(`
    <html lang="pt-BR">
      <head>
        <meta charset="UTF-8">
        <title>Ordem de Servico ${escapeHtml(ordem.codigo)}</title>
        <style>
          :root {
            --ink: #1f1d1a;
            --muted: #645d52;
            --line: #d9cfbf;
            --brand: #1f4d45;
            --accent: #bf5b2c;
            --paper: #fffdf8;
          }
          * { box-sizing: border-box; }
          body {
            margin: 0;
            font-family: "Segoe UI", Arial, sans-serif;
            color: var(--ink);
            background: #efe6d6;
            padding: 14px;
          }
          .sheet {
            width: 210mm;
            margin: 0 auto;
            background: var(--paper);
            padding: 10mm 10mm 8mm;
            box-shadow: 0 18px 48px rgba(45, 35, 23, 0.15);
          }
          .header {
            display: grid;
            grid-template-columns: 1.4fr 0.8fr;
            gap: 12px;
            align-items: start;
            padding-bottom: 10px;
            border-bottom: 2px solid var(--brand);
          }
          .brand-block h1 {
            margin: 0 0 6px;
            font-size: 23px;
            letter-spacing: 0.02em;
          }
          .brand-block p,
          .meta-card p,
          .box p {
            margin: 3px 0;
            line-height: 1.25;
            font-size: 12.5px;
          }
          .muted {
            color: var(--muted);
            font-size: 11px;
          }
          .meta-card {
            border: 1px solid var(--line);
            border-radius: 14px;
            padding: 10px 12px;
            background: #faf6ee;
          }
          .meta-card strong {
            display: block;
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            color: var(--accent);
            margin-bottom: 8px;
          }
          .grid-two {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
            margin-top: 10px;
          }
          .box {
            border: 1px solid var(--line);
            border-radius: 14px;
            padding: 10px 12px;
            break-inside: avoid;
          }
          .box h2 {
            margin: 0 0 8px;
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            color: var(--brand);
          }
          .info-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 4px 10px;
          }
          .section-title {
            margin: 12px 0 6px;
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            color: var(--brand);
          }
          table {
            width: 100%;
            border-collapse: collapse;
            break-inside: avoid;
          }
          th, td {
            border: 1px solid var(--line);
            padding: 7px 8px;
            text-align: left;
            vertical-align: top;
            font-size: 12px;
          }
          th {
            background: #f6efe3;
            font-size: 10px;
            text-transform: uppercase;
            letter-spacing: 0.06em;
          }
          .totals {
            margin-top: 10px;
            margin-left: auto;
            width: 280px;
            border: 1px solid var(--line);
            border-radius: 14px;
            overflow: hidden;
            break-inside: avoid;
          }
          .total-line {
            display: flex;
            justify-content: space-between;
            padding: 8px 10px;
            border-bottom: 1px solid var(--line);
            font-size: 12px;
          }
          .total-line:last-child {
            border-bottom: 0;
            background: #f6efe3;
            font-weight: 700;
            font-size: 15px;
          }
          .notes {
            min-height: 52px;
            margin-top: 10px;
          }
          .signatures {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 18px;
            margin-top: 24px;
          }
          .signature {
            padding-top: 18px;
            border-top: 1px solid var(--ink);
            text-align: center;
            font-size: 12px;
          }
          @media print {
            @page {
              size: A4 portrait;
              margin: 7mm;
            }
            body {
              background: #fff;
              padding: 0;
            }
            .sheet {
              width: auto;
              box-shadow: none;
              margin: 0;
              padding: 0;
            }
          }
        </style>
      </head>
      <body>
        <div class="sheet">
          <header class="header">
            <div class="brand-block">
              <div class="muted">Ordem de servico</div>
              <h1>${escapeHtml(company.printNomeFantasia || company.printRazaoSocial || COMPANY_INFO.nome)}</h1>
              <p>${escapeHtml(company.printDocumento || COMPANY_INFO.documento)}</p>
              <p>${escapeHtml(company.printTelefone || COMPANY_INFO.telefone)} | ${escapeHtml(company.printEmail || COMPANY_INFO.email)}</p>
              <p>${escapeHtml([company.printEndereco || COMPANY_INFO.endereco, company.printCidade].filter(Boolean).join(" | "))}</p>
            </div>
            <div class="meta-card">
              <strong>Dados da OS</strong>
              <p><b>Numero:</b> ${escapeHtml(ordem.codigo)}</p>
              <p><b>Status:</b> ${escapeHtml(ordem.status)}</p>
              <p><b>Entrada:</b> ${escapeHtml(formatDate(ordem.dataEntrada))}</p>
              <p><b>Previsao:</b> ${escapeHtml(formatDate(ordem.previsao))}</p>
            </div>
          </header>

          <section class="grid-two">
            <div class="box">
              <h2>Dados do cliente</h2>
              <div class="info-grid">
                <p><b>Nome:</b> ${escapeHtml(cliente.nome || ordem.clienteNome || "-")}</p>
                <p><b>Telefone:</b> ${escapeHtml(cliente.telefone || "-")}</p>
                <p><b>Email:</b> ${escapeHtml(cliente.email || "-")}</p>
                <p><b>Documento:</b> ${escapeHtml(cliente.documento || "-")}</p>
                <p><b>Cidade:</b> ${escapeHtml(cliente.cidade || "-")}</p>
                <p><b>Endereco:</b> ${escapeHtml(cliente.endereco || "-")}</p>
              </div>
            </div>
            <div class="box">
              <h2>Dados do tecnico</h2>
              <div class="info-grid">
                <p><b>Nome:</b> ${escapeHtml(tecnico.nome || ordem.tecnicoNome || "-")}</p>
                <p><b>Telefone:</b> ${escapeHtml(tecnico.telefone || "-")}</p>
                <p><b>Especialidade:</b> ${escapeHtml(tecnico.especialidade || "-")}</p>
              </div>
            </div>
          </section>

          <section class="box" style="margin-top: 10px;">
            <h2>Equipamento</h2>
            <div class="info-grid">
              <p><b>Tipo:</b> ${escapeHtml(equipamento.tipo || "-")}</p>
              <p><b>Marca:</b> ${escapeHtml(equipamento.marca || "-")}</p>
              <p><b>Modelo:</b> ${escapeHtml(equipamento.modelo || "-")}</p>
              <p><b>Serie:</b> ${escapeHtml(equipamento.serie || "-")}</p>
            </div>
            <p><b>Defeito relatado:</b> ${escapeHtml(equipamento.defeito || "-")}</p>
          </section>

          <h2 class="section-title">Grid de servico</h2>
          <table>
            <thead>
              <tr>
                <th style="width: 18%;">Categoria</th>
                <th>Descricao</th>
                <th style="width: 18%;">Valor</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${escapeHtml(ordem.categoria || "-")}</td>
                <td>${escapeHtml(serviceDescription)}</td>
                <td>${escapeHtml(currency.format(valorServicoImpresso))}</td>
              </tr>
            </tbody>
          </table>

          <div class="totals">
            <div class="total-line"><span>Valor do servico</span><strong>${escapeHtml(currency.format(valorServicoImpresso))}</strong></div>
          </div>

          <section class="box notes">
            <h2>Observacoes</h2>
            <p>${escapeHtml(ordem.descricao || "Sem observacoes adicionais.")}</p>
          </section>

          <section class="signatures">
            <div class="signature">Assinatura do cliente</div>
            <div class="signature">Assinatura do tecnico</div>
          </section>
        </div>
      </body>
    </html>
  `);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

async function sendWhatsappOrder(event) {
  event.preventDefault();
  const ordemId = state.whatsappOrderId;
  const { options } = getOrderContacts(ordemId);
  const target = els.whatsappContactSelect.value;
  const selected = options.find((item) => item.id === target);
  const rawPhone = target === "manual" ? els.whatsappCustomPhone.value : selected?.phone;
  const phone = sanitizePhoneNumber(rawPhone);
  if (!phone) {
    alert("Informe um numero de telefone valido.");
    return;
  }
  const message = els.whatsappMessage.value.trim();
  const whatsappUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  window.open(whatsappUrl, "_blank", "noopener");
  closeWhatsappModal();
}

async function savePrintHeaderAndPrint(event) {
  event.preventDefault();
  const ordemId = state.printOrderId;
  if (!ordemId) return;
  const record = findRecord("ordens", ordemId);
  if (!record) return;
  const payload = { ...record, ...formToObject(els.printOrderForm) };
  await api.update("ordens", ordemId, payload);
  await loadSnapshot();
  closePrintOrderModal();
  printServiceOrder(ordemId);
}

function renderFinanceiro() {
  const data = currentData();
  const receber = state.snapshot?.contasReceber || [];
  const repasses = state.snapshot?.repasses || [];
  document.querySelector("#receber-table").innerHTML = receber.map((item) => `<tr><td>${escapeHtml(item.tipo)}</td><td>${escapeHtml(item.referencia)}</td><td>${escapeHtml(formatDate(item.data))}</td><td>${escapeHtml(currency.format(item.valor))}</td><td>${statusBadge(item.status)}</td></tr>`).join("") || emptyRow("Sem contas a receber.", 5);
  document.querySelector("#repasse-table").innerHTML = repasses.map((item) => `<tr><td>${escapeHtml(item.tecnico)}</td><td>${escapeHtml(item.os)}</td><td>${escapeHtml(item.percentual.toFixed(2))}%</td><td>${escapeHtml(currency.format(item.valor))}</td><td>${statusBadge(item.status)}</td></tr>`).join("") || emptyRow("Sem repasses calculados.", 5);
  document.querySelector("#pagar-table").innerHTML = data.contasPagar.map((item) => `<tr><td>${escapeHtml(item.descricao)}</td><td>${escapeHtml(item.categoria || "-")}</td><td>${escapeHtml(formatDate(item.vencimento))}</td><td>${escapeHtml(currency.format(Number(item.valor)))}</td><td>${statusBadge(item.status)}</td><td>${rowActions("contas-pagar", item.id)}</td></tr>`).join("") || emptyRow("Sem despesas lancadas.", 6);

  const kpis = currentDashboard().kpis;
  document.querySelector("#finance-summary").innerHTML = `
    <div class="summary-card"><span>Contas a receber</span><strong>${currency.format(kpis.receitaPrevista)}</strong></div>
    <div class="summary-card"><span>Contas a pagar</span><strong>${currency.format(currentDashboard().circulos[1]?.valor || 0)}</strong></div>
    <div class="summary-card"><span>Imposto previsto</span><strong>${currency.format(kpis.impostoEstimado)}</strong></div>
    <div class="summary-card"><span>Repasses tecnicos</span><strong>${currency.format(kpis.repasseTotal)}</strong></div>
    <div class="summary-card"><span>Saldo projetado</span><strong>${currency.format(kpis.saldoOperacional)}</strong></div>
  `;
}

function renderRepasses() {
  const repasses = getFilteredRepasses();
  document.querySelector("#repasses-table").innerHTML = repasses.map((item) => `
    <tr>
      <td>${escapeHtml(item.tecnicoNome)}</td>
      <td>${escapeHtml(item.ordemCodigo || "-")}</td>
      <td>${escapeHtml(currency.format(Number(item.valor)))}</td>
      <td>${statusSelect("repasses", item.id, item.status, REPASSE_STATUS_OPTIONS)}</td>
      <td>${escapeHtml(formatDate(item.ultimoRepasseEm))}</td>
      <td>${escapeHtml(formatDate(item.vencimento))}</td>
      <td>${escapeHtml(item.observacao || "-")}</td>
      <td>${rowActions("repasses", item.id)}</td>
    </tr>
  `).join("") || emptyRow("Nenhum repasse encontrado.", 8);
}

function getFilteredRepasses() {
  const tecnicoId = els.repasseFilterTecnico.value;
  const dataInicio = els.repasseFilterDataInicio.value;
  const dataFim = els.repasseFilterDataFim.value;
  const status = els.repasseFilterStatus.value;
  return (state.snapshot?.repassesDetalhados || []).filter((item) => {
    if (tecnicoId && item.tecnicoId !== tecnicoId) return false;
    const dataReferencia = item.ultimoRepasseEm || item.vencimento || "";
    if (dataInicio && dataReferencia && dataReferencia < dataInicio) return false;
    if (dataFim && dataReferencia && dataReferencia > dataFim) return false;
    if ((dataInicio || dataFim) && !dataReferencia) return false;
    if (status && item.status !== status) return false;
    return true;
  });
}

function printRepasseReport() {
  const repasses = getFilteredRepasses();
  const tecnico = els.repasseFilterTecnico.options[els.repasseFilterTecnico.selectedIndex]?.textContent || "Todos os tecnicos";
  const periodo = `${els.repasseFilterDataInicio.value || "-"} ate ${els.repasseFilterDataFim.value || "-"}`;
  const status = els.repasseFilterStatus.value || "Todos os status";
  const total = repasses.reduce((sum, item) => sum + Number(item.valor || 0), 0);

  const printWindow = window.open("", "_blank", "width=1100,height=800");
  if (!printWindow) return;

  printWindow.document.write(`
    <html>
      <head>
        <title>Relatorio de Repasses</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 24px; color: #222; }
          h1 { margin-bottom: 8px; }
          .meta { margin-bottom: 18px; color: #555; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #ddd; padding: 10px; text-align: left; }
          th { background: #f3f3f3; }
          .total { margin-top: 16px; font-size: 18px; font-weight: 700; }
        </style>
      </head>
      <body>
        <h1>Relatorio de Repasses</h1>
        <div class="meta">Tecnico: ${escapeHtml(tecnico)}</div>
        <div class="meta">Periodo: ${escapeHtml(periodo)}</div>
        <div class="meta">Status: ${escapeHtml(status)}</div>
        <table>
          <thead>
            <tr>
              <th>Tecnico</th>
              <th>OS</th>
              <th>Valor</th>
              <th>Status</th>
              <th>Ultimo repasse</th>
              <th>Vencimento</th>
              <th>Observacao</th>
            </tr>
          </thead>
          <tbody>
            ${repasses.map((item) => `
              <tr>
                <td>${escapeHtml(item.tecnicoNome)}</td>
                <td>${escapeHtml(item.ordemCodigo || "-")}</td>
                <td>${escapeHtml(currency.format(Number(item.valor)))}</td>
                <td>${escapeHtml(item.status)}</td>
                <td>${escapeHtml(formatDate(item.ultimoRepasseEm))}</td>
                <td>${escapeHtml(formatDate(item.vencimento))}</td>
                <td>${escapeHtml(item.observacao || "-")}</td>
              </tr>
            `).join("") || `<tr><td colspan="7">Nenhum repasse encontrado.</td></tr>`}
          </tbody>
        </table>
        <div class="total">Total filtrado: ${currency.format(total)}</div>
      </body>
    </html>
  `);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

function renderUsuarios() {
  const rows = currentData().usuarios.map((usuario) => {
    const scope = usuario.rota ? `Rota: ${usuario.rota}` : usuario.cidade ? `Cidade: ${usuario.cidade}` : "Sem restricao";
    return `<tr><td>${escapeHtml(usuario.nome)}</td><td>${escapeHtml(usuario.username)}</td><td>${escapeHtml(usuario.role)}</td><td>${escapeHtml(scope)}</td><td>${statusBadge(usuario.ativo ? "Ativo" : "Inativo")}</td><td>${rowActions("usuarios", usuario.id)}</td></tr>`;
  }).join("");
  document.querySelector("#usuarios-table").innerHTML = rows || emptyRow("Nenhum usuario cadastrado.", 6);
}

function renderStatusDonut() {
  const chart = document.querySelector("#status-donut");
  const legend = document.querySelector("#status-legend");
  const colors = ["#bf5b2c", "#e1a948", "#8d2337", "#1f4d45", "#5f8f5f"];
  const counts = getFilteredDashboard().statusCounts;
  const total = counts.reduce((sum, item) => sum + item.total, 0) || 1;
  let offset = 25;
  chart.innerHTML = `<circle cx="21" cy="21" r="15.915" fill="transparent" stroke="rgba(31,77,69,0.1)" stroke-width="6"></circle>`;
  counts.forEach((item, index) => {
    const value = (item.total / total) * 100;
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", "21");
    circle.setAttribute("cy", "21");
    circle.setAttribute("r", "15.915");
    circle.setAttribute("fill", "transparent");
    circle.setAttribute("stroke", colors[index % colors.length]);
    circle.setAttribute("stroke-width", "6");
    circle.setAttribute("stroke-dasharray", `${value} ${100 - value}`);
    circle.setAttribute("stroke-dashoffset", `${offset}`);
    chart.append(circle);
    offset -= value;
  });
  chart.innerHTML += `<text x="21" y="20" text-anchor="middle" font-size="4.2" fill="#1f1d1a">${getFilteredDashboard().kpis.ordens}</text><text x="21" y="25" text-anchor="middle" font-size="2.4" fill="#6f675b">ordens</text>`;
  legend.innerHTML = counts.length ? counts.map((item, index) => `<div class="legend-item"><span class="legend-swatch" style="background:${colors[index % colors.length]}"></span><span>${escapeHtml(item.status)} (${escapeHtml(item.total)})</span></div>`).join("") : "<p>Nenhuma ordem cadastrada.</p>";
}

function renderCategoryBars() {
  const container = document.querySelector("#category-bars");
  const entries = getFilteredDashboard().receitaPorCategoria;
  const max = Math.max(...entries.map((item) => item.valor), 1);
  container.innerHTML = entries.length ? entries.map((item) => `<div class="bar-row"><div><strong>${escapeHtml(item.categoria)}</strong> <span>${escapeHtml(currency.format(item.valor))}</span></div><div class="bar-track"><div class="bar-fill" style="width:${(item.valor / max) * 100}%"></div></div></div>`).join("") : "<p>Nenhuma categoria com receita ainda.</p>";
}

function renderRevenueLine() {
  const svg = document.querySelector("#revenue-line");
  const values = getFilteredDashboard().fluxoMensal;
  const max = Math.max(...values.map((item) => item.valor), 1);
  const points = values.map((item, index) => `${35 + index * 66},${180 - (item.valor / max) * 130}`).join(" ");
  svg.innerHTML = `
    <line x1="30" y1="180" x2="380" y2="180" stroke="rgba(31,77,69,0.2)" />
    <line x1="30" y1="40" x2="30" y2="180" stroke="rgba(31,77,69,0.2)" />
    <polyline fill="none" stroke="#bf5b2c" stroke-width="4" points="${points}" />
    ${values.map((item, index) => {
      const x = 35 + index * 66;
      const y = 180 - (item.valor / max) * 130;
      return `<circle cx="${x}" cy="${y}" r="5" fill="#1f4d45"></circle><text x="${x}" y="205" text-anchor="middle" font-size="12" fill="#6f675b">${escapeHtml(item.label)}</text><text x="${x}" y="${y - 12}" text-anchor="middle" font-size="11" fill="#1f1d1a">${escapeHtml(Math.round(item.valor))}</text>`;
    }).join("")}
  `;
}

function renderRadials() {
  const container = document.querySelector("#radial-metrics");
  const items = getFilteredDashboard().circulos;
  const max = Math.max(...items.map((item) => item.valor), 1);
  const colors = ["#1f4d45", "#bf5b2c", "#8d2337"];
  container.innerHTML = items.map((item, index) => {
    const pct = Math.min((item.valor / max) * 100, 100);
    return `<div class="radial-card"><svg viewBox="0 0 42 42" class="radial-meter"><circle cx="21" cy="21" r="15.915" fill="transparent" stroke="rgba(31,77,69,0.12)" stroke-width="4"></circle><circle cx="21" cy="21" r="15.915" fill="transparent" stroke="${colors[index]}" stroke-width="4" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="25"></circle><text x="21" y="22" text-anchor="middle" font-size="6">${escapeHtml(Math.round(pct))}%</text></svg><strong>${escapeHtml(item.label)}</strong><span>${escapeHtml(currency.format(item.valor))}</span></div>`;
  }).join("");
}

function refreshSelects() {
  const data = currentData();
  setOptions(els.equipamentoCliente, data.clientes.map((item) => ({ id: item.id, label: item.nome })), "Selecione o cliente");
  populateOrderEquipmentOptions();
  const tecnicosAtivos = data.tecnicos.filter((item) => item.ativo !== false);
  setOptions(els.ordemTecnico, tecnicosAtivos.map((item) => ({ id: item.id, label: item.nome })), "Selecione o tecnico");
  setOptions(els.repasseTecnico, tecnicosAtivos.map((item) => ({ id: item.id, label: item.nome })), "Selecione o tecnico");
  setOptions(els.repasseFilterTecnico, tecnicosAtivos.map((item) => ({ id: item.id, label: item.nome })), "Todos os tecnicos");
}

function renderDashboard() {
  const kpis = getFilteredDashboard().kpis;
  document.querySelector("#kpi-grid").innerHTML = `
    <article class="kpi-card"><span>Ordens de servico</span><strong>${kpis.ordens}</strong><p>${kpis.concluidas} concluidas</p></article>
    <article class="kpi-card"><span>Receita prevista</span><strong>${currency.format(kpis.receitaPrevista)}</strong><p>Servicos + pecas</p></article>
    <article class="kpi-card"><span>Imposto previsto</span><strong>${currency.format(kpis.impostoEstimado)}</strong><p>${kpis.aliquotaImposto.toFixed(2)}% sobre a receita prevista</p></article>
    <article class="kpi-card"><span>Repasse acumulado</span><strong>${currency.format(kpis.repasseTotal)}</strong><p>Percentuais tecnicos</p></article>
    <article class="kpi-card"><span>Custos de produtos empresa</span><strong>${currency.format(kpis.custoProdutosEmpresa)}</strong><p>Soma do custo peca empresa</p></article>
    <article class="kpi-card kpi-net"><span>Receita liquida</span><strong>${currency.format(kpis.receitaLiquida)}</strong><p>Prevista - imposto - repasses - contas a pagar - custo produto empresa</p></article>
  `;
  document.querySelector("#hero-month-revenue").textContent = currency.format(kpis.faturamentoConcluido);
  document.querySelector("#sidebar-open-orders").textContent = `${kpis.ordens - kpis.concluidas} ordens abertas`;
  document.querySelector("#sidebar-finance-balance").textContent = `Saldo operacional ${currency.format(kpis.saldoOperacional)}`;
  renderStatusDonut();
  renderCategoryBars();
  renderRevenueLine();
  renderRadials();
}

function renderAll() {
  syncSessionUI();
  refreshSelects();
  renderEmpresa();
  renderClientes();
  renderTecnicos();
  renderEquipamentos();
  renderOrdens();
  renderFinanceiro();
  renderNotasEntrada();
  renderRepasses();
  renderUsuarios();
  renderDashboard();
}

function startEdit(resource, id) {
  const record = findRecord(resource, id);
  if (!record) return;
  const forms = { empresa: els.empresaForm, clientes: els.clienteForm, tecnicos: els.tecnicoForm, equipamentos: els.equipamentoForm, ordens: els.ordemForm, "contas-pagar": els.pagarForm, "notas-entrada": els.notaForm, repasses: els.repasseForm, usuarios: els.usuarioForm };
  state.editing[resource] = id;
  fillForm(forms[resource], record);
  if (resource === "usuarios") forms[resource].elements.namedItem("senha").value = "";
  if (resource === "repasses") openRepasseModal();
  setSubmitLabel(forms[resource], true);
}

async function deleteRecordAction(resource, id) {
  if (!window.confirm("Excluir este registro?")) return;
  await api.remove(resource, id);
  await loadSnapshot();
}

async function updateGridStatus(resource, id, status) {
  const record = findRecord(resource, id);
  if (!record) return;
  const payload = { ...record, status };
  if (resource === "repasses" && status === "Repasse pago" && !record.ultimoRepasseEm) {
    payload.ultimoRepasseEm = new Date().toISOString().slice(0, 10);
  }
  await api.update(resource, id, payload);
  await loadSnapshot();
}

async function saveResource(resource, form, payload) {
  const editingId = state.editing[resource];
  if (editingId) {
    await api.update(resource, editingId, payload);
  } else {
    await api.create(resource, payload);
  }
  resetEditing(resource, form);
  await loadSnapshot();
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.includes(",") ? result.split(",").pop() : result);
    };
    reader.onerror = () => reject(new Error("Nao foi possivel ler o arquivo."));
    reader.readAsDataURL(file);
  });
}

function fileToText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Nao foi possivel ler o arquivo."));
    reader.readAsText(file);
  });
}

async function importNotaFile() {
  const file = els.notaImportFile.files?.[0];
  if (!file) {
    alert("Selecione um arquivo XML ou PDF.");
    return;
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  let payload;
  if (extension === "xml") {
    payload = { tipoArquivo: "xml", arquivoNome: file.name, conteudo: await fileToText(file) };
  } else if (extension === "pdf") {
    payload = { tipoArquivo: "pdf", arquivoNome: file.name, base64: await fileToBase64(file) };
  } else {
    alert("Use um arquivo XML ou PDF.");
    return;
  }

  const imported = await api.importNota(payload);
  state.editing["notas-entrada"] = null;
  els.notaForm.reset();
  fillForm(els.notaForm, imported);
  setSubmitLabel(els.notaForm, false);
}

function bindNavigation() {
  els.navLinks.forEach((button) => {
    button.addEventListener("click", () => {
      if (button.classList.contains("hidden")) return;
      activateSection(button.dataset.section);
    });
  });
}

function bindForms() {
  els.loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    els.loginError.textContent = "";
    try {
      const session = await api.login(formToObject(els.loginForm));
      api.token = session.token;
      state.user = session.user;
      showApp();
      await loadSnapshot();
      startSnapshotPolling();
      startRealtimeEvents();
    } catch (error) {
      els.loginError.textContent = error.message;
    }
  });

  els.logoutButton.addEventListener("click", async () => {
    try { await api.logout(); } catch {}
    stopRealtimeEvents();
    stopSnapshotPolling();
    api.token = "";
    state.user = null;
    state.snapshot = null;
    showLogin();
  });

  els.empresaForm.addEventListener("submit", async (event) => { event.preventDefault(); await saveResource("empresa", els.empresaForm, formToObject(els.empresaForm)); });
  els.clienteForm.addEventListener("submit", async (event) => { event.preventDefault(); await saveResource("clientes", els.clienteForm, formToObject(els.clienteForm)); });
  els.tecnicoForm.addEventListener("submit", async (event) => { event.preventDefault(); await saveResource("tecnicos", els.tecnicoForm, formToObject(els.tecnicoForm)); });
  els.equipamentoForm.addEventListener("submit", async (event) => { event.preventDefault(); await saveResource("equipamentos", els.equipamentoForm, formToObject(els.equipamentoForm)); });
  els.ordemForm.addEventListener("submit", async (event) => { event.preventDefault(); await saveResource("ordens", els.ordemForm, formToObject(els.ordemForm)); });
  els.pagarForm.addEventListener("submit", async (event) => { event.preventDefault(); await saveResource("contas-pagar", els.pagarForm, formToObject(els.pagarForm)); });
  els.notaForm.addEventListener("submit", async (event) => { event.preventDefault(); await saveResource("notas-entrada", els.notaForm, formToObject(els.notaForm)); });
  els.repasseForm.addEventListener("submit", async (event) => { event.preventDefault(); await saveResource("repasses", els.repasseForm, formToObject(els.repasseForm)); });
  els.usuarioForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = formToObject(els.usuarioForm);
    if (!state.editing.usuarios && !payload.senha) {
      alert("Informe uma senha para criar o usuario.");
      return;
    }
    if (!payload.senha) delete payload.senha;
    await saveResource("usuarios", els.usuarioForm, payload);
  });
  els.clienteSearch.addEventListener("input", renderClientes);
  els.dashboardFilterInicio.addEventListener("change", renderDashboard);
  els.dashboardFilterFim.addEventListener("change", renderDashboard);
  els.ordemFilterCliente.addEventListener("input", renderOrdens);
  els.ordemFilterEquipamento.addEventListener("input", renderOrdens);
  els.ordemFormFilterCliente.addEventListener("input", populateOrderEquipmentOptions);
  els.ordemFormFilterEquipamento.addEventListener("input", populateOrderEquipmentOptions);
  els.openRepasseModal.addEventListener("click", openRepasseModal);
  els.closeRepasseModal.addEventListener("click", closeRepasseModal);
  els.closeWhatsappModal.addEventListener("click", closeWhatsappModal);
  els.closePrintOrderModal.addEventListener("click", closePrintOrderModal);
  els.closeDueOrderAlertModal.addEventListener("click", closeDueOrderAlertModal);
  els.dueOrderAlertOpenOrders.addEventListener("click", () => {
    activateSection("ordens");
    closeDueOrderAlertModal();
  });
  els.closeAdminOrderAlertModal.addEventListener("click", closeAdminOrderAlertModal);
  els.adminOrderAlertOpenOrders.addEventListener("click", () => {
    activateSection("ordens");
    closeAdminOrderAlertModal();
  });
  els.generateWhatsappPdf.addEventListener("click", () => {
    if (!state.whatsappOrderId) return;
    openPrintOrderModal(state.whatsappOrderId);
  });
  els.printRepasseReport.addEventListener("click", printRepasseReport);
  els.repasseModal.addEventListener("click", (event) => {
    if (event.target === els.repasseModal) closeRepasseModal();
  });
  els.whatsappModal.addEventListener("click", (event) => {
    if (event.target === els.whatsappModal) closeWhatsappModal();
  });
  els.printOrderModal.addEventListener("click", (event) => {
    if (event.target === els.printOrderModal) closePrintOrderModal();
  });
  els.dueOrderAlertModal.addEventListener("click", (event) => {
    if (event.target === els.dueOrderAlertModal) closeDueOrderAlertModal();
  });
  els.adminOrderAlertModal.addEventListener("click", (event) => {
    if (event.target === els.adminOrderAlertModal) closeAdminOrderAlertModal();
  });
  els.whatsappContactSelect.addEventListener("change", toggleWhatsappManualPhone);
  els.whatsappForm.addEventListener("submit", sendWhatsappOrder);
  els.printOrderForm.addEventListener("submit", savePrintHeaderAndPrint);
  els.notaImportButton.addEventListener("click", importNotaFile);
  els.notaImportClear.addEventListener("click", () => {
    state.editing["notas-entrada"] = null;
    els.notaImportFile.value = "";
    resetEditing("notas-entrada", els.notaForm);
  });
  els.repasseFilterTecnico.addEventListener("change", renderRepasses);
  els.repasseFilterDataInicio.addEventListener("input", renderRepasses);
  els.repasseFilterDataFim.addEventListener("input", renderRepasses);
  els.repasseFilterStatus.addEventListener("change", renderRepasses);
}

function bindTableActions() {
  document.body.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const { action, resource, id } = button.dataset;
    if (action === "print" && resource === "ordens") return openPrintOrderModal(id);
    if (action === "whatsapp" && resource === "ordens") return openWhatsappModal(id);
    if (action === "edit") startEdit(resource, id);
    if (action === "delete") await deleteRecordAction(resource, id);
  });

  document.body.addEventListener("change", async (event) => {
    const select = event.target.closest("select[data-action='status-change']");
    if (!select) return;
    const { resource, id } = select.dataset;
    await updateGridStatus(resource, id, select.value);
  });
}

async function boot() {
  bindNavigation();
  bindForms();
  bindTableActions();
  if (!api.token) return showLogin();
  try {
    const me = await api.me();
    state.user = me.user;
    showApp();
    await loadSnapshot();
    startSnapshotPolling();
    startRealtimeEvents();
  } catch {
    showLogin();
  }
}

boot();
