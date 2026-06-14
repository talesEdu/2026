const { Pool } = require("pg");
const crypto = require("node:crypto");
const { randomUUID } = require("node:crypto");

const sslMode = process.env.PGSSLMODE || "disable";
const ssl = sslMode === "disable" ? false : { rejectUnauthorized: false };

const pool = new Pool(process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      ssl,
    }
  : {
      host: process.env.PGHOST || "127.0.0.1",
      port: Number(process.env.PGPORT || 5432),
      database: process.env.PGDATABASE || "grupo_moreira",
      user: process.env.PGUSER || "postgres",
      password: process.env.PGPASSWORD || "postgres",
      ssl,
    });

const SESSION_TTL_DAYS = 7;

const ROLE_PERMISSIONS = {
  admin: {
    sections: ["dashboard", "empresa", "clientes", "tecnicos", "equipamentos", "ordens", "financeiro", "notas", "repasses", "usuarios"],
    resources: {
      dashboard: ["read"],
      empresa: ["read", "write"],
      clientes: ["read", "write", "delete"],
      tecnicos: ["read", "write", "delete"],
      equipamentos: ["read", "write", "delete"],
      ordens: ["read", "write", "delete"],
      contasPagar: ["read", "write", "delete"],
      notasEntrada: ["read", "write", "delete"],
      repasses: ["read", "write", "delete"],
      usuarios: ["read", "write", "delete"],
    },
  },
  atendimento: {
    sections: ["clientes", "equipamentos", "ordens"],
    resources: {
      clientes: ["read", "write"],
      tecnicos: ["read"],
      equipamentos: ["read", "write"],
      ordens: ["read", "write"],
    },
  },
  financeiro: {
    sections: ["dashboard", "clientes", "ordens", "financeiro", "notas", "repasses"],
    resources: {
      dashboard: ["read"],
      clientes: ["read"],
      ordens: ["read"],
      contasPagar: ["read", "write", "delete"],
      notasEntrada: ["read", "write", "delete"],
      repasses: ["read", "write", "delete"],
    },
  },
  tecnico: {
    sections: ["clientes", "ordens"],
    resources: {
      clientes: ["read", "write"],
      ordens: ["read"],
    },
  },
};

const SQL_SCHEMA = `
CREATE TABLE IF NOT EXISTS clientes (
  id UUID PRIMARY KEY,
  nome TEXT NOT NULL,
  telefone TEXT NOT NULL,
  email TEXT DEFAULT '',
  documento TEXT DEFAULT '',
  cidade TEXT DEFAULT '',
  rota TEXT DEFAULT '',
  endereco TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS empresa (
  id UUID PRIMARY KEY,
  razao_social TEXT NOT NULL,
  nome_fantasia TEXT DEFAULT '',
  documento TEXT DEFAULT '',
  telefone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  endereco TEXT DEFAULT '',
  cidade TEXT DEFAULT '',
  aliquota_imposto NUMERIC(10,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tecnicos (
  id UUID PRIMARY KEY,
  nome TEXT NOT NULL,
  telefone TEXT NOT NULL,
  especialidade TEXT DEFAULT '',
  percentual NUMERIC(10,2) NOT NULL DEFAULT 0,
  pix TEXT DEFAULT '',
  ativo BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS equipamentos (
  id UUID PRIMARY KEY,
  cliente_id UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL,
  marca TEXT DEFAULT '',
  modelo TEXT DEFAULT '',
  serie TEXT DEFAULT '',
  defeito TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ordens (
  id UUID PRIMARY KEY,
  equipamento_id UUID NOT NULL REFERENCES equipamentos(id) ON DELETE RESTRICT,
  tecnico_id UUID NOT NULL REFERENCES tecnicos(id) ON DELETE RESTRICT,
  status TEXT NOT NULL,
  categoria TEXT NOT NULL,
  valor_servico NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_peca_tecnico NUMERIC(12,2) NOT NULL DEFAULT 0,
  custo_peca_tecnico NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_peca_empresa NUMERIC(12,2) NOT NULL DEFAULT 0,
  data_entrada DATE NOT NULL,
  previsao DATE,
  descricao_pecas TEXT DEFAULT '',
  descricao TEXT DEFAULT '',
  print_razao_social TEXT DEFAULT '',
  print_nome_fantasia TEXT DEFAULT '',
  print_documento TEXT DEFAULT '',
  print_telefone TEXT DEFAULT '',
  print_email TEXT DEFAULT '',
  print_endereco TEXT DEFAULT '',
  print_cidade TEXT DEFAULT '',
  created_by_user_id UUID,
  created_by_user_name TEXT DEFAULT '',
  created_by_user_role TEXT DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'ordens' AND column_name = 'valor_peca'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'ordens' AND column_name = 'valor_peca_tecnico'
  ) THEN
    ALTER TABLE ordens RENAME COLUMN valor_peca TO valor_peca_tecnico;
  END IF;
END $$;

ALTER TABLE ordens ADD COLUMN IF NOT EXISTS valor_peca_tecnico NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS custo_peca_tecnico NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS valor_peca_empresa NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS descricao_pecas TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS print_razao_social TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS print_nome_fantasia TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS print_documento TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS print_telefone TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS print_email TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS print_endereco TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS print_cidade TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS created_by_user_id UUID;
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS created_by_user_name TEXT DEFAULT '';
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS created_by_user_role TEXT DEFAULT '';
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS rota TEXT DEFAULT '';
ALTER TABLE tecnicos ADD COLUMN IF NOT EXISTS ativo BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS contas_pagar (
  id UUID PRIMARY KEY,
  descricao TEXT NOT NULL,
  categoria TEXT DEFAULT '',
  valor NUMERIC(12,2) NOT NULL DEFAULT 0,
  vencimento DATE NOT NULL,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notas_entrada (
  id UUID PRIMARY KEY,
  origem_leitura TEXT NOT NULL DEFAULT 'Manual',
  arquivo_nome TEXT DEFAULT '',
  chave_acesso TEXT DEFAULT '',
  numero_nota TEXT DEFAULT '',
  serie TEXT DEFAULT '',
  protocolo TEXT DEFAULT '',
  data_emissao DATE,
  data_entrada DATE,
  natureza_operacao TEXT DEFAULT '',
  emitente_nome TEXT NOT NULL,
  emitente_documento TEXT DEFAULT '',
  destinatario_nome TEXT DEFAULT '',
  destinatario_documento TEXT DEFAULT '',
  produto_codigo TEXT DEFAULT '',
  produto_descricao TEXT DEFAULT '',
  cfop TEXT DEFAULT '',
  ncm TEXT DEFAULT '',
  quantidade NUMERIC(12,2) NOT NULL DEFAULT 0,
  unidade TEXT DEFAULT '',
  valor_unitario NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_produto NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_nota NUMERIC(12,2) NOT NULL DEFAULT 0,
  placa TEXT DEFAULT '',
  chassi TEXT DEFAULT '',
  observacao TEXT DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS repasses (
  id UUID PRIMARY KEY,
  ordem_id UUID REFERENCES ordens(id) ON DELETE CASCADE,
  tecnico_id UUID NOT NULL REFERENCES tecnicos(id) ON DELETE RESTRICT,
  percentual NUMERIC(10,2) NOT NULL DEFAULT 0,
  valor NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  ultimo_repasse_em DATE,
  vencimento DATE,
  observacao TEXT DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE repasses ADD COLUMN IF NOT EXISTS ordem_id UUID REFERENCES ordens(id) ON DELETE CASCADE;
ALTER TABLE repasses ADD COLUMN IF NOT EXISTS percentual NUMERIC(10,2) NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS repasses_ordem_id_unique_idx ON repasses(ordem_id) WHERE ordem_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS usuarios (
  id UUID PRIMARY KEY,
  nome TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  cidade TEXT DEFAULT '',
  rota TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS cidade TEXT DEFAULT '';
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS rota TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS user_sessions (
  token TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_name = 'ordens_created_by_user_id_fkey'
      AND table_name = 'ordens'
  ) THEN
    ALTER TABLE ordens
      ADD CONSTRAINT ordens_created_by_user_id_fkey
      FOREIGN KEY (created_by_user_id) REFERENCES usuarios(id) ON DELETE SET NULL;
  END IF;
END $$;
`;

