const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const zlib = require("node:zlib");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
require("./src/load-env");
const {
  initDatabase,
  getDashboardSnapshotForUser,
  listRecords,
  createRecord,
  updateRecord,
  deleteRecord,
  syncRepasseForOrder,
  authenticateUser,
  getSessionUser,
  deleteSession,
  hasPermission,
  hashPassword,
  getDashboardSnapshot,
  applyUserScopeToSnapshot,
  clientMatchesUserScope,
  userScopeMode,
} = require("./src/database");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || (process.env.VERCEL ? "0.0.0.0" : "127.0.0.1");
const PUBLIC_DIR = path.join(__dirname, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
};

const collectionMap = {
  "/api/empresa": "empresa",
  "/api/clientes": "clientes",
  "/api/tecnicos": "tecnicos",
  "/api/equipamentos": "equipamentos",
  "/api/ordens": "ordens",
  "/api/contas-pagar": "contasPagar",
  "/api/notas-entrada": "notasEntrada",
  "/api/repasses": "repasses",
  "/api/usuarios": "usuarios",
};

const realtimeClients = new Set();

class BadRequestError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  });
  response.end(JSON.stringify(payload));
}

function sendEmpty(response, statusCode = 204) {
  response.writeHead(statusCode, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  });
  response.end();
}

function sendSseEvent(response, event, payload) {
  response.write(`event: ${event}\n`);
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function broadcastRealtimeEvent(event, payload) {
  for (const client of realtimeClients) {
    try {
      sendSseEvent(client, event, payload);
    } catch {}
  }
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf-8"));
  } catch {
    throw new BadRequestError("JSON invalido.");
  }
}

function getIdFromPath(urlPath) {
  const parts = urlPath.split("/").filter(Boolean);
  return parts[2] || null;
}

function getTokenFromRequest(request) {
  const header = request.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim();
}

async function requireAuth(request, response, url = null) {
  const token = getTokenFromRequest(request) || url?.searchParams.get("token") || null;
  const user = await getSessionUser(token);
  if (!user) {
    sendJson(response, 401, { error: "Sessao invalida ou expirada." });
    return null;
  }
  return { token, user };
}

function requirePermission(response, user, resourceKey, action) {
  if (hasPermission(user.role, resourceKey, action)) return true;
  sendJson(response, 403, { error: "Voce nao tem permissao para esta operacao." });
  return false;
}

function parseDecimal(value, fallback = 0) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  const raw = String(value).trim().replace(/\s+/g, "").replace(/^R\$/i, "");
  const lastComma = raw.lastIndexOf(",");
  const lastDot = raw.lastIndexOf(".");
  let normalized = raw;

  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      normalized = raw.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = raw.replace(/,/g, "");
    }
  } else if (lastComma >= 0) {
    normalized = raw.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = raw.replace(/,/g, "");
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function execFileAsync(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) return reject(new Error(stderr || error.message));
      resolve(stdout);
    });
  });
}

