// api/webhook.js
import { getPool } from "./db.js";

const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;

// Tolerância: aceita UUID sem hífens ou com espaços e re-formata
function normalizeUuid(raw = "") {
  const hex = (raw || "").replace(/[^0-9a-fA-F]/g, ""); // remove tudo exceto hex
  if (hex.length === 32) {
    // insere hífens 8-4-4-4-12
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20)
    ].join("-");
  }
  // se já tem hífens no formato certo, devolve como está
  const trimmed = (raw || "").trim();
  return UUID_RE.test(trimmed) ? trimmed : "";
}

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const body = req.body?.queryResult || {};
    const params = body.parameters || {};
    const queryText = body.queryText || "";

    // 1) Extrair e normalizar o ID do utente
    let id = params.id_utente || params.utente_id || "";
    if (!id) {
      const m = UUID_RE.exec(queryText);
      if (m) id = m[0];
      else id = queryText; // pode vir sem hífens; tentamos normalizar abaixo
    }
    id = normalizeUuid(String(id));

    // 2) Se for vazio ou inválido → mensagem de ID inválido
    if (!id || !UUID_RE.test(id)) {
      return res.status(200).json({
        fulfillmentText:
          "O ID do utente não é válido. Verifica se escreveste corretamente o UUID (ex.: 123e4567-e89b-12d3-a456-426614174000)."
      });
    }

    const pool = getPool();

    // 3) Verificar se o ID existe na base de dados
    const [exists] = await pool.query(
      "SELECT 1 FROM correspondencia WHERE id_utente = ? LIMIT 1",
      [id]
    );
    if (!exists.length) {
      // 👉 ESTA É A RESPOSTA QUE PEDISTE PARA “NÃO EXISTE”
      return res.status(200).json({
        fulfillmentText: `Não encontrei o utente ${id}. Confirma o código e tenta novamente.`
      });
    }

    // 4) (resto da tua lógica) — buscar Top 5 e responder
    // ... o teu SQL/ordenar/formatar como preferires ...
    // Exemplo mínimo (sem competências, só nome/ID/telefone + score):
    const sql = `
      WITH req AS (
        SELECT DISTINCT competencia
        FROM correspondencia
        WHERE id_utente = ? AND UPPER(necessidade) = 'SIM'
      ),
      cg AS (
        SELECT c.id_cuidador, COUNT(DISTINCT c.competencia) AS n_ok
        FROM correspondencia c
        JOIN req r ON r.competencia = c.competencia
        WHERE c.id_utente = ? AND UPPER(c.correspondencia) = 'SIM'
        GROUP BY c.id_cuidador
      ),
      req_total AS (SELECT COUNT(*) AS n_req FROM req)
      SELECT cu.id, cu.nome, cu.phone, cg.n_ok, rt.n_req
      FROM cg
      JOIN cuidador cu ON cu.id = cg.id_cuidador
      JOIN req_total rt
      ORDER BY cg.n_ok DESC, cu.nome ASC
      LIMIT 5;
    `;
    const [rows] = await pool.query(sql, [id, id]);

    if (!rows.length) {
      return res.status(200).json({
        fulfillmentText: `Não foram encontrados cuidadores correspondentes ao utente ${id}.`
      });
    }

    const linhas = rows.map((r, i) =>
      `${i + 1}. ${r.nome} (ID: ${r.id}${r.phone ? `, Tel: ${r.phone}` : ""}) — ${r.n_ok}/${r.n_req}`
    );
    const resposta = `Top 5 cuidadores para o utente ${id}:\n` + linhas.join("\n");

    return res.status(200).json({ fulfillmentText: resposta });
  } catch (err) {
    console.error("Erro no webhook:", err);
    return res
      .status(200)
      .json({ fulfillmentText: "Ocorreu um erro ao procurar cuidadores." });
  }
}
