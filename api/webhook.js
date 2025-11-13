export default async function handler(req, res) {
  const body = req.body?.queryResult || {};
  const nome = body.parameters?.nome;
  const cidade = body.parameters?.cidade;

  res.status(200).json({
    fulfillmentText: `Olá ${nome || "amigo"}! Parece que és de ${cidade || "um sítio bonito"} 😊`
  });
}
