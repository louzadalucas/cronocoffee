import { useState, useMemo, useEffect } from 'react';
import type { FormEvent } from 'react';
import type { Avaliacao, PerfilExtracao } from './types';

interface AvaliacoesProps {
  avaliacoes: Avaliacao[];
  onAdicionarAvaliacao: (avaliacao: Avaliacao) => Promise<void> | void;
  onExcluirAvaliacao?: (avaliacaoId: string | number) => Promise<boolean> | void;
  usuarioId?: string | null;
  autorNome?: string;
  moedorPadrao?: string | null;
  mostrarTitulo?: boolean;
  sinalAbrirFormulario?: number;
}

const TORRAS = [
  'Clara',
  'Média-clara',
  'Média',
  'Média-escura',
  'Escura',
];

const CONFIG_PERFIL: Record<
  PerfilExtracao,
  {
    rotulo: string;
    subrotulo: string;
    cor: string;
    fundo: string;
    borda: string;
    barra: string;
    dica: string;
  }
> = {
  acido: {
    rotulo: 'Ácido',
    subrotulo: 'subextraído',
    cor: 'var(--terracota)',
    fundo: 'var(--terracota-fundo)',
    borda: 'var(--terracota-borda)',
    barra: 'var(--terracota)',
    dica: 'Ficou ácido, azedo ou aguado demais? Na próxima, tente afinar levemente a moagem, subir 1–2 °C na água ou aumentar um pouco o tempo de contato.',
  },
  equilibrado: {
    rotulo: 'Equilibrado',
    subrotulo: 'no ponto',
    cor: '#255c3c',
    fundo: '#edf5ef',
    borda: '#a5c7b2',
    barra: '#3f6b50',
    dica: 'Boa extração! Mantenha essa regulagem como referência e anote o grão e o moedor para repetir depois.',
  },
  amargo: {
    rotulo: 'Amargo',
    subrotulo: 'superextraído',
    cor: 'var(--perigo)',
    fundo: 'var(--perigo-fundo)',
    borda: 'var(--perigo-borda)',
    barra: 'var(--perigo)',
    dica: 'Ficou amargo, seco ou adstringente? Na próxima, tente engrossar levemente a moagem, baixar 1–2 °C na água ou reduzir a agitação.',
  },
};

const PERFIS_ORDEM: PerfilExtracao[] = ['acido', 'equilibrado', 'amargo'];

const TEMAS_COMENTARIO: { rotulo: string; termos: string[] }[] = [
  {
    rotulo: 'Doçura',
    termos: ['doce', 'docura', 'docinho', 'mel', 'caramelo', 'chocolate', 'rapadura'],
  },
  {
    rotulo: 'Corpo presente',
    termos: ['encorpado', 'encorpada', 'corpo', 'cremoso', 'cremosa', 'denso', 'densa', 'aveludado'],
  },
  {
    rotulo: 'Perfil leve / limpo',
    termos: ['leve', 'limpo', 'limpa', 'suave', 'floral', 'delicado', 'delicada', 'cha'],
  },
  {
    rotulo: 'Frutado / cítrico',
    termos: ['frutado', 'frutada', 'citrico', 'citrica', 'frutas', 'brilhante', 'suculento'],
  },
  {
    rotulo: 'Ajuste: afinar moagem',
    termos: ['afinei', 'afinar', 'mais fina', 'mais fino'],
  },
  {
    rotulo: 'Ajuste: engrossar moagem',
    termos: ['engrossei', 'engrossar', 'mais grossa', 'mais grosso'],
  },
  {
    rotulo: 'Escoamento rápido',
    termos: ['passou rapido', 'muito rapido', 'escoou rapido', 'rapido demais'],
  },
  {
    rotulo: 'Escoamento lento / entupiu',
    termos: ['demorou', 'entupiu', 'empacou', 'lento demais', 'passou devagar', 'muito lento'],
  },
  {
    rotulo: 'Ajuste de temperatura',
    termos: ['temperatura', 'mais quente', 'mais fria', 'baixei a agua', 'subi a agua'],
  },
  {
    rotulo: 'Bypass citado',
    termos: ['bypass', 'agua na jarra', 'diluir', 'dilui'],
  },
];