function stripXmlNamespace(tag) {
  return tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeXmlEntities(value = "") {
  return String(value)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractXmlTag(source, tag) {
  const regex = new RegExp(`<(?:\\w+:)?${stripXmlNamespace(tag)}(?:\\b[^>]*)?>([\\s\\S]*?)<\\/(?:\\w+:)?${stripXmlNamespace(tag)}>`, "i");
  const match = source.match(regex);
  return match ? decodeXmlEntities(match[1].trim()) : "";
}

function extractXmlBlock(source, tag) {
  const regex = new RegExp(`<(?:\\w+:)?${stripXmlNamespace(tag)}(?:\\b[^>]*)?>([\\s\\S]*?)<\\/(?:\\w+:)?${stripXmlNamespace(tag)}>`, "i");
  const match = source.match(regex);
  return match ? match[1] : "";
}

function extractAllXmlBlocks(source, tag) {
  const regex = new RegExp(`<(?:\\w+:)?${stripXmlNamespace(tag)}(?:\\b[^>]*)?>([\\s\\S]*?)<\\/(?:\\w+:)?${stripXmlNamespace(tag)}>`, "gi");
  return [...source.matchAll(regex)].map((match) => match[1]);
}

function normalizeDateString(value) {
  if (!value) return "";
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function normalizePtBrDateToIso(value) {
  const match = String(value || "").match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (!match) return "";
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function parseBrazilianMoney(value) {
  return parseDecimal(String(value || "").replace(/\./g, "").replace(",", "."));
}

function parseAdditionalInfo(info = "") {
  return {
    placa: (info.match(/PLACA:\s*([A-Z0-9-]+)/i) || [])[1] || "",
    chassi: (info.match(/CHASSI\s*([A-Z0-9]+)/i) || info.match(/CHASSI:\s*([A-Z0-9]+)/i) || [])[1] || "",
  };
}

function parseNfeXml(content, arquivoNome = "") {
  const emitBlock = extractXmlBlock(content, "emit");
  const destBlock = extractXmlBlock(content, "dest");
  const prodBlock = extractXmlBlock(extractAllXmlBlocks(content, "det")[0] || "", "prod");
  const infoBlock = extractXmlBlock(content, "infAdic");
  const infCpl = extractXmlTag(infoBlock, "infCpl");
  const infNFeId = ((content.match(/<(?:\w+:)?infNFe\b[^>]*\bId="([^"]+)"/i) || [])[1] || "").replace(/^NFe/i, "");
  const chaveAcesso = extractXmlTag(content, "chNFe") || infNFeId;
  const extras = parseAdditionalInfo(infCpl);

  return {
    origemLeitura: "XML",
    arquivoNome,
    chaveAcesso,
    numeroNota: extractXmlTag(content, "nNF"),
    serie: extractXmlTag(content, "serie"),
    protocolo: extractXmlTag(content, "nProt"),
    dataEmissao: normalizeDateString(extractXmlTag(content, "dhEmi")),
    dataEntrada: normalizeDateString(extractXmlTag(content, "dhSaiEnt")) || normalizeDateString(extractXmlTag(content, "dhEmi")),
    naturezaOperacao: extractXmlTag(content, "natOp"),
    emitenteNome: extractXmlTag(emitBlock, "xNome"),
    emitenteDocumento: extractXmlTag(emitBlock, "CNPJ") || extractXmlTag(emitBlock, "CPF"),
    destinatarioNome: extractXmlTag(destBlock, "xNome"),
    destinatarioDocumento: extractXmlTag(destBlock, "CNPJ") || extractXmlTag(destBlock, "CPF"),
    produtoCodigo: extractXmlTag(prodBlock, "cProd"),
    produtoDescricao: extractXmlTag(prodBlock, "xProd"),
    cfop: extractXmlTag(prodBlock, "CFOP"),
    ncm: extractXmlTag(prodBlock, "NCM"),
    quantidade: parseDecimal(extractXmlTag(prodBlock, "qCom")),
    unidade: extractXmlTag(prodBlock, "uCom"),
    valorUnitario: parseDecimal(extractXmlTag(prodBlock, "vUnCom")),
    valorProduto: parseDecimal(extractXmlTag(prodBlock, "vProd")),
    valorNota: parseDecimal(extractXmlTag(content, "vNF")),
    placa: extras.placa,
    chassi: extras.chassi,
    observacao: infCpl,
  };
}

function extractPdfPlainText(buffer) {
  const rawText = buffer.toString("latin1");
  const printable = [...rawText.matchAll(/[A-Z0-9][A-Z0-9\s\/\-\.,:]{5,}/gi)].map((item) => item[0].trim());
  const matches = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let streamMatch;

  while ((streamMatch = streamRegex.exec(rawText))) {
    const chunk = Buffer.from(streamMatch[1], "latin1");
    let output = null;
    try {
      output = zlib.inflateSync(chunk).toString("latin1");
    } catch {
      continue;
    }
    matches.push(...[...output.matchAll(/[A-Z0-9][A-Z0-9\s\/\-\.,:]{5,}/gi)].map((item) => item[0].trim()));
  }

  return [...new Set([...printable, ...matches])].join("\n");
}

function parseDanfeText(text, arquivoNome = "") {
  const clean = String(text || "").replace(/\u000c/g, "\n");
  const lines = clean.split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const joined = lines.join("\n");
  const chaveMatch = joined.match(/(?:CHAVE DE ACESSO\s+)?((?:\d{4}\s*){11})/i);
  const numeroMatch = joined.match(/N[º°°\uFFFD:\s]*([0-9.]{3,})/i);
  const serieMatch = joined.match(/S[ÉE\uFFFD]RIE\s*:?\s*([0-9]+)/i);
  const protocoloMatch = joined.match(/(\d{15})\s*-\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2})/i);
  const valorNotaMatch = joined.match(/VALOR TOTAL DA NOTA\s+R?\$?\s*([\d.,]+)/i) || joined.match(/VALOR NOTA\s+R?\$?\s*([\d.,]+)/i);
  const emitente = lines.find((line) => /LJ SISTEMAS|LTDA|EIRELI|ME\b/i.test(line)) || "";
  const destinatarioIndex = lines.findIndex((line) => /DESTINAT[ÁA\uFFFD]RIO/i.test(line));
  const destinatario = destinatarioIndex >= 0 ? (lines[destinatarioIndex + 1] || "") : ((joined.match(/ROGERIO PAULO MARCANTONIO/i) || [])[0] || "");
  const produtoMatch = joined.match(/(\d{6})\s+([A-Z0-9\/\-\s]+?)\s+(\d{8})\s+\d+\s+\d+\s+(\d{4})\s+([A-Z]{2})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)/i);
  const placaMatch = joined.match(/PLACA(?: DO VE[ÍI\uFFFD]C)?[:\s]+([A-Z0-9-]+)/i);
  const chassiMatch = joined.match(/CHASSI[:\s]+([A-Z0-9]+)/i);
  const cpfCnpjList = [...joined.matchAll(/\b\d{2,3}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b|\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g)].map((match) => match[0]);
  const emitenteDocumento = cpfCnpjList[0] || "";
  const destinatarioDocumento = cpfCnpjList[1] || "";
  const dataEmissao = normalizePtBrDateToIso((joined.match(/DATA DA EMISS[ÃA\uFFFD]O\s+(\d{2}\/\d{2}\/\d{4})/i) || [])[1] || "");
  const dataEntrada = normalizePtBrDateToIso((joined.match(/DATA DE SA[ÍI\uFFFD]DA\/ENTRADA\s+(\d{2}\/\d{2}\/\d{4})/i) || [])[1] || "") || dataEmissao;
  const naturezaOperacao = (() => {
    const idx = lines.findIndex((line) => /NATUREZA DA OPERA/i.test(line));
    return idx >= 0 ? (lines[idx + 1] || "") : "";
  })();
  const observacao = (() => {
    const idx = lines.findIndex((line) => /INFORMA[ÇC\uFFFD]ES COMPLEMENTARES/i.test(line));
    return idx >= 0 ? lines.slice(idx + 1).join(" ").slice(0, 4000) : joined.slice(0, 4000);
  })();

  return {
    origemLeitura: "PDF",
    arquivoNome,
    chaveAcesso: chaveMatch ? chaveMatch[1].replace(/\s+/g, "") : "",
    numeroNota: numeroMatch ? numeroMatch[1].replace(/\./g, "") : "",
    serie: serieMatch ? serieMatch[1] : "",
    protocolo: protocoloMatch ? protocoloMatch[1] : "",
    dataEmissao,
    dataEntrada,
    naturezaOperacao,
    emitenteNome: emitente,
    emitenteDocumento,
    destinatarioNome: destinatario,
    destinatarioDocumento,
    produtoCodigo: produtoMatch ? produtoMatch[1] : "",
    produtoDescricao: produtoMatch ? produtoMatch[2].trim() : "",
    cfop: produtoMatch ? produtoMatch[4] : "",
    ncm: produtoMatch ? produtoMatch[3] : "",
    quantidade: produtoMatch ? parseBrazilianMoney(produtoMatch[6]) : 0,
    unidade: produtoMatch ? produtoMatch[5] : "",
    valorUnitario: produtoMatch ? parseBrazilianMoney(produtoMatch[7]) : 0,
    valorProduto: produtoMatch ? parseBrazilianMoney(produtoMatch[8]) : 0,
    valorNota: valorNotaMatch ? parseBrazilianMoney(valorNotaMatch[1]) : 0,
    placa: placaMatch ? placaMatch[1] : "",
    chassi: chassiMatch ? chassiMatch[1] : "",
    observacao,
  };
}

function parseDanfeTextV2(text, arquivoNome = "") {
  const clean = String(text || "").replace(/\u000c/g, "\n");
  const lines = clean.split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const joined = lines.join("\n");
  const fileBase = path.basename(arquivoNome, path.extname(arquivoNome));
  const numeroByFile = (fileBase.match(/(\d{3,})/) || [])[1] || "";
  const productLineIndex = lines.findIndex((line) => /^\d{6}\s+/.test(line));
  const productLine = productLineIndex >= 0
    ? [lines[productLineIndex], lines[productLineIndex + 1] && !/^(DADOS|INFORMA|RESERVADO|COD\.|PROD\.)/i.test(lines[productLineIndex + 1]) ? lines[productLineIndex + 1] : ""].filter(Boolean).join(" ")
    : "";

  const chaveMatch = joined.match(/(?:CHAVE DE ACESSO\s+)?((?:\d{4}\s*){11})/i);
  const numeroMatch = joined.match(/N[^\d]{0,6}([0-9]{3}\.[0-9]{3}\.[0-9]{3})/i) || joined.match(/N[^\d]{0,6}([0-9]{1,9})/i);
  const serieMatch = joined.match(/S[^\d]{0,8}RIE\s*:?\s*([0-9]+)/i);
  const protocoloMatch = joined.match(/(\d{15})\s*-\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2})/i);
  const valorNotaBlockMatch = joined.match(/VALOR TOTAL DA NOTA[\s\S]{0,120}?R?\$?\s*([\d.,]+)/i) || joined.match(/VALOR NOTA[\s\S]{0,80}?R?\$?\s*([\d.,]+)/i);
  const valorNotaLineIndex = lines.findIndex((line) => /VALOR TOTAL DA NOTA|VALOR NOTA/i.test(line));
  const valorNotaLineMatch = valorNotaLineIndex >= 0
    ? lines.slice(valorNotaLineIndex, valorNotaLineIndex + 6).join(" ").match(/\b\d{1,3}(?:\.\d{3})*,\d{2}\b/)
    : null;
  const allMoneyMatches = [...joined.matchAll(/\b\d{1,3}(?:\.\d{3})*,\d{2}\b/g)].map((match) => parseBrazilianMoney(match[0])).filter((value) => value > 0);
  const maiorValorDocumento = allMoneyMatches.length ? Math.max(...allMoneyMatches) : 0;
  const emitente = (joined.match(/([A-Z0-9\s.&\/-]+(?:LTDA|EIRELI|ME))\s+DANFE/i) || [])[1] || lines.find((line) => /LTDA|EIRELI|ME\b/i.test(line)) || "";
  const destinatarioIndex = lines.findIndex((line) => /DESTINAT/i.test(line));
  const destinatario = destinatarioIndex >= 0 ? (lines[destinatarioIndex + 1] || lines[destinatarioIndex + 2] || "") : fileBase.replace(/^\d+-/, "").replace(/_/g, " ").trim();
  const produtoMatch = productLine.match(/(\d{6})\s+(.+?)\s+(\d{8})\s+\d+\s+\d+\s+(\d{4})\s+([A-Z]{2})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)/i);
  const placaMatch = joined.match(/PLACA:\s*([A-Z0-9-]+)/i) || joined.match(/\b([A-Z]{3}[0-9][A-Z0-9][0-9]{2})\b/);
  const chassiMatch = joined.match(/CHASSI[:\s]+([A-Z0-9]+)/i);
  const cpfCnpjList = [...joined.matchAll(/\b\d{2,3}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b|\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g)].map((match) => match[0]);
  const emitenteDocumento = cpfCnpjList[0] || "";
  const destinatarioDocumento = cpfCnpjList[1] || "";
  const dataEmissao = normalizePtBrDateToIso((joined.match(/DATA DA EMISS\S*\s+(\d{2}\/\d{2}\/\d{4})/i) || [])[1] || "");
  const dataEntrada = normalizePtBrDateToIso((joined.match(/DATA DE SA\S*DA\/ENTRADA\s+(\d{2}\/\d{2}\/\d{4})/i) || [])[1] || "") || dataEmissao;
  const naturezaOperacao = (() => {
    const idx = lines.findIndex((line) => /NATUREZA DA OPERA/i.test(line));
    return idx >= 0 ? (lines[idx + 1] || "") : "";
  })();
  const observacao = (() => {
    const idx = lines.findIndex((line) => /INFORMA/i.test(line) && /COMPLEMENTARES/i.test(line));
    return idx >= 0 ? lines.slice(idx + 1).join(" ").slice(0, 4000) : joined.slice(0, 4000);
  })();

  return {
    origemLeitura: "PDF",
    arquivoNome,
    chaveAcesso: chaveMatch ? chaveMatch[1].replace(/\s+/g, "") : "",
    numeroNota: numeroMatch ? numeroMatch[1].replace(/\./g, "") : String(Number(numeroByFile || 0) || ""),
    serie: serieMatch ? serieMatch[1] : "",
    protocolo: protocoloMatch ? protocoloMatch[1] : "",
    dataEmissao,
    dataEntrada,
    naturezaOperacao,
    emitenteNome: emitente,
    emitenteDocumento,
    destinatarioNome: destinatario,
    destinatarioDocumento,
    produtoCodigo: produtoMatch ? produtoMatch[1] : "",
    produtoDescricao: produtoMatch ? produtoMatch[2].trim() : "",
    cfop: produtoMatch ? produtoMatch[4] : "",
    ncm: produtoMatch ? produtoMatch[3] : "",
    quantidade: produtoMatch ? parseBrazilianMoney(produtoMatch[6]) : 0,
    unidade: produtoMatch ? produtoMatch[5] : "",
    valorUnitario: produtoMatch ? parseBrazilianMoney(produtoMatch[7]) : 0,
    valorProduto: produtoMatch ? parseBrazilianMoney(produtoMatch[8]) : 0,
    valorNota: valorNotaLineMatch ? parseBrazilianMoney(valorNotaLineMatch[0]) : valorNotaBlockMatch ? parseBrazilianMoney(valorNotaBlockMatch[1]) : maiorValorDocumento,
    placa: placaMatch ? placaMatch[1] : "",
    chassi: chassiMatch ? chassiMatch[1] : "",
    observacao,
  };
}

