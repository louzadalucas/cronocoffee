export interface NivelInfo {
  nome: string;
  minPreparos: number;
  minAvaliacoes: number;
}

export const NIVEIS: NivelInfo[] = [
  { nome: 'Iniciante', minPreparos: 0, minAvaliacoes: 0 },
  { nome: 'Explorador', minPreparos: 5, minAvaliacoes: 2 },
  { nome: 'Barista de Casa', minPreparos: 15, minAvaliacoes: 5 },
  { nome: 'Especialista', minPreparos: 40, minAvaliacoes: 15 },
  { nome: 'Mestre do Coado', minPreparos: 100, minAvaliacoes: 40 },
];

export function calcularNivel(totalPreparos: number, totalAvaliacoes: number) {
  let indiceAtual = 0;

  for (let i = 0; i < NIVEIS.length; i++) {
    if (
      totalPreparos >= NIVEIS[i].minPreparos &&
      totalAvaliacoes >= NIVEIS[i].minAvaliacoes
    ) {
      indiceAtual = i;
    }
  }

  const atual = NIVEIS[indiceAtual];
  const proximo = NIVEIS[indiceAtual + 1] ?? null;

  return {
    atual,
    proximo,
    preparosFaltando: proximo ? Math.max(0, proximo.minPreparos - totalPreparos) : 0,
    avaliacoesFaltando: proximo ? Math.max(0, proximo.minAvaliacoes - totalAvaliacoes) : 0,
  };
}