function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function mencionaTermoSemNegacao(textoNorm: string, termos: string[]): boolean {
  for (const termo of termos) {
    const escapado = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escapado}\\b`, 'g');
    let match: RegExpExecArray | null;

    while ((match = regex.exec(textoNorm)) !== null) {
      const trechoAnterior =
        textoNorm
          .slice(Math.max(0, match.index - 35), match.index)
          .split(/[.,;!?]/)
          .pop() ?? '';

      const palavrasAntes = trechoAnterior.trim().split(/\s+/).slice(-3);
      const negado = palavrasAntes.some((palavra) =>
        ['nao', 'sem', 'nem', 'nada', 'zero'].includes(palavra)
      );

      if (!negado) return true;
    }
  }
  return false;
}

function maisFrequente(valores: (string | undefined)[]): { valor: string; count: number } | null {
  const contagem = new Map<string, { valor: string; count: number }>();

  for (const bruto of valores) {
    const limpo = bruto?.trim();
    if (!limpo) continue;
    const chave = normalizarTexto(limpo);
    const atual = contagem.get(chave);
    if (atual) {
      atual.count += 1;
    } else {
      contagem.set(chave, { valor: limpo, count: 1 });
    }
  }

  let vencedor: { valor: string; count: number } | null = null;
  for (const item of contagem.values()) {
    if (!vencedor || item.count > vencedor.count) {
      vencedor = item;
    }
  }
  return vencedor;
}

function gerarSintese(avaliacoes: Avaliacao[]) {
  if (avaliacoes.length === 0) return null;

  const total = avaliacoes.length;
  const mediaNota = avaliacoes.reduce((soma, av) => soma + av.nota, 0) / total;

  const contagemPerfil: Record<PerfilExtracao, number> = {
    acido: 0,
    equilibrado: 0,
    amargo: 0,
  };

  for (const av of avaliacoes) {
    if (av.perfilExtracao) {
      contagemPerfil[av.perfilExtracao] += 1;
    }
  }

  const totalComPerfil =
    contagemPerfil.acido + contagemPerfil.equilibrado + contagemPerfil.amargo;

  let resumoExtracao = '';
  let dicaGeral = '';

  if (totalComPerfil === 0) {
    resumoExtracao =
      'Ainda não há marcações no Ciclo da Xícara (ácido, equilibrado ou amargo) para diagnosticar o perfil de extração.';
  } else {
    const ordenados = [...PERFIS_ORDEM].sort(
      (a, b) => contagemPerfil[b] - contagemPerfil[a]
    );
    const lider = ordenados[0];
    const segundo = ordenados[1];
    const qtdLider = contagemPerfil[lider];
    const qtdSegundo = contagemPerfil[segundo];

    if (qtdLider > qtdSegundo) {
      const pct = Math.round((qtdLider / totalComPerfil) * 100);
      if (lider === 'equilibrado') {
        resumoExtracao = `${pct}% dos relatos no Ciclo da Xícara apontam resultado equilibrado.`;
        dicaGeral = 'Receita bem calibrada na média da comunidade.';
      } else if (lider === 'acido') {
        resumoExtracao = `${pct}% dos relatos no Ciclo da Xícara tendem à acidez (subextração).`;
        dicaGeral = 'Dica: experimente afinar levemente a moagem ou subir 1–2 °C na água.';
      } else {
        resumoExtracao = `${pct}% dos relatos no Ciclo da Xícara tendem ao amargor (sobre-extração).`;
        dicaGeral = 'Dica: experimente engrossar levemente a moagem ou baixar 1–2 °C na água.';
      }
    } else if (
      contagemPerfil.acido === contagemPerfil.equilibrado &&
      contagemPerfil.equilibrado === contagemPerfil.amargo
    ) {
      resumoExtracao =
        'Os relatos no Ciclo da Xícara estão bem divididos entre ácido, equilibrado e amargo.';
      dicaGeral = 'O resultado varia bastante conforme moedor, grão e torra.';
    } else {
      const empatados = ordenados.filter((p) => contagemPerfil[p] === qtdLider);
      if (empatados.includes('acido') && empatados.includes('amargo')) {
        resumoExtracao =
          'Resultados divididos entre ácido e amargo — pode variar bastante conforme a regulagem do moedor.';
      } else if (empatados.includes('equilibrado') && empatados.includes('acido')) {
        resumoExtracao =
          'Empate entre equilibrado e ácido — quem achar acidez alta pode testar moer um pouco mais fino.';
      } else {
        resumoExtracao =
          'Empate entre equilibrado e amargo — quem sentir amargor pode testar moer um pouco mais grosso.';
      }
    }
  }

  let fraseNota = '';
  if (total === 1) {
    fraseNota = `Baseado em 1 avaliação (${mediaNota.toFixed(1)}/5) — mais relatos ajudam a confirmar o padrão.`;
  } else if (mediaNota >= 4.3) {
    fraseNota = `Muito bem avaliada (${mediaNota.toFixed(1)}/5 em ${total} relatos).`;
  } else if (mediaNota >= 3.5) {
    fraseNota = `Bem aceita pela comunidade (${mediaNota.toFixed(1)}/5 em ${total} relatos).`;
  } else if (mediaNota >= 2.5) {
    fraseNota = `Resultados mistos (${mediaNota.toFixed(1)}/5 em ${total} relatos).`;
  } else {
    fraseNota = `Pede ajustes (${mediaNota.toFixed(1)}/5 em ${total} relatos).`;
  }

  const contagemTemas = TEMAS_COMENTARIO.map((tema) => {
    let count = 0;
    for (const av of avaliacoes) {
      if (!av.comentario) continue;
      if (mencionaTermoSemNegacao(normalizarTexto(av.comentario), tema.termos)) {
        count += 1;
      }
    }
    return { rotulo: tema.rotulo, count };
  })
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const torraTop = maisFrequente(avaliacoes.map((a) => a.torra));
  const moedorTop = maisFrequente(avaliacoes.map((a) => a.moedorUsado));
  const graoTop = maisFrequente(avaliacoes.map((a) => a.grao));

  return {
    total,
    mediaNota,
    fraseNota,
    contagemPerfil,
    totalComPerfil,
    resumoExtracao,
    dicaGeral,
    temas: contagemTemas,
    torraTop,
    moedorTop,
    graoTop,
  };
}

const estiloInputForm = {
  padding: '9px 10px',
  borderRadius: '8px',
  border: '1px solid var(--borda-forte)',
  backgroundColor: 'var(--papel)',
  color: 'var(--nanquim)',
  fontFamily: 'var(--fonte-texto)',
  fontSize: '0.9rem',
  colorScheme: 'light' as const,
};

export function Avaliacoes({
  avaliacoes,
  onAdicionarAvaliacao,
  onExcluirAvaliacao,
  usuarioId,
  autorNome,
  moedorPadrao,
  mostrarTitulo = true,
  sinalAbrirFormulario = 0,
}: AvaliacoesProps) {
  const [nota, setNota] = useState(5);
  const [perfilExtracao, setPerfilExtracao] = useState<PerfilExtracao | null>(null);
  const [grao, setGrao] = useState('');
  const [torra, setTorra] = useState('');
  const [moedorUsado, setMoedorUsado] = useState(moedorPadrao ?? '');
  const [comentario, setComentario] = useState('');
  const [erroForm, setErroForm] = useState('');
  const [publicando, setPublicando] = useState(false);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);

  const [confirmandoExclusaoId, setConfirmandoExclusaoId] = useState<string | number | null>(null);
  const [excluindoId, setExcluindoId] = useState<string | number | null>(null);

  useEffect(() => {
    setMoedorUsado((atual) => (atual ? atual : moedorPadrao ?? ''));
  }, [moedorPadrao]);

  useEffect(() => {
    if (sinalAbrirFormulario > 0) {
      setMostrarFormulario(true);
    }
  }, [sinalAbrirFormulario]);

  const sintese = useMemo(() => gerarSintese(avaliacoes), [avaliacoes]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErroForm('');

    if (!comentario.trim() && !perfilExtracao) {
      setErroForm('Marque o perfil da xícara ou escreva um breve comentário antes de publicar.');
      return;
    }

    const nova: Avaliacao = {
      id: Date.now(),
      autor: autorNome?.trim() || 'Entusiasta',
      nota,
      perfilExtracao: perfilExtracao ?? undefined,
      grao: grao.trim() || undefined,
      torra: torra || undefined,
      moedorUsado: moedorUsado.trim() || undefined,
      comentario: comentario.trim(),
      data: new Date().toLocaleDateString('pt-BR'),
    };

    setPublicando(true);
    try {
      await onAdicionarAvaliacao(nova);
      setNota(5);
      setPerfilExtracao(null);
      setGrao('');
      setTorra('');
      setMoedorUsado(moedorPadrao ?? '');
      setComentario('');
      setMostrarFormulario(false);
    } finally {
      setPublicando(false);
    }
  }

  async function handleConfirmarExclusao(id: string | number) {
    if (!onExcluirAvaliacao) return;
    setExcluindoId(id);
    try {
      await onExcluirAvaliacao(id);
    } finally {
      setExcluindoId(null);
      setConfirmandoExclusaoId(null);
    }
  }

  return (
    <div
      style={{
        marginTop: mostrarTitulo ? '2rem' : '0.75rem',
        paddingTop: mostrarTitulo ? '1.5rem' : 0,
        borderTop: mostrarTitulo ? '1px solid var(--borda)' : 'none',
        textAlign: 'left',
        fontFamily: 'var(--fonte-texto)',
        color: 'var(--nanquim)',
      }}
    >
      {mostrarTitulo && (
        <h3
          style={{
            margin: '0 0 1rem 0',
            fontFamily: 'var(--fonte-titulo)',
            fontSize: '1.25rem',
            fontWeight: 600,
            color: 'var(--nanquim)',
          }}
        >
          Avaliações da comunidade ({avaliacoes.length})
        </h3>
      )}

      {/* SÍNTESE DAS AVALIAÇÕES */}
      {sintese && (
        <div
          style={{
            backgroundColor: 'var(--cartao)',
            border: '1px solid var(--borda)',
            borderRadius: '12px',
            padding: '1rem 1.1rem',
            marginBottom: '1.15rem',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              marginBottom: '0.45rem',
            }}
          >
            <strong
              style={{
                fontFamily: 'var(--fonte-titulo)',
                fontSize: '1.02rem',
                fontWeight: 600,
                color: 'var(--nanquim)',
              }}
            >
              Resumo do que dizem sobre esta receita
            </strong>
            <span
              style={{
                fontFamily: 'var(--fonte-mono)',
                fontSize: '0.84rem',
                fontWeight: 600,
                color: 'var(--terracota)',
              }}
            >
              ★ {sintese.mediaNota.toFixed(1)} / 5 ({sintese.total})
            </span>
          </div>

          <p style={{ margin: '0 0 0.4rem 0', fontSize: '0.88rem', color: 'var(--nanquim-suave)' }}>
            {sintese.fraseNota} {sintese.resumoExtracao}
          </p>

          {sintese.dicaGeral && (
            <p
              style={{
                margin: '0 0 0.75rem 0',
                fontSize: '0.82rem',
                color: 'var(--terracota)',
              }}
            >
              {sintese.dicaGeral}
            </p>
          )}

          {/* BARRA DO CICLO DA XÍCARA */}
          {sintese.totalComPerfil > 0 && (
            <div style={{ marginTop: '0.5rem', marginBottom: '0.8rem' }}>
              <div
                style={{
                  display: 'flex',
                  height: '8px',
                  borderRadius: '999px',
                  overflow: 'hidden',
                  backgroundColor: 'var(--papel-escuro)',
                  marginBottom: '7px',
                }}
              >
                {PERFIS_ORDEM.map((perfil) => {
                  const qtd = sintese.contagemPerfil[perfil];
                  if (qtd === 0) return null;
                  const largura = (qtd / sintese.totalComPerfil) * 100;
                  return (
                    <div
                      key={perfil}
                      style={{
                        width: `${largura}%`,
                        backgroundColor: CONFIG_PERFIL[perfil].barra,
                      }}
                    />
                  );
                })}
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: '12px',
                  flexWrap: 'wrap',
                  fontFamily: 'var(--fonte-mono)',
                  fontSize: '0.74rem',
                  color: 'var(--nanquim-suave)',
                }}
              >
                {PERFIS_ORDEM.map((perfil) => {
                  const qtd = sintese.contagemPerfil[perfil];
                  const pct = Math.round((qtd / sintese.totalComPerfil) * 100);
                  return (
                    <span key={perfil} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <span
                        style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          backgroundColor: CONFIG_PERFIL[perfil].barra,
                          display: 'inline-block',
                        }}
                      />
                      {CONFIG_PERFIL[perfil].rotulo}: {pct}% ({qtd})
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* CONTEXTO MAIS FREQUENTE (SEM CARTÕES ANINHADOS) */}
          {(sintese.torraTop ||
            sintese.moedorTop ||
            (sintese.graoTop && sintese.graoTop.count >= 2)) && (
            <div
              style={{
                display: 'flex',
                gap: '6px',
                flexWrap: 'wrap',
                marginBottom: sintese.temas.length > 0 ? '0.6rem' : 0,
              }}
            >
              {sintese.torraTop && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    backgroundColor: 'transparent',
                    border: '1px solid var(--borda-forte)',
                    borderRadius: '999px',
                    padding: '2px 9px',
                    color: 'var(--nanquim-suave)',
                  }}
                >
                  Torra mais testada: <strong style={{ color: 'var(--nanquim)' }}>{sintese.torraTop.valor}</strong>
                  {sintese.torraTop.count > 1 ? ` (${sintese.torraTop.count}x)` : ''}
                </span>
              )}
              {sintese.moedorTop && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    backgroundColor: 'transparent',
                    border: '1px solid var(--borda-forte)',
                    borderRadius: '999px',
                    padding: '2px 9px',
                    color: 'var(--nanquim-suave)',
                  }}
                >
                  Moedor mais citado: <strong style={{ color: 'var(--nanquim)' }}>{sintese.moedorTop.valor}</strong>
                  {sintese.moedorTop.count > 1 ? ` (${sintese.moedorTop.count}x)` : ''}
                </span>
              )}
              {sintese.graoTop && sintese.graoTop.count >= 2 && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    backgroundColor: 'transparent',
                    border: '1px solid var(--borda-forte)',
                    borderRadius: '999px',
                    padding: '2px 9px',
                    color: 'var(--nanquim-suave)',
                  }}
                >
                  Grão recorrente: <strong style={{ color: 'var(--nanquim)' }}>{sintese.graoTop.valor}</strong> (
                  {sintese.graoTop.count}x)
                </span>
              )}
            </div>
          )}

          {/* TEMAS DETECTADOS NOS COMENTÁRIOS */}
          {sintese.temas.length > 0 && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--nanquim-sutil)' }}>
                Nos comentários:
              </span>
              {sintese.temas.map((tema) => (
                <span
                  key={tema.rotulo}
                  style={{
                    fontSize: '0.74rem',
                    backgroundColor: 'var(--terracota-fundo)',
                    border: '1px solid var(--terracota-borda)',
                    color: 'var(--terracota)',
                    borderRadius: '999px',
                    padding: '2px 8px',
                    fontWeight: 600,
                  }}
                >
                  {tema.rotulo}
                  {sintese.total > 1 ? ` (${tema.count})` : ''}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BOTÃO PARA ABRIR / FECHAR FORMULÁRIO */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          marginBottom: mostrarFormulario ? '0.75rem' : '1rem',
        }}
      >
        <span style={{ fontSize: '0.84rem', color: 'var(--nanquim-sutil)' }}>
          {avaliacoes.length === 0
            ? 'Testou esta receita?'
            : 'Quer registrar como ficou na sua xícara?'}
        </span>
        <button
          type="button"
          onClick={() => {
            setErroForm('');
            setMostrarFormulario((atual) => !atual);
          }}
          style={{
            padding: '7px 12px',
            borderRadius: '8px',
            border: mostrarFormulario ? '1px solid var(--borda-forte)' : 'none',
            backgroundColor: mostrarFormulario ? 'transparent' : 'var(--nanquim)',
            color: mostrarFormulario ? 'var(--nanquim-suave)' : 'var(--cartao)',
            fontWeight: 600,
            fontSize: '0.82rem',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {mostrarFormulario ? 'Fechar formulário' : '+ Avaliar receita'}
        </button>
      </div>

      {/* FORMULÁRIO PARA AVALIAR */}
      {mostrarFormulario && (
        <form
          onSubmit={handleSubmit}
          style={{
            backgroundColor: 'var(--cartao)',
            padding: '1rem',
            borderRadius: '12px',
            border: '1px solid var(--borda)',
            display: 'flex',
            flexDirection: 'column',
            gap: '11px',
            marginBottom: '1.35rem',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <strong style={{ fontSize: '0.86rem', color: 'var(--nanquim)', marginRight: '4px' }}>
                Sua nota:
              </strong>
              {[1, 2, 3, 4, 5].map((estrela) => (
                <button
                  key={estrela}
                  type="button"
                  onClick={() => setNota(estrela)}
                  style={{
                    background: 'none',
                    border: 'none',
                    fontSize: '1.45rem',
                    cursor: 'pointer',
                    padding: '0 2px',
                    color: estrela <= nota ? 'var(--terracota)' : 'var(--borda-forte)',
                  }}
                >
                  ★
                </button>
              ))}
            </div>

            {autorNome && (
              <span style={{ fontSize: '0.78rem', color: 'var(--nanquim-sutil)' }}>
                Publicando como <strong style={{ color: 'var(--nanquim)' }}>{autorNome}</strong>
              </span>
            )}
          </div>

          {/* CICLO DA XÍCARA */}
          <div>
            <span
              style={{
                display: 'block',
                fontSize: '0.84rem',
                fontWeight: 600,
                color: 'var(--nanquim-suave)',
                marginBottom: '6px',
              }}
            >
              Ciclo da Xícara — como ficou a extração? (opcional)
            </span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {PERFIS_ORDEM.map((perfil) => {
                const cfg = CONFIG_PERFIL[perfil];
                const ativo = perfilExtracao === perfil;
                return (
                  <button
                    key={perfil}
                    type="button"
                    onClick={() => setPerfilExtracao(ativo ? null : perfil)}
                    style={{
                      flex: 1,
                      minWidth: '105px',
                      padding: '8px',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      border: ativo ? `1.5px solid ${cfg.barra}` : '1px solid var(--borda-forte)',
                      backgroundColor: ativo ? cfg.fundo : 'var(--papel)',
                      color: ativo ? cfg.cor : 'var(--nanquim-suave)',
                      fontWeight: ativo ? 600 : 500,
                      fontSize: '0.82rem',
                    }}
                  >
                    {cfg.rotulo}
                    <span
                      style={{
                        display: 'block',
                        fontSize: '0.7rem',
                        fontWeight: 400,
                        opacity: 0.85,
                      }}
                    >
                      {cfg.subrotulo}
                    </span>
                  </button>
                );
              })}
            </div>

            {perfilExtracao && (
              <p
                style={{
                  margin: '8px 0 0 0',
                  padding: '2px 0 2px 10px',
                  fontSize: '0.8rem',
                  color: CONFIG_PERFIL[perfilExtracao].cor,
                  borderLeft: `3px solid ${CONFIG_PERFIL[perfilExtracao].barra}`,
                }}
              >
                {CONFIG_PERFIL[perfilExtracao].dica}
              </p>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <input
              type="text"
              placeholder="Grão usado (opcional)"
              value={grao}
              onChange={(e) => setGrao(e.target.value)}
              style={estiloInputForm}
            />
            <select
              value={torra}
              onChange={(e) => setTorra(e.target.value)}
              style={estiloInputForm}
            >
              <option value="">Torra (opcional)</option>
              {TORRAS.map((item) => (
                <option key={item} value={item}>
                  Torra {item}
                </option>
              ))}
            </select>
          </div>

          <input
            type="text"
            placeholder="Moedor usado (opcional, ex: Timemore C2)"
            value={moedorUsado}
            onChange={(e) => setMoedorUsado(e.target.value)}
            style={estiloInputForm}
          />

          <textarea
            rows={2}
            placeholder="Como ficou o café? Precisou ajustar moagem ou temperatura?"
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            style={{
              ...estiloInputForm,
              resize: 'vertical',
            }}
          />

          {erroForm && (
            <p
              style={{
                margin: 0,
                fontSize: '0.82rem',
                color: 'var(--perigo)',
                backgroundColor: 'var(--perigo-fundo)',
                border: '1px solid var(--perigo-borda)',
                padding: '8px 10px',
                borderRadius: '8px',
              }}
            >
              {erroForm}
            </p>
          )}

          <button
            type="submit"
            disabled={publicando}
            style={{
              alignSelf: 'flex-end',
              padding: '8px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--nanquim)',
              color: 'var(--cartao)',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: publicando ? 'wait' : 'pointer',
            }}
          >
            {publicando ? 'Publicando...' : 'Publicar avaliação'}
          </button>
        </form>
      )}

      {/* LISTA DE AVALIAÇÕES */}
      {avaliacoes.length === 0 ? (
        <p style={{ color: 'var(--nanquim-sutil)', fontSize: '0.9rem', textAlign: 'center' }}>
          Nenhuma avaliação ainda. Seja o primeiro a testar e comentar!
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {avaliacoes.map((av) => {
            const cfgPerfil = av.perfilExtracao ? CONFIG_PERFIL[av.perfilExtracao] : null;
            const podeExcluir = Boolean(
              usuarioId && av.usuarioId && av.usuarioId === usuarioId && onExcluirAvaliacao
            );
            const confirmando = confirmandoExclusaoId === av.id;
            const excluindo = excluindoId === av.id;

            return (
              <div
                key={av.id}
                style={{
                  padding: '1rem 1.1rem',
                  border: '1px solid var(--borda)',
                  borderRadius: '12px',
                  backgroundColor: 'var(--cartao)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '6px',
                    gap: '8px',
                  }}
                >
                  <strong style={{ color: 'var(--nanquim)', fontSize: '0.94rem' }}>
                    {av.autor}
                  </strong>
                  <span style={{ color: 'var(--terracota)', letterSpacing: '1px', fontSize: '0.92rem' }}>
                    {'★'.repeat(av.nota)}
                    <span style={{ color: 'var(--borda-forte)' }}>{'☆'.repeat(5 - av.nota)}</span>
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    gap: '6px',
                    flexWrap: 'wrap',
                    marginBottom: av.comentario ? '7px' : '4px',
                  }}
                >
                  {cfgPerfil && (
                    <span
                      style={{
                        fontSize: '0.73rem',
                        fontWeight: 600,
                        color: cfgPerfil.cor,
                        backgroundColor: cfgPerfil.fundo,
                        border: `1px solid ${cfgPerfil.borda}`,
                        padding: '2px 8px',
                        borderRadius: '999px',
                      }}
                    >
                      {cfgPerfil.rotulo}
                    </span>
                  )}
                  {av.grao && (
                    <span
                      style={{
                        fontSize: '0.73rem',
                        color: 'var(--terracota)',
                        border: '1px solid var(--terracota-borda)',
                        backgroundColor: 'transparent',
                        padding: '2px 8px',
                        borderRadius: '999px',
                      }}
                    >
                      {av.grao}
                    </span>
                  )}
                  {av.torra && (
                    <span
                      style={{
                        fontSize: '0.73rem',
                        color: 'var(--nanquim-suave)',
                        border: '1px solid var(--borda)',
                        backgroundColor: 'var(--papel)',
                        padding: '2px 8px',
                        borderRadius: '999px',
                      }}
                    >
                      Torra {av.torra}
                    </span>
                  )}
                  {av.moedorUsado && (
                    <span
                      style={{
                        fontSize: '0.73rem',
                        color: 'var(--nanquim-suave)',
                        border: '1px solid var(--borda)',
                        backgroundColor: 'var(--papel)',
                        padding: '2px 8px',
                        borderRadius: '999px',
                      }}
                    >
                      Moedor: {av.moedorUsado}
                    </span>
                  )}
                </div>

                {av.comentario && (
                  <p style={{ margin: '4px 0', fontSize: '0.92rem', color: 'var(--nanquim)', lineHeight: 1.45 }}>
                    {av.comentario}
                  </p>
                )}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    marginTop: '7px',
                    flexWrap: 'wrap',
                  }}
                >
                  <span
                    style={{
                      fontFamily: 'var(--fonte-mono)',
                      fontSize: '0.74rem',
                      color: 'var(--nanquim-sutil)',
                    }}
                  >
                    {av.data}
                  </span>

                  {podeExcluir && !confirmando && (
                    <button
                      type="button"
                      onClick={() => setConfirmandoExclusaoId(av.id)}
                      style={{
                        background: 'transparent',
                        border: '1px solid var(--perigo-borda)',
                        color: 'var(--perigo)',
                        borderRadius: '6px',
                        padding: '3px 8px',
                        fontSize: '0.74rem',
                        cursor: 'pointer',
                      }}
                    >
                      Excluir
                    </button>
                  )}

                  {podeExcluir && confirmando && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '0.74rem', color: 'var(--perigo)' }}>
                        Excluir avaliação?
                      </span>
                      <button
                        type="button"
                        disabled={excluindo}
                        onClick={() => handleConfirmarExclusao(av.id)}
                        style={{
                          background: 'var(--perigo)',
                          border: 'none',
                          color: 'var(--cartao)',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          cursor: excluindo ? 'wait' : 'pointer',
                        }}
                      >
                        {excluindo ? 'Excluindo...' : 'Sim'}
                      </button>
                      <button
                        type="button"
                        disabled={excluindo}
                        onClick={() => setConfirmandoExclusaoId(null)}
                        style={{
                          background: 'transparent',
                          border: '1px solid var(--borda-forte)',
                          color: 'var(--nanquim-suave)',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '0.74rem',
                          cursor: 'pointer',
                        }}
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}