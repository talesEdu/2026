CREATE TABLE IF NOT EXISTS clientes (
  id UUID PRIMARY KEY,
  nome TEXT NOT NULL,
  telefone TEXT NOT NULL,
  email TEXT DEFAULT '',
  documento TEXT DEFAULT '',
  cidade TEXT DEFAULT '',
  endereco TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS tecnicos (
  id UUID PRIMARY KEY,
  nome TEXT NOT NULL,
  telefone TEXT NOT NULL,
  especialidade TEXT DEFAULT '',
  percentual NUMERIC(10,2) NOT NULL DEFAULT 0,
  pix TEXT DEFAULT ''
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
  valor_peca NUMERIC(12,2) NOT NULL DEFAULT 0,
  data_entrada DATE NOT NULL,
  previsao DATE,
  descricao TEXT DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS contas_pagar (
  id UUID PRIMARY KEY,
  descricao TEXT NOT NULL,
  categoria TEXT DEFAULT '',
  valor NUMERIC(12,2) NOT NULL DEFAULT 0,
  vencimento DATE NOT NULL,
  status TEXT NOT NULL
);
