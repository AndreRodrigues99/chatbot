// api/db.js
import mysql from "mysql2/promise";

let pool;

function sslConfig() {
  // SSL opcional: se o provider exige, ativa via envs
  if (String(process.env.MYSQL_SSL || "").toLowerCase() === "true") {
    const ca = process.env.MYSQL_CA_CERT;
    return ca
      ? { ssl: { rejectUnauthorized: true, ca } }   // com CA fornecido
      : { ssl: { rejectUnauthorized: false } };     // sem CA (menos seguro, só se o provider permitir)
  }
  return {};
}

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.MYSQL_HOST,
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      database: process.env.MYSQL_DB,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      charset: "utf8mb4_general_ci",
      ...sslConfig()
    });
  }
  return pool;
}