async function parsePdfImport(base64, arquivoNome = "") {
  const buffer = Buffer.from(base64 || "", "base64");
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "grupo-moreira-pdf-"));
  const pdfPath = path.join(tempDir, arquivoNome || "import.pdf");
  const txtPath = path.join(tempDir, "saida.txt");
  const pdftotextPath = "C:\\Program Files\\Git\\mingw64\\bin\\pdftotext.exe";

  try {
    await fs.writeFile(pdfPath, buffer);
    await execFileAsync(pdftotextPath, ["-layout", pdfPath, txtPath]);
    const extracted = await fs.readFile(txtPath, "utf8").catch(() => "");
    if (extracted.trim()) return parseDanfeTextV2(extracted, arquivoNome);
  } catch {}
  finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }

  const fallback = extractPdfPlainText(buffer);
  return parseDanfeTextV2(fallback || path.basename(arquivoNome, path.extname(arquivoNome)), arquivoNome);
}

async function importNotaFromPayload(payload) {
  const tipo = String(payload.tipoArquivo || "").toLowerCase();
  if (tipo === "xml") return parseNfeXml(String(payload.conteudo || ""), payload.arquivoNome || "");
  if (tipo === "pdf") return parsePdfImport(String(payload.base64 || ""), payload.arquivoNome || "");
  throw new Error("Tipo de arquivo nao suportado para importacao.");
}

