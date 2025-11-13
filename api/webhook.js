// api/webhook.js
import { getPool } from "./db.js";

const UUID_RE =
  /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const body = req.body?.queryResult || {};
    const params = body.parameters || {};
    const queryText = body.queryText || "";

    // 1) Extrair ID do utente
    let id = (params.id_utente || params.utente_id || "").trim();
    if (!id) {
      const match = UUID_RE.exec(queryText);
      if (match) id = match[0];
    }

    if (!id) {
      return res.status(200).json({
        fulfillmentText: "Por favor indica o ID do utente (UUID)."
      });
    }
    if (!UUID_RE.test(id)) {
      return res.status(200).json({
        fulfillmentText: `O ID '${id}' não parece válido (deve ser UUID).`
      });
    }

    // 2) Confirmar se o utente existe
    const pool = getPool();
    const [exists] = await pool.query(
      "SELECT 1 FROM correspondencia WHERE id_utente = ? LIMIT 1",
      [id]
    );
    if (!exists.length) {
      return res.status(200).json({
        fulfillmentText: `Não encontrei o utente ${id} na base de dados.`
      });
    }

    // 3) Top 5 cuidadores (sem competências)
    const sql = `
      WITH req AS (
        SELECT DISTINCT competencia
        FROM correspondencia
        WHERE id_utente = ? AND UPPER(necessidade) = 'SIM'
      ),
      cg AS (
        SELECT
          c.id_cuidador,
          COUNT(DISTINCT c.competencia) AS n_ok
        FROM correspondencia c
        JOIN req r ON r.competencia = c.competencia
        WHERE c.id_utente = ? AND UPPER(c.correspondencia) = 'SIM'
        GROUP BY c.id_cuidador
      ),
      req_total AS (SELECT COUNT(*) AS n_req FROM req)
      SELECT
        cu.id    AS id_cuidador,
        cu.nome  AS nome,
        cu.phone AS phone,
        cg.n_ok  AS n_ok,
        rt.n_req AS n_req
      FROM cg
      JOIN cuidador cu ON cu.id = cg.id_cuidador
      JOIN req_total rt
      ORDER BY cg.n_ok DESC, cu.nome ASC
      LIMIT 5;
    `;

    const [rows] = await pool.query(sql, [id, id]);

    if (!rows.length) {
      return res.status(200).json({
        fulfillmentText: `Não foram encontrados cuidadores para o utente ${id}.`
      });
    }

    // 4) Resposta só com os 5 melhores (nome/ID/telefone)
    const linhas = rows.map((r, i) => {
      const tel = r.phone ? `, Tel: ${r.phone}` : "";
      // Mostro também o score (n_ok/n_req) sem listar competências
      return `${i + 1}. ${r.nome} (ID: ${r.id_cuidador}${tel}) — ${r.n_ok}/${r.n_req}`;
    });

    const resposta =
      `Top 5 cuidadores para o utente ${id}:\n` + linhas.join("\n");

    return res.status(200).json({ fulfillmentText: resposta });
  } catch (err) {
    console.error("Erro no webhook:", err);
    return res
      .status(200)
      .json({ fulfillmentText: "Ocorreu um erro ao procurar cuidadores." });
  }
}
