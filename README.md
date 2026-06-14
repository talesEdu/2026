# Grupo Moreira

Sistema full stack local para gestao de assistencia tecnica de lava e seca, maquinas de lavar e ar-condicionados, agora com PostgreSQL.

## Recursos

- cadastro de clientes
- cadastro de tecnicos com percentual de repasse
- cadastro de equipamentos por cliente
- ordens de servico com status, pecas, tecnico e valores
- contas a pagar
- contas a receber geradas pelas ordens
- controle de repasses dos tecnicos
- dashboard operacional e financeiro
- edicao e exclusao de registros

## Estrutura

- `server.js`: servidor HTTP e API REST
- `src/database.js`: conexao PostgreSQL, seed e operacoes SQL
- `sql/schema.sql`: schema de referencia
- `public/`: frontend da aplicacao
- `.env.example`: variaveis de ambiente esperadas

## Configurar PostgreSQL

1. Crie um banco chamado `grupo_moreira`.
2. Copie `.env.example` para `.env`.
3. Ajuste as credenciais no arquivo `.env`.
4. O sistema cria as tabelas automaticamente ao iniciar.
5. Se o banco estiver vazio, ele insere dados iniciais de exemplo.

## Executar

1. Instale a dependencia com `npm.cmd install`.
2. Configure `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER` e `PGPASSWORD` no `.env`.
3. Rode `node server.js`.
4. Acesse `http://127.0.0.1:3000`.

## Login inicial

- `admin` / `Admin@12345`
- `atendimento` / `Atendimento@123`
- `financeiro` / `Financeiro@123`

## Perfis

- `admin`: acesso total
- `atendimento`: clientes, equipamentos e ordens
- `financeiro`: dashboard, leitura operacional e financeiro
- `tecnico`: leitura de dashboard e ordens

## Backup

1. Rode `powershell -ExecutionPolicy Bypass -File .\scripts\backup-postgres.ps1`.
2. O arquivo SQL sera salvo na pasta `backups/`.

## Restaurar backup

1. Crie o banco vazio, se necessario.
2. Rode `psql -U postgres -h 127.0.0.1 -d grupo_moreira -f .\backups\arquivo.sql`.

## Observacoes

- O frontend continua igual, mas agora os dados saem do PostgreSQL.