function normalizePayload(resourceKey, payload, id = randomUUID()) {
  const base = { id, ...payload };

  if (resourceKey === "empresa") {
    return { ...base, aliquotaImposto: parseDecimal(base.aliquotaImposto) };
  }
  if (resourceKey === "tecnicos") {
    return { ...base, percentual: parseDecimal(base.percentual), ativo: base.ativo !== false };
  }
  if (resourceKey === "ordens") {
    return {
      ...base,
      valorServico: parseDecimal(base.valorServico),
      valorPecaTecnico: parseDecimal(base.valorPecaTecnico),
      custoPecaTecnico: parseDecimal(base.custoPecaTecnico),
      valorPecaEmpresa: parseDecimal(base.valorPecaEmpresa),
    };
  }
  if (resourceKey === "contasPagar") {
    return { ...base, valor: parseDecimal(base.valor) };
  }
  if (resourceKey === "notasEntrada") {
    return {
      ...base,
      quantidade: parseDecimal(base.quantidade),
      valorUnitario: parseDecimal(base.valorUnitario),
      valorProduto: parseDecimal(base.valorProduto),
      valorNota: parseDecimal(base.valorNota),
    };
  }
  if (resourceKey === "repasses") {
    const tecnicoId = base.tecnicoId || base.tecnicoid || base.tecnico_id || payload.tecnicoId || payload.tecnicoid || payload.tecnico_id;
    return {
      ...base,
      tecnicoId,
      percentual: parseDecimal(base.percentual),
      valor: parseDecimal(base.valor),
      ultimoRepasseEm: base.ultimoRepasseEm || base.ultimo_repasse_em || null,
      vencimento: base.vencimento || null,
    };
  }
  if (resourceKey === "usuarios") {
    return {
      ...base,
      ativo: String(base.ativo) === "false" ? false : Boolean(base.ativo ?? true),
      passwordHash: base.senha ? hashPassword(base.senha) : undefined,
    };
  }
  return base;
}