const resourceConfig = {
  empresa: {
    table: "empresa",
    select: `SELECT id, razao_social AS "razaoSocial", nome_fantasia AS "nomeFantasia", documento, telefone, email, endereco, cidade, aliquota_imposto::float8 AS "aliquotaImposto" FROM empresa ORDER BY razao_social ASC LIMIT 1`,
    insertColumns: ["id", "razaoSocial", "nomeFantasia", "documento", "telefone", "email", "endereco", "cidade", "aliquotaImposto"],
    updateColumns: ["razaoSocial", "nomeFantasia", "documento", "telefone", "email", "endereco", "cidade", "aliquotaImposto"],
    dbColumns: {
      razaoSocial: "razao_social",
      nomeFantasia: "nome_fantasia",
      aliquotaImposto: "aliquota_imposto",
    },
  },
  clientes: {
    table: "clientes",
    select: `SELECT id, nome, telefone, email, documento, cidade, rota, endereco FROM clientes ORDER BY nome ASC`,
    insertColumns: ["id", "nome", "telefone", "email", "documento", "cidade", "rota", "endereco"],
    updateColumns: ["nome", "telefone", "email", "documento", "cidade", "rota", "endereco"],
  },
  tecnicos: {
    table: "tecnicos",
    select: `SELECT id, nome, telefone, especialidade, percentual::float8 AS percentual, pix, ativo FROM tecnicos ORDER BY nome ASC`,
    insertColumns: ["id", "nome", "telefone", "especialidade", "percentual", "pix", "ativo"],
    updateColumns: ["nome", "telefone", "especialidade", "percentual", "pix", "ativo"],
  },
  equipamentos: {
    table: "equipamentos",
    select: `SELECT id, cliente_id AS "clienteId", tipo, marca, modelo, serie, defeito FROM equipamentos ORDER BY tipo ASC, marca ASC, modelo ASC`,
    insertColumns: ["id", "clienteId", "tipo", "marca", "modelo", "serie", "defeito"],
    updateColumns: ["clienteId", "tipo", "marca", "modelo", "serie", "defeito"],
    dbColumns: { clienteId: "cliente_id" },
  },
  ordens: {
    table: "ordens",
    select: `
      SELECT
        id,
        equipamento_id AS "equipamentoId",
        tecnico_id AS "tecnicoId",
        status,
        categoria,
        valor_servico::float8 AS "valorServico",
        valor_peca_tecnico::float8 AS "valorPecaTecnico",
        custo_peca_tecnico::float8 AS "custoPecaTecnico",
        valor_peca_empresa::float8 AS "valorPecaEmpresa",
        TO_CHAR(data_entrada, 'YYYY-MM-DD') AS "dataEntrada",
        TO_CHAR(previsao, 'YYYY-MM-DD') AS "previsao",
        descricao_pecas AS "descricaoPecas",
        descricao,
        print_razao_social AS "printRazaoSocial",
        print_nome_fantasia AS "printNomeFantasia",
        print_documento AS "printDocumento",
        print_telefone AS "printTelefone",
        print_email AS "printEmail",
        print_endereco AS "printEndereco",
        print_cidade AS "printCidade",
        created_by_user_id AS "createdByUserId",
        created_by_user_name AS "createdByUserName",
        created_by_user_role AS "createdByUserRole",
        TO_CHAR(created_at, 'YYYY-MM-DD') AS "createdAt"
      FROM ordens
      ORDER BY created_at DESC
    `,
    insertColumns: ["id", "equipamentoId", "tecnicoId", "status", "categoria", "valorServico", "valorPecaTecnico", "custoPecaTecnico", "valorPecaEmpresa", "dataEntrada", "previsao", "descricaoPecas", "descricao", "printRazaoSocial", "printNomeFantasia", "printDocumento", "printTelefone", "printEmail", "printEndereco", "printCidade", "createdByUserId", "createdByUserName", "createdByUserRole"],
    updateColumns: ["equipamentoId", "tecnicoId", "status", "categoria", "valorServico", "valorPecaTecnico", "custoPecaTecnico", "valorPecaEmpresa", "dataEntrada", "previsao", "descricaoPecas", "descricao", "printRazaoSocial", "printNomeFantasia", "printDocumento", "printTelefone", "printEmail", "printEndereco", "printCidade"],
    dbColumns: {
      equipamentoId: "equipamento_id",
      tecnicoId: "tecnico_id",
      valorServico: "valor_servico",
      valorPecaTecnico: "valor_peca_tecnico",
      custoPecaTecnico: "custo_peca_tecnico",
      valorPecaEmpresa: "valor_peca_empresa",
      dataEntrada: "data_entrada",
      descricaoPecas: "descricao_pecas",
      printRazaoSocial: "print_razao_social",
      printNomeFantasia: "print_nome_fantasia",
      printDocumento: "print_documento",
      printTelefone: "print_telefone",
      printEmail: "print_email",
      printEndereco: "print_endereco",
      printCidade: "print_cidade",
      createdByUserId: "created_by_user_id",
      createdByUserName: "created_by_user_name",
      createdByUserRole: "created_by_user_role",
    },
  },
  contasPagar: {
    table: "contas_pagar",
    select: `SELECT id, descricao, categoria, valor::float8 AS valor, TO_CHAR(vencimento, 'YYYY-MM-DD') AS vencimento, status FROM contas_pagar ORDER BY vencimento ASC`,
    insertColumns: ["id", "descricao", "categoria", "valor", "vencimento", "status"],
    updateColumns: ["descricao", "categoria", "valor", "vencimento", "status"],
  },
  notasEntrada: {
    table: "notas_entrada",
    select: `
      SELECT
        id,
        origem_leitura AS "origemLeitura",
        arquivo_nome AS "arquivoNome",
        chave_acesso AS "chaveAcesso",
        numero_nota AS "numeroNota",
        serie,
        protocolo,
        TO_CHAR(data_emissao, 'YYYY-MM-DD') AS "dataEmissao",
        TO_CHAR(data_entrada, 'YYYY-MM-DD') AS "dataEntrada",
        natureza_operacao AS "naturezaOperacao",
        emitente_nome AS "emitenteNome",
        emitente_documento AS "emitenteDocumento",
        destinatario_nome AS "destinatarioNome",
        destinatario_documento AS "destinatarioDocumento",
        produto_codigo AS "produtoCodigo",
        produto_descricao AS "produtoDescricao",
        cfop,
        ncm,
        quantidade::float8 AS quantidade,
        unidade,
        valor_unitario::float8 AS "valorUnitario",
        valor_produto::float8 AS "valorProduto",
        valor_nota::float8 AS "valorNota",
        placa,
        chassi,
        observacao
      FROM notas_entrada
      ORDER BY COALESCE(data_emissao, data_entrada) DESC NULLS LAST, created_at DESC
    `,
    insertColumns: ["id", "origemLeitura", "arquivoNome", "chaveAcesso", "numeroNota", "serie", "protocolo", "dataEmissao", "dataEntrada", "naturezaOperacao", "emitenteNome", "emitenteDocumento", "destinatarioNome", "destinatarioDocumento", "produtoCodigo", "produtoDescricao", "cfop", "ncm", "quantidade", "unidade", "valorUnitario", "valorProduto", "valorNota", "placa", "chassi", "observacao"],
    updateColumns: ["origemLeitura", "arquivoNome", "chaveAcesso", "numeroNota", "serie", "protocolo", "dataEmissao", "dataEntrada", "naturezaOperacao", "emitenteNome", "emitenteDocumento", "destinatarioNome", "destinatarioDocumento", "produtoCodigo", "produtoDescricao", "cfop", "ncm", "quantidade", "unidade", "valorUnitario", "valorProduto", "valorNota", "placa", "chassi", "observacao"],
    dbColumns: {
      origemLeitura: "origem_leitura",
      arquivoNome: "arquivo_nome",
      chaveAcesso: "chave_acesso",
      numeroNota: "numero_nota",
      dataEmissao: "data_emissao",
      dataEntrada: "data_entrada",
      naturezaOperacao: "natureza_operacao",
      emitenteNome: "emitente_nome",
      emitenteDocumento: "emitente_documento",
      destinatarioNome: "destinatario_nome",
      destinatarioDocumento: "destinatario_documento",
      produtoCodigo: "produto_codigo",
      produtoDescricao: "produto_descricao",
      valorUnitario: "valor_unitario",
      valorProduto: "valor_produto",
      valorNota: "valor_nota",
    },
  },
  repasses: {
    table: "repasses",
    select: `
      SELECT
        id,
        ordem_id AS "ordemId",
        tecnico_id AS "tecnicoId",
        percentual::float8 AS percentual,
        valor::float8 AS valor,
        status,
        TO_CHAR(ultimo_repasse_em, 'YYYY-MM-DD') AS "ultimoRepasseEm",
        TO_CHAR(vencimento, 'YYYY-MM-DD') AS vencimento,
        observacao,
        created_at
      FROM repasses
      ORDER BY created_at DESC
    `,
    insertColumns: ["id", "ordemId", "tecnicoId", "percentual", "valor", "status", "ultimoRepasseEm", "vencimento", "observacao"],
    updateColumns: ["ordemId", "tecnicoId", "percentual", "valor", "status", "ultimoRepasseEm", "vencimento", "observacao"],
    dbColumns: { ordemId: "ordem_id", tecnicoId: "tecnico_id", ultimoRepasseEm: "ultimo_repasse_em" },
  },
  usuarios: {
    table: "usuarios",
    select: `SELECT id, nome, username, role, cidade, rota, ativo, TO_CHAR(created_at, 'YYYY-MM-DD') AS "createdAt" FROM usuarios ORDER BY nome ASC`,
    insertColumns: ["id", "nome", "username", "role", "cidade", "rota", "passwordHash", "ativo"],
    updateColumns: ["nome", "username", "role", "cidade", "rota", "passwordHash", "ativo"],
    dbColumns: { passwordHash: "password_hash" },
  },
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function effectiveRepasseStatus(status, vencimento) {
  if (status === "Repasse pago") return status;
  if (status === "Repasse atrasado") return status;
  if (!vencimento) return "Repasse em aberto";
  const todayDate = new Date(`${today()}T00:00:00`);
  const dueDate = new Date(`${vencimento}T00:00:00`);
  const diffDays = Math.floor((todayDate - dueDate) / 86400000);
  return diffDays > 10 ? "Repasse atrasado" : "Repasse em aberto";
}

function permissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || { sections: [], resources: {} };
}

