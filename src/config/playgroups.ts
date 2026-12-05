/**
 * Chave dos playgroups. Desligada (o padrão), a API se comporta exatamente
 * como antes da feature: partidas, ranking e Regras da Casa continuam globais
 * e as rotas de playgroup recusam escrita.
 *
 * Lida na hora do uso, e não no topo do arquivo, pelo mesmo motivo do
 * `getJwtSecret`: o dotenv roda depois que os módulos são carregados. Também
 * deixa os testes ligarem e desligarem a chave sem reiniciar a app.
 */
export function isPlaygroupsEnforced(): boolean {
    return process.env.PLAYGROUPS_ENFORCED === "true";
}