async function getScopedSnapshot(user) {
  return applyUserScopeToSnapshot(await getDashboardSnapshot(), user);
}

function applyUserScopeToPayload(resourceKey, payload, user) {
  if (userScopeMode(user) === "all") return payload;
  if (resourceKey !== "clientes" && resourceKey !== "usuarios") return payload;

  const scoped = { ...payload };
  if (resourceKey === "clientes") {
    if (user.rota) scoped.rota = user.rota;
    if (user.cidade && !user.rota) scoped.cidade = user.cidade;
  }
  if (resourceKey === "usuarios" && user.role !== "admin") {
    if (user.rota) scoped.rota = user.rota;
    if (user.cidade && !user.rota) scoped.cidade = user.cidade;
  }
  return scoped;
}

async function ensureScopedWriteAccess(resourceKey, payload, user, recordId = null) {
  if (userScopeMode(user) === "all") return true;
  const snapshot = await getScopedSnapshot(user);

  if (recordId && resourceKey === "clientes") {
    return snapshot.entidades.clientes.some((item) => item.id === recordId);
  }

  if (recordId && resourceKey === "equipamentos") {
    return snapshot.entidades.equipamentos.some((item) => item.id === recordId);
  }

  if (recordId && resourceKey === "ordens") {
    return snapshot.entidades.ordens.some((item) => item.id === recordId);
  }

  if (resourceKey === "clientes") {
    return clientMatchesUserScope(payload, user);
  }

  if (resourceKey === "equipamentos") {
    return snapshot.entidades.clientes.some((item) => item.id === payload?.clienteId);
  }

  if (resourceKey === "ordens") {
    return snapshot.entidades.equipamentos.some((item) => item.id === payload?.equipamentoId);
  }

  return true;
}