function hasPermission(role, resource, action) {
  const allowed = permissionsForRole(role).resources[resource] || [];
  return allowed.includes(action);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, passwordHash) {
  const [salt, storedHash] = String(passwordHash || "").split(":");
  if (!salt || !storedHash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(storedHash, "hex"), Buffer.from(derived, "hex"));
}

function createSeedData() {
  const cliente1 = {
    id: randomUUID(),
    nome: "Mariana Costa",
    telefone: "(11) 99111-2211",
    email: "mariana@email.com",
    documento: "123.456.789-00",
    cidade: "Sao Paulo",
    rota: "Centro",
    endereco: "Rua das Laranjeiras, 120",
  };
  const cliente2 = {
    id: randomUUID(),
    nome: "Carlos Menezes",
    telefone: "(11) 98877-6655",
    email: "carlos@email.com",
    documento: "22.333.444/0001-99",
    cidade: "Guarulhos",
    rota: "Norte",
    endereco: "Av. Central, 450",
  };
  const tecnico1 = {
    id: randomUUID(),
    nome: "Rafael Gomes",
    telefone: "(11) 97777-1000",
    especialidade: "Lava e seca",
    percentual: 35,
    pix: "rafael@pix.com",
  };
  const tecnico2 = {
    id: randomUUID(),
    nome: "Ana Paula Reis",
    telefone: "(11) 96666-2000",
    especialidade: "Ar-condicionado",
    percentual: 30,
    pix: "11966662000",
  };
  const equipamento1 = {
    id: randomUUID(),
    clienteId: cliente1.id,
    tipo: "Lava e seca",
    marca: "Samsung",
    modelo: "WD11",
    serie: "SAM-WD11-7788",
    defeito: "Nao centrifuga",
  };
  const equipamento2 = {
    id: randomUUID(),
    clienteId: cliente2.id,
    tipo: "Ar-condicionado",
    marca: "LG",
    modelo: "Dual Inverter 12000",
    serie: "LG-AC12-6633",
    defeito: "Sem refrigeracao",
  };

  return {
    empresa: [
      {
        id: randomUUID(),
        razaoSocial: "Grupo Moreira Assistencia Tecnica",
        nomeFantasia: "Grupo Moreira",
        documento: "",
        telefone: "",
        email: "",
        endereco: "",
        cidade: "",
        aliquotaImposto: 0,
      },
    ],
    clientes: [cliente1, cliente2],
    tecnicos: [tecnico1, tecnico2],
    equipamentos: [equipamento1, equipamento2],
    ordens: [
      {
        id: randomUUID(),
        equipamentoId: equipamento1.id,
        tecnicoId: tecnico1.id,
        status: "Finalizada",
        categoria: "Manutencao",
        valorServico: 550,
        valorPecaTecnico: 140,
        custoPecaTecnico: 110,
        valorPecaEmpresa: 190,
        dataEntrada: today(),
        previsao: today(),
        descricaoPecas: "Conjunto de embreagem",
        descricao: "Troca do conjunto de embreagem e revisao geral.",
      },
      {
        id: randomUUID(),
        equipamentoId: equipamento2.id,
        tecnicoId: tecnico2.id,
        status: "Em andamento",
        categoria: "Instalacao / Climatizacao",
        valorServico: 420,
        valorPecaTecnico: 0,
        custoPecaTecnico: 0,
        valorPecaEmpresa: 0,
        dataEntrada: today(),
        previsao: today(),
        descricaoPecas: "",
        descricao: "Diagnostico de compressor e recarga de gas.",
      },
    ],
    contasPagar: [
      {
        id: randomUUID(),
        descricao: "Aluguel da oficina",
        categoria: "Estrutural",
        valor: 2800,
        vencimento: today(),
        status: "Pendente",
      },
    ],
    repasses: [
      {
        id: randomUUID(),
        ordemId: null,
        tecnicoId: tecnico1.id,
        percentual: tecnico1.percentual,
        valor: 320,
        status: "Repasse em aberto",
        ultimoRepasseEm: "",
        vencimento: today(),
        observacao: "Repasse referente a servicos finalizados da semana.",
      },
      {
        id: randomUUID(),
        ordemId: null,
        tecnicoId: tecnico2.id,
        percentual: tecnico2.percentual,
        valor: 210,
        status: "Repasse pago",
        ultimoRepasseEm: today(),
        vencimento: today(),
        observacao: "Pagamento realizado via PIX.",
      },
    ],
    usuarios: [
      {
        id: randomUUID(),
        nome: "Administrador",
        username: "admin",
        role: "admin",
        cidade: "",
        rota: "",
        ativo: true,
        passwordHash: hashPassword(process.env.SEED_ADMIN_PASSWORD || "Admin@12345"),
      },
      {
        id: randomUUID(),
        nome: "Atendimento",
        username: "atendimento",
        role: "atendimento",
        cidade: "Sao Paulo",
        rota: "Centro",
        ativo: true,
        passwordHash: hashPassword("Atendimento@123"),
      },
      {
        id: randomUUID(),
        nome: "Financeiro",
        username: "financeiro",
        role: "financeiro",
        cidade: "",
        rota: "",
        ativo: true,
        passwordHash: hashPassword("Financeiro@123"),
      },
    ],
  };
}

