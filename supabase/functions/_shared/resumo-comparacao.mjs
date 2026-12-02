// ── COMPARAÇÃO COM O RESUMO SEMANAL ANTERIOR ─────────────────────────
// O resumo semanal recalcula tudo do zero; para não repetir a mesma
// lista todas as semanas, compara-se com a "fotografia" guardada no
// envio anterior (tabela resumos_semanais):
//   - novos:      críticos agora que não estavam no envio anterior
//   - continuam:  já estavam — com a data em que foram vistos pela
//                 primeira vez, para dizer há quanto tempo estão por resolver
//   - resolvidos: estavam e já não estão (troca registada, normalmente)
// Ficheiro .mjs (JS puro) para ser importado pelo Deno e pelos testes Node.

// Chave estável de um pneu crítico: tabela de origem + id do registo.
export function chavePneu(origem, id) {
  return origem + ':' + id;
}

const DIA_MS = 24 * 60 * 60 * 1000;

// criticos: [{ chave, ...dados para mostrar }]
// anterior: fotografia guardada ({ criticos: { chave: 'AAAA-MM-DD' (primeira vez visto) }, totais }) ou null
// hoje:     'AAAA-MM-DD'
export function compararComAnterior(criticos, anterior, hoje) {
  const vistosAntes = (anterior && anterior.criticos) || {};
  const agora = {};
  const novos = [];
  const continuam = [];

  criticos.forEach(p => {
    if (vistosAntes[p.chave]) {
      agora[p.chave] = vistosAntes[p.chave];
      const semanas = Math.floor((Date.parse(hoje) - Date.parse(vistosAntes[p.chave])) / (7 * DIA_MS));
      continuam.push({ ...p, desde: vistosAntes[p.chave], semanas });
    } else {
      agora[p.chave] = hoje;
      novos.push(p);
    }
  });

  const resolvidos = Object.keys(vistosAntes).filter(k => !agora[k]).length;
  continuam.sort((a, b) => b.semanas - a.semanas);

  return {
    primeiroEnvio: !anterior,
    novos,
    continuam,
    resolvidos,
    continuamHaMaisDe4Semanas: continuam.filter(p => p.semanas >= 4).length,
    // A guardar como fotografia deste envio.
    fotografia: agora,
  };
}

// Diferença face ao envio anterior (null quando não há termo de comparação).
export function delta(atual, anterior) {
  return anterior == null ? null : atual - anterior;
}