async function handleAuthRoutes(request, response, url) {
  if (request.method === "POST" && url.pathname === "/api/auth/login") {
    const body = await readBody(request);
    const session = await authenticateUser(body.username, body.password);
    if (!session) {
      return sendJson(response, 401, { error: "Usuario ou senha invalidos." });
    }
    return sendJson(response, 200, session);
  }

  if (request.method === "GET" && url.pathname === "/api/auth/me") {
    const auth = await requireAuth(request, response);
    if (!auth) return;
    return sendJson(response, 200, { user: auth.user });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/logout") {
    const auth = await requireAuth(request, response);
    if (!auth) return;
    await deleteSession(auth.token);
    return sendEmpty(response);
  }

  return false;
}

async function handleApi(request, response, url) {
  if (url.pathname.startsWith("/api/auth/")) {
    const handled = await handleAuthRoutes(request, response, url);
    if (handled !== false) return handled;
  }

  const auth = await requireAuth(request, response, url);
  if (!auth) return;

  const pathname = url.pathname;
  if (request.method === "GET" && pathname === "/api/events") {
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    });
    response.write(": connected\n\n");
    realtimeClients.add(response);

    const heartbeat = setInterval(() => {
      try {
        response.write(": heartbeat\n\n");
      } catch {}
    }, 25000);

    request.on("close", () => {
      clearInterval(heartbeat);
      realtimeClients.delete(response);
    });
    return;
  }

  if (request.method === "GET" && pathname === "/api/dashboard") {
    return sendJson(response, 200, await getDashboardSnapshotForUser(auth.user));
  }

  if (request.method === "POST" && pathname === "/api/notas/import") {
    if (!requirePermission(response, auth.user, "notasEntrada", "write")) return;
    const body = await readBody(request);
    return sendJson(response, 200, await importNotaFromPayload(body));
  }

  const collectionKey = Object.keys(collectionMap).find((route) => pathname === route || pathname.startsWith(`${route}/`));
  if (!collectionKey) {
    return sendJson(response, 404, { error: "Rota nao encontrada." });
  }

  const resourceKey = collectionMap[collectionKey];
  const recordId = getIdFromPath(pathname);
  const action = request.method === "GET" ? "read" : request.method === "DELETE" ? "delete" : "write";
  if (!requirePermission(response, auth.user, resourceKey, action)) return;

  if (request.method === "GET" && pathname === collectionKey) {
    if (["clientes", "equipamentos", "ordens"].includes(resourceKey)) {
      const snapshot = await getScopedSnapshot(auth.user);
      const scopedMap = {
        clientes: snapshot.entidades.clientes,
        equipamentos: snapshot.entidades.equipamentos,
        ordens: snapshot.entidades.ordens,
      };
      return sendJson(response, 200, scopedMap[resourceKey]);
    }
    return sendJson(response, 200, await listRecords(resourceKey));
  }

  if (request.method === "POST" && pathname === collectionKey) {
    const payload = applyUserScopeToPayload(resourceKey, normalizePayload(resourceKey, await readBody(request)), auth.user);
    if (!(await ensureScopedWriteAccess(resourceKey, payload, auth.user))) {
      return sendJson(response, 403, { error: "Voce nao pode gravar dados fora da sua cidade ou rota." });
    }
    const created = await createRecord(resourceKey, payload, auth.user);
    if (resourceKey === "ordens") {
      await syncRepasseForOrder(created.id);
      broadcastRealtimeEvent("ordem-criada", {
        id: created.id,
        createdByUserId: auth.user.id,
        createdByUserName: auth.user.nome,
        createdByUserRole: auth.user.role,
        at: Date.now(),
      });
    }
    return sendJson(response, 201, created);
  }

  if (request.method === "PUT" && recordId) {
    const payload = applyUserScopeToPayload(resourceKey, normalizePayload(resourceKey, await readBody(request), recordId), auth.user);
    if (!(await ensureScopedWriteAccess(resourceKey, payload, auth.user, recordId))) {
      return sendJson(response, 403, { error: "Voce nao pode alterar dados fora da sua cidade ou rota." });
    }
    const updated = await updateRecord(resourceKey, recordId, payload);
    if (!updated) return sendJson(response, 404, { error: "Registro nao encontrado." });
    if (resourceKey === "ordens") {
      await syncRepasseForOrder(recordId);
    }
    return sendJson(response, 200, updated);
  }

  if (request.method === "DELETE" && recordId) {
    if (!(await ensureScopedWriteAccess(resourceKey, null, auth.user, recordId))) {
      return sendJson(response, 403, { error: "Voce nao pode excluir dados fora da sua cidade ou rota." });
    }
    const removed = await deleteRecord(resourceKey, recordId);
    if (!removed) return sendJson(response, 404, { error: "Registro nao encontrado." });
    return sendEmpty(response);
  }

  return sendJson(response, 405, { error: "Metodo nao permitido." });
}

