// api/webhook.js
import { getPool } from "./db.js";

const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const body = req.body?.queryResult || {};
    const params = body.parameters || {};
    const queryText = body.queryText || "";

    // 1️⃣ Extrair ID do utente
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

    // 2️⃣ Confirmar utente na base de dados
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

    // 3️⃣ Query dos 5 melhores cuidadores (MySQL 8+)
    const sql = `
      WITH req AS (
        SELECT DISTINCT competencia
        FROM correspondencia
        WHERE id_utente = ? AND UPPER(necessidade) = 'SIM'
      ),
      cg AS (
        SELECT c.id_cuidador,
               COUNT(DISTINCT c.competencia) AS n_ok,
               GROUP_CONCAT(DISTINCT c.competencia ORDER BY c.competencia) AS comp_ok
        FROM correspondencia c
        JOIN req r ON r.competencia = c.competencia
        WHERE c.id_utente = ? AND UPPER(c.correspondencia) = 'SIM'
        GROUP BY c.id_cuidador
      ),
      req_total AS (SELECT COUNT(*) AS n_req FROM req)
      SELECT cu.id AS id_cuidador,
             cu.nome,
             cu.phone,
             cg.n_ok,
             cg.comp_ok,
             rt.n_req,
             (SELECT GROUP_CONCAT(r2.competencia ORDER BY r2.competencia) FROM req r2) AS comp_req
      FROM cg
      JOIN cuidador cu ON cu.id = cg.id_cuidador
      JOIN req_total rt
      ORDER BY cg.n_ok DESC, cu.nome ASC
      LIMIT 5;
    `;

    const [rows] = await pool.query(sql, [id, id]);

    // 4️⃣ Montar resposta
    if (!rows.length) {
      return res.status(200).json({
        fulfillmentText: `Não foram encontrados cuidadores para o utente ${id}.`
      });
    }

    const compReq = (rows[0].comp_req || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    const linhas = rows.map((r, i) => {
      const ok = (r.comp_ok || "")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
      const falta = compReq.filter(c => !ok.includes(c));
      return `${i + 1}. ${r.nome} — cumpre ${ok.length}/${r.n_req}${
        ok.length ? ` [${ok.join(", ")}]` : ""
      }${falta.length ? ` | falta: ${falta.join(", ")}` : ""}`;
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
