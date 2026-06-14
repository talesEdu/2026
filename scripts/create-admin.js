const { randomUUID } = require("node:crypto");
const { Pool } = require("pg");
require("../src/load-env");
const { hashPassword } = require("../src/database");

const username = process.argv[2] || "admin.resgate";
const password = process.argv[3] || "Resgate@2026!GM";
const nome = process.argv[4] || "Administrador Resgate";

async function main() {
  const ssl = process.env.PGSSLMODE === "disable" || !process.env.PGSSLMODE ? false : { rejectUnauthorized: false };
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

  try {
    const existing = await pool.query(
      "SELECT id, username, role, ativo FROM usuarios WHERE LOWER(username) = LOWER($1) LIMIT 1",
      [username]
    );

    if (existing.rowCount) {
      console.log(JSON.stringify({
        created: false,
        message: "Usuario ja existe.",
        user: existing.rows[0],
      }, null, 2));
      return;
    }

    const result = await pool.query(
      `INSERT INTO usuarios (id, nome, username, role, cidade, rota, password_hash, ativo)
       VALUES ($1, $2, $3, 'admin', '', '', $4, TRUE)
       RETURNING id, nome, username, role, ativo`,
      [randomUUID(), nome, username, hashPassword(password)]
    );

    console.log(JSON.stringify({
      created: true,
      credentials: { username, password },
      user: result.rows[0],
    }, null, 2));
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