async function serveStatic(response, urlPath) {
  const normalizedPath = urlPath === "/" ? "/index.html" : urlPath;
  const safePath = path.normalize(normalizedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, safePath);
  try {
    const file = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    response.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    response.end(file);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Arquivo nao encontrado.");
  }
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    });
    return response.end();
  }

  try {
    if (url.pathname.startsWith("/api/")) {
      return await handleApi(request, response, url);
    }
    return await serveStatic(response, url.pathname);
  } catch (error) {
    if (error.statusCode === 400) {
      return sendJson(response, 400, { error: error.message });
    }
    console.error("Erro interno do servidor:", error);
    return sendJson(response, 500, { error: "Erro interno do servidor." });
  }
});

initDatabase()
  .then(() => {
    server.on("error", (error) => {
      if (error.code === "EADDRINUSE") {
        console.error(`Nao foi possivel iniciar: http://${HOST}:${PORT} ja esta em uso.`);
        console.error("Feche o outro servidor ou defina outra porta com PORT=3001.");
        process.exit(1);
      }
      console.error("Falha no servidor:", error);
      process.exit(1);
    });
    server.listen(PORT, HOST, () => {
      console.log(`Servidor em http://${HOST}:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Falha ao iniciar a aplicacao:", error);
    process.exit(1);
  });