function mapColumn(config, field) {
  return config.dbColumns?.[field] || field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

async function query(text, params = []) {
  const result = await pool.query(text, params);
  return result.rows;
}

async function run(text, params = []) {
  return pool.query(text, params);
}

async function seedDomainIfEmpty() {
  const rows = await query("SELECT COUNT(*)::int AS total FROM clientes");
  if (rows[0].total > 0) return;

  const seed = createSeedData();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const empresa of seed.empresa) {
      await client.query(
        "INSERT INTO empresa (id, razao_social, nome_fantasia, documento, telefone, email, endereco, cidade, aliquota_imposto) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        [empresa.id, empresa.razaoSocial, empresa.nomeFantasia, empresa.documento, empresa.telefone, empresa.email, empresa.endereco, empresa.cidade, empresa.aliquotaImposto]
      );
    }
    for (const cliente of seed.clientes) {
      await client.query(
        "INSERT INTO clientes (id, nome, telefone, email, documento, cidade, rota, endereco) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        [cliente.id, cliente.nome, cliente.telefone, cliente.email, cliente.documento, cliente.cidade, cliente.rota, cliente.endereco]
      );
    }
    for (const tecnico of seed.tecnicos) {
      await client.query(
        "INSERT INTO tecnicos (id, nome, telefone, especialidade, percentual, pix, ativo) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [tecnico.id, tecnico.nome, tecnico.telefone, tecnico.especialidade, tecnico.percentual, tecnico.pix, tecnico.ativo ?? true]
      );
    }
    for (const equipamento of seed.equipamentos) {
      await client.query(
        "INSERT INTO equipamentos (id, cliente_id, tipo, marca, modelo, serie, defeito) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [equipamento.id, equipamento.clienteId, equipamento.tipo, equipamento.marca, equipamento.modelo, equipamento.serie, equipamento.defeito]
      );
    }
    for (const ordem of seed.ordens) {
      await client.query(
        `INSERT INTO ordens (id, equipamento_id, tecnico_id, status, categoria, valor_servico, valor_peca_tecnico, custo_peca_tecnico, valor_peca_empresa, data_entrada, previsao, descricao_pecas, descricao)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [ordem.id, ordem.equipamentoId, ordem.tecnicoId, ordem.status, ordem.categoria, ordem.valorServico, ordem.valorPecaTecnico, ordem.custoPecaTecnico, ordem.valorPecaEmpresa, ordem.dataEntrada, ordem.previsao, ordem.descricaoPecas || "", ordem.descricao]
      );
    }
    for (const conta of seed.contasPagar) {
      await client.query(
        "INSERT INTO contas_pagar (id, descricao, categoria, valor, vencimento, status) VALUES ($1, $2, $3, $4, $5, $6)",
        [conta.id, conta.descricao, conta.categoria, conta.valor, conta.vencimento, conta.status]
      );
    }
    for (const repasse of seed.repasses) {
      await client.query(
        "INSERT INTO repasses (id, tecnico_id, valor, status, ultimo_repasse_em, vencimento, observacao) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [repasse.id, repasse.tecnicoId, repasse.valor, repasse.status, repasse.ultimoRepasseEm || null, repasse.vencimento || null, repasse.observacao]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function seedUsersIfEmpty() {
  const rows = await query("SELECT COUNT(*)::int AS total FROM usuarios");
  if (rows[0].total > 0) return;

  const { usuarios } = createSeedData();
  for (const usuario of usuarios) {
    await run(
      "INSERT INTO usuarios (id, nome, username, role, cidade, rota, password_hash, ativo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
      [usuario.id, usuario.nome, usuario.username, usuario.role, usuario.cidade || "", usuario.rota || "", usuario.passwordHash, usuario.ativo]
    );
  }
}

async function migrateOrdensPartsColumns() {
  const columns = await query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'ordens'`
  );
  const columnSet = new Set(columns.map((item) => item.column_name));

  if (columnSet.has("valor_peca") && !columnSet.has("valor_peca_tecnico")) {
    await run("ALTER TABLE ordens RENAME COLUMN valor_peca TO valor_peca_tecnico");
    columnSet.delete("valor_peca");
    columnSet.add("valor_peca_tecnico");
  }

  if (!columnSet.has("valor_peca_tecnico")) {
    await run("ALTER TABLE ordens ADD COLUMN valor_peca_tecnico NUMERIC(12,2) NOT NULL DEFAULT 0");
    columnSet.add("valor_peca_tecnico");
  }

  if (!columnSet.has("valor_peca_empresa")) {
    await run("ALTER TABLE ordens ADD COLUMN valor_peca_empresa NUMERIC(12,2) NOT NULL DEFAULT 0");
  }

  if (!columnSet.has("custo_peca_tecnico")) {
    await run("ALTER TABLE ordens ADD COLUMN custo_peca_tecnico NUMERIC(12,2) NOT NULL DEFAULT 0");
  }
}

async function migrateNotasEntradaTable() {
  await run(`
    CREATE TABLE IF NOT EXISTS notas_entrada (
      id UUID PRIMARY KEY,
      origem_leitura TEXT NOT NULL DEFAULT 'Manual',
      arquivo_nome TEXT DEFAULT '',
      chave_acesso TEXT DEFAULT '',
      numero_nota TEXT DEFAULT '',
      serie TEXT DEFAULT '',
      protocolo TEXT DEFAULT '',
      data_emissao DATE,
      data_entrada DATE,
      natureza_operacao TEXT DEFAULT '',
      emitente_nome TEXT NOT NULL,
      emitente_documento TEXT DEFAULT '',
      destinatario_nome TEXT DEFAULT '',
      destinatario_documento TEXT DEFAULT '',
      produto_codigo TEXT DEFAULT '',
      produto_descricao TEXT DEFAULT '',
      cfop TEXT DEFAULT '',
      ncm TEXT DEFAULT '',
      quantidade NUMERIC(12,2) NOT NULL DEFAULT 0,
      unidade TEXT DEFAULT '',
      valor_unitario NUMERIC(12,2) NOT NULL DEFAULT 0,
      valor_produto NUMERIC(12,2) NOT NULL DEFAULT 0,
      valor_nota NUMERIC(12,2) NOT NULL DEFAULT 0,
      placa TEXT DEFAULT '',
      chassi TEXT DEFAULT '',
      observacao TEXT DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
}

async function initDatabase() {
  await run(SQL_SCHEMA);
  await migrateOrdensPartsColumns();
  await migrateNotasEntradaTable();
  await seedDomainIfEmpty();
  await seedUsersIfEmpty();
  await run("DELETE FROM user_sessions WHERE expires_at < NOW()");
}

async function listRecords(resourceKey) {
  const config = resourceConfig[resourceKey];
  if (!config) throw new Error("Recurso invalido.");
  const rows = await query(config.select);
  if (resourceKey === "repasses") {
    return rows.map((row) => ({
      ...row,
      status: effectiveRepasseStatus(row.status, row.vencimento),
    }));
  }
  return rows;
}

function buildInsertSql(config) {
  const columns = config.insertColumns.map((field) => mapColumn(config, field));
  const placeholders = config.insertColumns.map((_, index) => `$${index + 1}`);
  return `INSERT INTO ${config.table} (${columns.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING *`;
}

function buildUpdateSql(config, fields) {
  const setClause = fields.map((field, index) => `${mapColumn(config, field)} = $${index + 2}`);
  return `UPDATE ${config.table} SET ${setClause.join(", ")} WHERE id = $1 RETURNING *`;
}

function serializeValues(record, fields) {
  return fields.map((field) => {
    const value = record[field];
    return value === "" ? null : value;
  });
}

function normalizeReturnedRecord(resourceKey, row) {
  if (resourceKey === "empresa") {
    return {
      id: row.id,
      razaoSocial: row.razao_social,
      nomeFantasia: row.nome_fantasia || "",
      documento: row.documento || "",
      telefone: row.telefone || "",
      email: row.email || "",
      endereco: row.endereco || "",
      cidade: row.cidade || "",
      aliquotaImposto: Number(row.aliquota_imposto || 0),
    };
  }
  if (resourceKey === "equipamentos") {
    return {
      id: row.id,
      clienteId: row.cliente_id,
      tipo: row.tipo,
      marca: row.marca,
      modelo: row.modelo,
      serie: row.serie,
      defeito: row.defeito,
    };
  }
  if (resourceKey === "ordens") {
    return {
      id: row.id,
      equipamentoId: row.equipamento_id,
      tecnicoId: row.tecnico_id,
      status: row.status,
      categoria: row.categoria,
      valorServico: Number(row.valor_servico),
      valorPecaTecnico: Number(row.valor_peca_tecnico),
      custoPecaTecnico: Number(row.custo_peca_tecnico),
      valorPecaEmpresa: Number(row.valor_peca_empresa),
      dataEntrada: row.data_entrada.toISOString().slice(0, 10),
      previsao: row.previsao ? row.previsao.toISOString().slice(0, 10) : "",
      descricaoPecas: row.descricao_pecas || "",
      descricao: row.descricao || "",
      printRazaoSocial: row.print_razao_social || "",
      printNomeFantasia: row.print_nome_fantasia || "",
      printDocumento: row.print_documento || "",
      printTelefone: row.print_telefone || "",
      printEmail: row.print_email || "",
      printEndereco: row.print_endereco || "",
      printCidade: row.print_cidade || "",
      createdByUserId: row.created_by_user_id || "",
      createdByUserName: row.created_by_user_name || "",
      createdByUserRole: row.created_by_user_role || "",
      createdAt: row.created_at ? row.created_at.toISOString().slice(0, 10) : "",
    };
  }
  if (resourceKey === "tecnicos") {
    return { ...row, percentual: Number(row.percentual), ativo: row.ativo !== false };
  }
  if (resourceKey === "contasPagar") {
    return {
      ...row,
      valor: Number(row.valor),
      vencimento: row.vencimento.toISOString().slice(0, 10),
    };
  }
  if (resourceKey === "notasEntrada") {
    return {
      id: row.id,
      origemLeitura: row.origem_leitura || "Manual",
      arquivoNome: row.arquivo_nome || "",
      chaveAcesso: row.chave_acesso || "",
      numeroNota: row.numero_nota || "",
      serie: row.serie || "",
      protocolo: row.protocolo || "",
      dataEmissao: row.data_emissao ? row.data_emissao.toISOString().slice(0, 10) : "",
      dataEntrada: row.data_entrada ? row.data_entrada.toISOString().slice(0, 10) : "",
      naturezaOperacao: row.natureza_operacao || "",
      emitenteNome: row.emitente_nome || "",
      emitenteDocumento: row.emitente_documento || "",
      destinatarioNome: row.destinatario_nome || "",
      destinatarioDocumento: row.destinatario_documento || "",
      produtoCodigo: row.produto_codigo || "",
      produtoDescricao: row.produto_descricao || "",
      cfop: row.cfop || "",
      ncm: row.ncm || "",
      quantidade: Number(row.quantidade || 0),
      unidade: row.unidade || "",
      valorUnitario: Number(row.valor_unitario || 0),
      valorProduto: Number(row.valor_produto || 0),
      valorNota: Number(row.valor_nota || 0),
      placa: row.placa || "",
      chassi: row.chassi || "",
      observacao: row.observacao || "",
    };
  }
  if (resourceKey === "repasses") {
    return {
      id: row.id,
      ordemId: row.ordem_id || null,
      tecnicoId: row.tecnico_id,
      percentual: Number(row.percentual),
      valor: Number(row.valor),
      status: effectiveRepasseStatus(row.status, row.vencimento ? row.vencimento.toISOString().slice(0, 10) : ""),
      ultimoRepasseEm: row.ultimo_repasse_em ? row.ultimo_repasse_em.toISOString().slice(0, 10) : "",
      vencimento: row.vencimento ? row.vencimento.toISOString().slice(0, 10) : "",
      observacao: row.observacao || "",
      createdAt: row.created_at ? row.created_at.toISOString().slice(0, 10) : "",
    };
  }
  if (resourceKey === "usuarios") {
    return {
      id: row.id,
      nome: row.nome,
      username: row.username,
      role: row.role,
      cidade: row.cidade || "",
      rota: row.rota || "",
      ativo: row.ativo,
      createdAt: row.created_at ? row.created_at.toISOString().slice(0, 10) : undefined,
    };
  }
  return row;
}

async function createRecord(resourceKey, record, actor = null) {
  const config = resourceConfig[resourceKey];
  if (!config) throw new Error("Recurso invalido.");
  if (resourceKey === "ordens" && actor) {
    record.createdByUserId = actor.id || null;
    record.createdByUserName = actor.nome || "";
    record.createdByUserRole = actor.role || "";
  }
  const values = serializeValues(record, config.insertColumns);
  const result = await run(buildInsertSql(config), values);
  return normalizeReturnedRecord(resourceKey, result.rows[0]);
}

async function updateRecord(resourceKey, id, record) {
  const config = resourceConfig[resourceKey];
  if (!config) throw new Error("Recurso invalido.");

  let fields = config.updateColumns;
  if (resourceKey === "usuarios" && !record.passwordHash) {
    fields = fields.filter((field) => field !== "passwordHash");
  }

  const result = await run(buildUpdateSql(config, fields), [id, ...serializeValues(record, fields)]);
  if (!result.rowCount) return null;
  return normalizeReturnedRecord(resourceKey, result.rows[0]);
}

async function deleteRecord(resourceKey, id) {
  const config = resourceConfig[resourceKey];
  if (!config) throw new Error("Recurso invalido.");

  if (resourceKey === "tecnicos") {
    const result = await run("UPDATE tecnicos SET ativo = FALSE WHERE id = $1 AND ativo = TRUE", [id]);
    return result.rowCount > 0;
  }

  const result = await run(`DELETE FROM ${config.table} WHERE id = $1`, [id]);
  return result.rowCount > 0;
}

async function syncRepasseForOrder(orderId) {
  const rows = await query(
    `SELECT
       o.id AS "ordemId",
       o.tecnico_id AS "tecnicoId",
       o.categoria,
       o.status,
       TO_CHAR(COALESCE(o.previsao, o.data_entrada), 'YYYY-MM-DD') AS vencimento,
       COALESCE(o.custo_peca_tecnico, 0)::float8 AS "custoPecaTecnico",
       t.percentual::float8 AS percentual,
       ((COALESCE(o.valor_servico, 0) * COALESCE(t.percentual, 0) / 100.0) + COALESCE(o.custo_peca_tecnico, 0))::float8 AS valor
     FROM ordens o
     JOIN tecnicos t ON t.id = o.tecnico_id
     WHERE o.id = $1
     LIMIT 1`,
    [orderId]
  );

  const ordem = rows[0];
  if (!ordem) return null;

  const current = await query("SELECT id, status, ultimo_repasse_em FROM repasses WHERE ordem_id = $1 LIMIT 1", [orderId]);
  const existing = current[0];
  const status = existing?.status || "Repasse em aberto";
  const ultimoRepasseEm = status === "Repasse pago"
    ? (existing?.ultimo_repasse_em ? existing.ultimo_repasse_em.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10))
    : existing?.ultimo_repasse_em ? existing.ultimo_repasse_em.toISOString().slice(0, 10) : null;
  const observacao = `Gerado automaticamente pela ordem de servico (${ordem.categoria}).`;

  if (existing) {
    const result = await run(
      `UPDATE repasses
       SET tecnico_id = $2,
           percentual = $3,
           valor = $4,
           status = $5,
           ultimo_repasse_em = $6,
           vencimento = $7,
           observacao = $8
       WHERE ordem_id = $1
       RETURNING *`,
      [orderId, ordem.tecnicoId, ordem.percentual, ordem.valor, status, ultimoRepasseEm, ordem.vencimento, observacao]
    );
    return normalizeReturnedRecord("repasses", result.rows[0]);
  }

  const result = await run(
    `INSERT INTO repasses (id, ordem_id, tecnico_id, percentual, valor, status, ultimo_repasse_em, vencimento, observacao)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [randomUUID(), orderId, ordem.tecnicoId, ordem.percentual, ordem.valor, "Repasse em aberto", null, ordem.vencimento, observacao]
  );
  return normalizeReturnedRecord("repasses", result.rows[0]);
}

async function getUserByUsername(username) {
  const rows = await query(
    "SELECT id, nome, username, role, cidade, rota, password_hash, ativo FROM usuarios WHERE LOWER(username) = LOWER($1) LIMIT 1",
    [username]
  );
  return rows[0] || null;
}

function serializeUser(user) {
  return {
    id: user.id,
    nome: user.nome,
    username: user.username,
    role: user.role,
    cidade: user.cidade || "",
    rota: user.rota || "",
    ativo: user.ativo,
    permissions: permissionsForRole(user.role),
  };
}

function normalizeScopeValue(value) {
  return String(value || "").trim().toLowerCase();
}

function userScopeMode(user) {
  if (user?.role === "admin") return "all";
  if (normalizeScopeValue(user?.rota)) return "rota";
  if (normalizeScopeValue(user?.cidade)) return "cidade";
  return "none";
}

function clientMatchesUserScope(client, user) {
  const mode = userScopeMode(user);
  if (mode === "all") return true;
  if (mode === "rota") return normalizeScopeValue(client?.rota) === normalizeScopeValue(user?.rota);
  if (mode === "cidade") return normalizeScopeValue(client?.cidade) === normalizeScopeValue(user?.cidade);
  return true;
}

function applyUserScopeToSnapshot(snapshot, user) {
  if (["all", "none"].includes(userScopeMode(user))) return snapshot;

  const clientes = snapshot.entidades.clientes.filter((item) => clientMatchesUserScope(item, user));
  const clienteIds = new Set(clientes.map((item) => item.id));
  const equipamentos = snapshot.entidades.equipamentos.filter((item) => clienteIds.has(item.clienteId));
  const equipamentoIds = new Set(equipamentos.map((item) => item.id));
  const ordens = snapshot.entidades.ordens.filter((item) => equipamentoIds.has(item.equipamentoId));
  const ordemIds = new Set(ordens.map((item) => item.id));
  const ordensDetalhadas = snapshot.ordensDetalhadas.filter((item) => ordemIds.has(item.id));
  const contasReceber = snapshot.contasReceber.filter((item) => ordemIds.has(item.id));
  const repasses = snapshot.repasses.filter((item) => ordemIds.has(item.id));
  const repassesDetalhados = snapshot.repassesDetalhados.filter((item) => !item.ordemId || ordemIds.has(item.ordemId));
  const historicoRepasses = repassesDetalhados.slice(0, 10);
  const dashboard = {
    ...snapshot.dashboard,
    kpis: {
      ...snapshot.dashboard.kpis,
      ordens: ordensDetalhadas.length,
      concluidas: ordensDetalhadas.filter((item) => ["Finalizada", "Entregue"].includes(item.status)).length,
      receitaPrevista: contasReceber.reduce((sum, item) => sum + Number(item.valor || 0), 0),
      repasseTotal: repasses.reduce((sum, item) => sum + Number(item.valor || 0), 0),
      custoProdutosEmpresa: ordensDetalhadas.reduce((sum, item) => sum + Number(item.valorPecaEmpresa || 0), 0),
    },
    statusCounts: ["Orcamento", "Aberta", "Em andamento", "Aguardando peca", "Finalizada", "Entregue"]
      .map((status) => ({ status, total: ordensDetalhadas.filter((item) => item.status === status).length }))
      .filter((item) => item.total > 0),
    receitaPorCategoria: [...ordensDetalhadas.reduce((map, item) => {
      map.set(item.categoria, (map.get(item.categoria) || 0) + Number(item.valorTotal || 0));
      return map;
    }, new Map()).entries()].map(([categoria, valor]) => ({ categoria, valor })),
  };

  dashboard.kpis.impostoEstimado = dashboard.kpis.receitaPrevista * (Number(dashboard.kpis.aliquotaImposto || 0) / 100);
  dashboard.kpis.receitaLiquida = dashboard.kpis.receitaPrevista - dashboard.kpis.impostoEstimado - dashboard.kpis.repasseTotal - Number(snapshot.entidades.contasPagar.reduce((sum, item) => sum + Number(item.valor || 0), 0)) - dashboard.kpis.custoProdutosEmpresa;
  dashboard.kpis.faturamentoConcluido = ordensDetalhadas.filter((item) => ["Finalizada", "Entregue"].includes(item.status)).reduce((sum, item) => sum + Number(item.valorTotal || 0), 0);
  dashboard.kpis.ticketMedio = ordensDetalhadas.length ? dashboard.kpis.receitaPrevista / ordensDetalhadas.length : 0;
  dashboard.circulos = [
    { label: "Receber", valor: dashboard.kpis.receitaPrevista },
    { label: "Pagar", valor: snapshot.entidades.contasPagar.reduce((sum, item) => sum + Number(item.valor || 0), 0) },
    { label: "Repasses", valor: dashboard.kpis.repasseTotal },
  ];

  return {
    ...snapshot,
    entidades: {
      ...snapshot.entidades,
      clientes,
      equipamentos,
      ordens,
    },
    ordensDetalhadas,
    contasReceber,
    repasses,
    repassesDetalhados,
    historicoRepasses,
    dashboard,
  };
}

async function createSession(userId) {
  const token = crypto.randomBytes(48).toString("hex");
  await run(
    "INSERT INTO user_sessions (token, user_id, expires_at) VALUES ($1, $2, NOW() + ($3 || ' days')::interval)",
    [token, userId, String(SESSION_TTL_DAYS)]
  );
  return token;
}

async function authenticateUser(username, password) {
  const user = await getUserByUsername(username);
  if (!user || !user.ativo) return null;
  if (!verifyPassword(password, user.password_hash)) return null;
  const token = await createSession(user.id);
  return { token, user: serializeUser(user) };
}

async function getSessionUser(token) {
  if (!token) return null;
  const rows = await query(
    `SELECT u.id, u.nome, u.username, u.role, u.cidade, u.rota, u.ativo
     FROM user_sessions s
     JOIN usuarios u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > NOW() AND u.ativo = TRUE
     LIMIT 1`,
    [token]
  );
  if (!rows[0]) return null;
  return serializeUser(rows[0]);
}

async function deleteSession(token) {
  await run("DELETE FROM user_sessions WHERE token = $1", [token]);
}

async function getDashboardSnapshot() {
  const [empresa, clientes, tecnicos, equipamentos, ordens, contasPagar, notasEntrada, repassesLancados, usuarios] = await Promise.all([
    listRecords("empresa"),
    listRecords("clientes"),
    listRecords("tecnicos"),
    listRecords("equipamentos"),
    listRecords("ordens"),
    listRecords("contasPagar"),
    listRecords("notasEntrada"),
    listRecords("repasses"),
    listRecords("usuarios"),
  ]);

  const clienteById = new Map(clientes.map((item) => [item.id, item]));
  const tecnicoById = new Map(tecnicos.map((item) => [item.id, item]));
  const equipamentoById = new Map(equipamentos.map((item) => [item.id, item]));

  const ordensDetalhadas = ordens.map((ordem, index) => {
    const equipamento = equipamentoById.get(ordem.equipamentoId);
    const cliente = clienteById.get(equipamento?.clienteId);
    const tecnico = tecnicoById.get(ordem.tecnicoId);
    const valorServico = Number(ordem.valorServico || 0);
    const valorPecaTecnico = Number(ordem.valorPecaTecnico || 0);
    const custoPecaTecnico = Number(ordem.custoPecaTecnico || 0);
    const valorPecaEmpresa = Number(ordem.valorPecaEmpresa || 0);
    const percentual = Number(tecnico?.percentual || 0);
    const repasse = ((valorServico * percentual) / 100) + custoPecaTecnico;
    return {
      ...ordem,
      codigo: `OS-${String(index + 1).padStart(3, "0")}`,
      equipamentoNome: equipamento ? `${equipamento.tipo} ${equipamento.marca || ""} ${equipamento.modelo || ""}`.trim() : "-",
      clienteNome: cliente?.nome || "-",
      tecnicoNome: tecnico?.nome || "-",
      percentualRepasse: percentual,
      valorTotal: valorServico + valorPecaTecnico,
      valorPecaTecnico,
      custoPecaTecnico,
      valorPecaEmpresa,
      valorRepasse: repasse,
    };
  });

  const contasReceber = ordensDetalhadas.map((ordem) => ({
    id: ordem.id,
    tipo: "Receber",
    referencia: `${ordem.clienteNome} / ${ordem.equipamentoNome}`,
    data: ordem.previsao || ordem.dataEntrada,
    valor: ordem.valorTotal,
    status: ["Finalizada", "Entregue"].includes(ordem.status) ? "Receber" : "Em aberto",
  }));

  const repasses = ordensDetalhadas.map((ordem) => ({
    id: ordem.id,
    tecnico: ordem.tecnicoNome,
    os: ordem.codigo,
    categoria: ordem.categoria,
    percentual: ordem.percentualRepasse,
    valor: ordem.valorRepasse,
    status: ["Finalizada", "Entregue"].includes(ordem.status) ? "Liberado" : "Aguardando",
  }));

  const empresaAtual = empresa[0] || null;
  const aliquotaImposto = Number(empresaAtual?.aliquotaImposto || 0);
  const totalReceber = contasReceber.reduce((sum, item) => sum + item.valor, 0);
  const totalPagar = contasPagar.reduce((sum, item) => sum + Number(item.valor), 0);
  const totalRepasse = repasses.reduce((sum, item) => sum + item.valor, 0);
  const custoProdutosEmpresa = ordensDetalhadas.reduce((sum, item) => sum + Number(item.valorPecaEmpresa || 0), 0);
  const impostoEstimado = totalReceber * (aliquotaImposto / 100);
  const receitaLiquida = totalReceber - impostoEstimado - totalRepasse - totalPagar - custoProdutosEmpresa;
  const faturamentoConcluido = ordensDetalhadas.filter((item) => ["Finalizada", "Entregue"].includes(item.status)).reduce((sum, item) => sum + item.valorTotal, 0);
  const ticketMedio = ordensDetalhadas.length ? ordensDetalhadas.reduce((sum, item) => sum + item.valorTotal, 0) / ordensDetalhadas.length : 0;
  const statusCounts = ["Orcamento", "Aberta", "Em andamento", "Aguardando peca", "Finalizada", "Entregue"]
    .map((status) => ({ status, total: ordensDetalhadas.filter((item) => item.status === status).length }))
    .filter((item) => item.total > 0);

  const receitaPorCategoriaMap = new Map();
  ordensDetalhadas.forEach((item) => {
    receitaPorCategoriaMap.set(item.categoria, (receitaPorCategoriaMap.get(item.categoria) || 0) + item.valorTotal);
  });

  const monthlyMap = new Map();
  for (let index = 5; index >= 0; index -= 1) {
    const date = new Date();
    date.setMonth(date.getMonth() - index);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    monthlyMap.set(key, { key, label: date.toLocaleDateString("pt-BR", { month: "short" }), valor: 0 });
  }
  ordensDetalhadas.forEach((ordem) => {
    const key = String(ordem.dataEntrada || "").slice(0, 7);
    if (monthlyMap.has(key)) monthlyMap.get(key).valor += ordem.valorTotal;
  });

  const ordemById = new Map(ordensDetalhadas.map((item) => [item.id, item]));
  const repassesDetalhados = repassesLancados.map((item) => {
    const tecnico = tecnicoById.get(item.tecnicoId);
    const ordem = item.ordemId ? ordemById.get(item.ordemId) : null;
    return {
      ...item,
      tecnicoNome: tecnico?.nome || "-",
      ordemCodigo: ordem?.codigo || "-",
    };
  });

  return {
    entidades: { empresa, clientes, tecnicos, equipamentos, ordens, contasPagar, notasEntrada, repasses: repassesLancados, usuarios },
    ordensDetalhadas,
    contasReceber,
    repasses,
    repassesDetalhados,
    historicoRepasses: repassesDetalhados.slice(0, 10),
    dashboard: {
      kpis: {
        ordens: ordensDetalhadas.length,
        concluidas: ordensDetalhadas.filter((item) => ["Finalizada", "Entregue"].includes(item.status)).length,
        receitaPrevista: totalReceber,
        aliquotaImposto,
        impostoEstimado,
        repasseTotal: totalRepasse,
        custoProdutosEmpresa,
        ticketMedio,
        despesasPendentes: contasPagar.filter((item) => item.status === "Pendente").length,
        saldoOperacional: totalReceber - impostoEstimado - totalPagar - totalRepasse,
        receitaLiquida,
        faturamentoConcluido,
        usuariosAtivos: usuarios.filter((item) => item.ativo).length,
      },
      statusCounts,
      receitaPorCategoria: [...receitaPorCategoriaMap.entries()].map(([categoria, valor]) => ({ categoria, valor })),
      fluxoMensal: [...monthlyMap.values()],
      circulos: [
        { label: "Receber", valor: totalReceber },
        { label: "Pagar", valor: totalPagar },
        { label: "Repasses", valor: totalRepasse },
      ],
    },
  };
}

async function getDashboardSnapshotForUser(user) {
  const snapshot = applyUserScopeToSnapshot(await getDashboardSnapshot(), user);
  const permissions = permissionsForRole(user?.role);
  const canRead = (resource) => (permissions.resources[resource] || []).includes("read");

  return {
    ...snapshot,
    printCompany: snapshot.entidades.empresa?.[0] || null,
    entidades: {
      empresa: canRead("empresa") ? snapshot.entidades.empresa : [],
      clientes: canRead("clientes") ? snapshot.entidades.clientes : [],
      tecnicos: canRead("tecnicos") ? snapshot.entidades.tecnicos : [],
      equipamentos: canRead("equipamentos") ? snapshot.entidades.equipamentos : [],
      ordens: canRead("ordens") ? snapshot.entidades.ordens : [],
      contasPagar: canRead("contasPagar") ? snapshot.entidades.contasPagar : [],
      notasEntrada: canRead("notasEntrada") ? snapshot.entidades.notasEntrada : [],
      repasses: canRead("repasses") ? snapshot.entidades.repasses : [],
      usuarios: canRead("usuarios") ? snapshot.entidades.usuarios : [],
    },
    ordensDetalhadas: canRead("ordens") ? snapshot.ordensDetalhadas : [],
    contasReceber: canRead("ordens") ? snapshot.contasReceber : [],
    repasses: canRead("repasses") ? snapshot.repasses : [],
    repassesDetalhados: canRead("repasses") ? snapshot.repassesDetalhados : [],
    historicoRepasses: canRead("repasses") ? snapshot.historicoRepasses : [],
    dashboard: permissions.sections.includes("dashboard") ? snapshot.dashboard : {
      kpis: { ordens: 0, concluidas: 0, receitaPrevista: 0, aliquotaImposto: 0, impostoEstimado: 0, repasseTotal: 0, custoProdutosEmpresa: 0, ticketMedio: 0, despesasPendentes: 0, saldoOperacional: 0, receitaLiquida: 0, faturamentoConcluido: 0, usuariosAtivos: 0 },
      statusCounts: [],
      receitaPorCategoria: [],
      fluxoMensal: [],
      circulos: [],
    },
  };
}

module.exports = {
  initDatabase,
  getDashboardSnapshot,
  getDashboardSnapshotForUser,
  listRecords,
  createRecord,
  updateRecord,
  deleteRecord,
  syncRepasseForOrder,
  authenticateUser,
  getSessionUser,
  deleteSession,
  permissionsForRole,
  hasPermission,
  hashPassword,
  applyUserScopeToSnapshot,
  clientMatchesUserScope,
  userScopeMode,
};
