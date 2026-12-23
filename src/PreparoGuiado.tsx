import { useState, useEffect, useRef, useCallback, useId } from 'react';
import type { Avaliacao, DadosPreparo, Etapa, Receita } from './types';
import { Avaliacoes } from './Avaliacoes';

const PREPARACAO_MS = 3000;
const INTERVALO_TICK_MS = 180;
const MAX_IDADE_SNAPSHOT_MS = 2 * 60 * 60 * 1000; // 2 horas

const CAMINHO_ONDA =
  'M 0 0 Q 27.5 -5 55 0 T 110 0 T 165 0 T 220 0 T 275 0 T 330 0 T 385 0 T 440 0 L 440 240 L 0 240 Z';

const MARCACAO_RELOGIO = Array.from({ length: 12 }, (_, i) => i * 30);

type EstrategiaAjuste = 'moagem' | 'bypass' | 'manter';
type FaseTimer = 'parado' | 'preparacao' | 'rodando' | 'pausado' | 'finalizado';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

interface SnapshotTimer {
  versao: 1;
  receitaId: string;
  cafeEscolhido: number;
  estrategia: EstrategiaAjuste;
  fase: 'preparacao' | 'rodando' | 'pausado';
  indiceEtapa: number;
  fimFaseMs: number | null;
  restantePausadoMs: number | null;
  atualizadoEmMs: number;
}

interface EstadoResolvido {
  fase: FaseTimer;
  indiceEtapa: number;
  fimFaseMs: number | null;
  restanteMs: number;
  avancouEtapa: boolean;
  finalizou: boolean;
}

interface ReceitaResumo {
  id: string;
  nome: string;
  autor: string;
  metodo?: string;
}

interface PreparoGuiadoProps {
  receita: Receita;
  receitaOrigem?: ReceitaResumo | null;
  remixes?: ReceitaResumo[];
  usuarioId?: string | null;
  autorNome?: string;
  moedorPadrao?: string | null;
  onVoltar: () => void;
  onAbrirReceita?: (receitaId: string) => void;
  onAdaptarReceita?: () => void;
  onEditarReceita?: () => void;
  onExcluirReceita?: () => Promise<boolean>;
  onAdicionarAvaliacao: (avaliacao: Avaliacao) => Promise<void> | void;
  onExcluirAvaliacao?: (avaliacaoId: string | number) => Promise<boolean>;
  onRegistrarPreparo?: (dados: DadosPreparo) => Promise<boolean>;
}

function IconeSom({ ativo }: { ativo: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      {!ativo && <line x1="3" y1="3" x2="21" y2="21" />}
    </svg>
  );
}

function IconeTela({ acesa }: { acesa: boolean }) {
  return acesa ? (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <line x1="12" y1="2" x2="12" y2="5" />
      <line x1="12" y1="19" x2="12" y2="22" />
      <line x1="4.93" y1="4.93" x2="7.05" y2="7.05" />
      <line x1="16.95" y1="16.95" x2="19.07" y2="19.07" />
      <line x1="2" y1="12" x2="5" y2="12" />
      <line x1="19" y1="12" x2="22" y2="12" />
      <line x1="4.93" y1="19.07" x2="7.05" y2="16.95" />
      <line x1="16.95" y1="7.05" x2="19.07" y2="4.93" />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

let audioCtxSingleton: AudioContext | null = null;

function obterAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtxSingleton || audioCtxSingleton.state === 'closed') {
      audioCtxSingleton = new AudioCtx();
    }
    return audioCtxSingleton;
  } catch {
    return null;
  }
}

function desbloquearAudio() {
  const ctx = obterAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function tocarBipe(frequencia = 600, duracao = 0.12, volume = 0.15) {
  const ctx = obterAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const agora = ctx.currentTime;
    const oscilador = ctx.createOscillator();
    const ganho = ctx.createGain();

    oscilador.type = 'sine';
    oscilador.frequency.setValueAtTime(frequencia, agora);

    ganho.gain.setValueAtTime(volume, agora);
    ganho.gain.exponentialRampToValueAtTime(0.001, agora + duracao);

    oscilador.connect(ganho);
    ganho.connect(ctx.destination);

    oscilador.start(agora);
    oscilador.stop(agora + duracao + 0.01);
  } catch {
    // Silencioso caso o navegador bloqueie áudio em segundo plano
  }
}

function tocarSomFinalizado() {
  tocarBipe(880, 0.15, 0.14);
  window.setTimeout(() => tocarBipe(1174, 0.28, 0.16), 160);
}

function chaveSnapshot(receitaId: string): string {
  return `cronocoffee:timer:${receitaId}`;
}

function lerSnapshotBruto(receitaId: string): SnapshotTimer | null {
  try {
    const raw = window.localStorage.getItem(chaveSnapshot(receitaId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SnapshotTimer>;
    if (
      parsed.versao !== 1 ||
      parsed.receitaId !== receitaId ||
      typeof parsed.atualizadoEmMs !== 'number' ||
      Date.now() - parsed.atualizadoEmMs > MAX_IDADE_SNAPSHOT_MS ||
      !['preparacao', 'rodando', 'pausado'].includes(String(parsed.fase))
    ) {
      return null;
    }
    return parsed as SnapshotTimer;
  } catch {
    return null;
  }
}

function salvarSnapshot(snapshot: SnapshotTimer) {
  try {
    window.localStorage.setItem(chaveSnapshot(snapshot.receitaId), JSON.stringify(snapshot));
  } catch {
    // Ignora erros de quota ou modo privado
  }
}

function limparSnapshot(receitaId: string) {
  try {
    window.localStorage.removeItem(chaveSnapshot(receitaId));
  } catch {
    // Ignora
  }
}

function calcularParametrosExtracao(
  receita: Receita,
  cafeEscolhido: number,
  estrategia: EstrategiaAjuste
) {
  const cafeBase = receita.cafeGramas > 0 ? receita.cafeGramas : 1;
  const fator = cafeEscolhido / cafeBase;
  const doseAumentada = fator >= 1.25;
  const doseDiminuida = fator <= 0.75;
  const receitaJaTemBypass = receita.etapas.some((etapa) => etapa.ehBypass);
  const usarBypass = doseAumentada && estrategia === 'bypass' && !receitaJaTemBypass;

  const aguaTotalCalculada = Math.round(receita.aguaTotalGramas * fator);
  const aguaBypass = usarBypass ? Math.round(aguaTotalCalculada * 0.25) : 0;
  const fatorDespejo = usarBypass ? fator * 0.75 : fator;

  const etapasAtivas: Etapa[] = usarBypass
    ? [
        ...receita.etapas.map((etapa, index) => {
          const ehUltimaOriginal = index === receita.etapas.length - 1;
          if (!ehUltimaOriginal) return etapa;

          return {
            ...etapa,
            instrucao:
              etapa.instrucao.replace(' Bom café!', '') +
              ' Em seguida, faremos o bypass.',
          };
        }),
        {
          id: 999,
          titulo: 'Bypass (Água na jarra)',
          instrucao: `Retire o ${receita.metodo} e adicione ${aguaBypass}g de água quente direto na jarra (total ${aguaTotalCalculada}g). Bom café!`,
          duracaoSegundos: 0,
          aguaGramas: aguaBypass,
        },
      ]
    : receita.etapas;

  return {
    fator,
    doseAumentada,
    doseDiminuida,
    receitaJaTemBypass,
    usarBypass,
    aguaTotalCalculada,
    aguaBypass,
    fatorDespejo,
    etapasAtivas,
  };
}

function calcularAguaEtapa(etapa: Etapa | undefined, fatorDespejo: number): number {
  if (!etapa?.aguaGramas) return 0;
  if (etapa.id === 999) return etapa.aguaGramas;
  return Math.round(etapa.aguaGramas * fatorDespejo);
}

function resolverProgressoPorTimestamp(
  etapas: Etapa[],
  faseInicial: 'preparacao' | 'rodando',
  indiceInicial: number,
  fimInicialMs: number,
  agoraMs: number
): EstadoResolvido {
  if (etapas.length === 0) {
    return {
      fase: 'finalizado',
      indiceEtapa: 0,
      fimFaseMs: null,
      restanteMs: 0,
      avancouEtapa: false,
      finalizou: true,
    };
  }

  let faseAtual: 'preparacao' | 'rodando' = faseInicial;
  let indice = Math.max(0, Math.min(indiceInicial, etapas.length - 1));
  let fimAtual = fimInicialMs;
  let avancou = false;

  if (faseAtual === 'preparacao') {
    if (agoraMs < fimAtual) {
      return {
        fase: 'preparacao',
        indiceEtapa: indice,
        fimFaseMs: fimAtual,
        restanteMs: fimAtual - agoraMs,
        avancouEtapa: false,
        finalizou: false,
      };
    }

    avancou = true;
    faseAtual = 'rodando';

    const etapaAlvo = etapas[indice];
    if (!etapaAlvo) {
      return {
        fase: 'finalizado',
        indiceEtapa: etapas.length - 1,
        fimFaseMs: null,
        restanteMs: 0,
        avancouEtapa: true,
        finalizou: true,
      };
    }

    if (etapaAlvo.duracaoSegundos <= 0) {
      return {
        fase: 'pausado',
        indiceEtapa: indice,
        fimFaseMs: null,
        restanteMs: 0,
        avancouEtapa: true,
        finalizou: false,
      };
    }
    fimAtual = fimAtual + etapaAlvo.duracaoSegundos * 1000;
  }

  while (indice < etapas.length) {
    const etapa = etapas[indice];
    if (etapa.duracaoSegundos <= 0) {
      return {
        fase: 'pausado',
        indiceEtapa: indice,
        fimFaseMs: null,
        restanteMs: 0,
        avancouEtapa: avancou,
        finalizou: false,
      };
    }

    if (agoraMs < fimAtual) {
      return {
        fase: 'rodando',
        indiceEtapa: indice,
        fimFaseMs: fimAtual,
        restanteMs: fimAtual - agoraMs,
        avancouEtapa: avancou,
        finalizou: false,
      };
    }

    avancou = true;
    indice += 1;

    if (indice >= etapas.length) {
      return {
        fase: 'finalizado',
        indiceEtapa: etapas.length - 1,
        fimFaseMs: null,
        restanteMs: 0,
        avancouEtapa: true,
        finalizou: true,
      };
    }

    const proxima = etapas[indice];
    if (proxima.duracaoSegundos <= 0) {
      return {
        fase: 'pausado',
        indiceEtapa: indice,
        fimFaseMs: null,
        restanteMs: 0,
        avancouEtapa: true,
        finalizou: false,
      };
    }

    fimAtual = fimAtual + proxima.duracaoSegundos * 1000;
  }

  return {
    fase: 'finalizado',
    indiceEtapa: etapas.length - 1,
    fimFaseMs: null,
    restanteMs: 0,
    avancouEtapa: true,
    finalizou: true,
  };
}

function inicializarEstado(receita: Receita) {
  const snap = lerSnapshotBruto(receita.id);
  const padrao = {
    cafeEscolhido: receita.cafeGramas,
    estrategia: 'moagem' as EstrategiaAjuste,
    fase: 'parado' as FaseTimer,
    indiceEtapa: 0,
    fimFaseMs: null as number | null,
    restanteMs: (receita.etapas[0]?.duracaoSegundos ?? 0) * 1000,
    restauradoDeSessao: false,
    avisoInicial: '',
  };

  if (!snap) return padrao;

  const cafeValido = Number.isFinite(snap.cafeEscolhido)
    ? Math.max(5, Math.min(60, Math.round(snap.cafeEscolhido)))
    : receita.cafeGramas;

  const estrategiaValida: EstrategiaAjuste =
    snap.estrategia === 'bypass' || snap.estrategia === 'manter' || snap.estrategia === 'moagem'
      ? snap.estrategia
      : 'moagem';

  const { etapasAtivas } = calcularParametrosExtracao(receita, cafeValido, estrategiaValida);
  if (etapasAtivas.length === 0) return padrao;

  const indiceSeguro = Math.max(0, Math.min(snap.indiceEtapa, etapasAtivas.length - 1));

  if (snap.fase === 'pausado') {
    const duracaoEtapaMs = (etapasAtivas[indiceSeguro]?.duracaoSegundos ?? 0) * 1000;
    const restante =
      typeof snap.restantePausadoMs === 'number'
        ? Math.max(0, Math.min(duracaoEtapaMs, snap.restantePausadoMs))
        : duracaoEtapaMs;

    return {
      cafeEscolhido: cafeValido,
      estrategia: estrategiaValida,
      fase: 'pausado' as FaseTimer,
      indiceEtapa: indiceSeguro,
      fimFaseMs: null,
      restanteMs: restante,
      restauradoDeSessao: true,
      avisoInicial: 'Preparo pausado restaurado.',
    };
  }

  if (typeof snap.fimFaseMs !== 'number') return padrao;

  const resolvido = resolverProgressoPorTimestamp(
    etapasAtivas,
    snap.fase,
    indiceSeguro,
    snap.fimFaseMs,
    Date.now()
  );

  return {
    cafeEscolhido: cafeValido,
    estrategia: estrategiaValida,
    fase: resolvido.fase,
    indiceEtapa: resolvido.indiceEtapa,
    fimFaseMs: resolvido.fimFaseMs,
    restanteMs: resolvido.restanteMs,
    restauradoDeSessao: true,
    avisoInicial: resolvido.finalizou
      ? 'Este preparo terminou enquanto você estava fora.'
      : 'Preparo em andamento restaurado.',
  };
}

interface CronometroLiquidoProps {
  fase: FaseTimer;
  duracaoEtapaSeg: number;
  decorridoMs: number;
  restanteExibidoSeg: number;
  segundosPrep: number;
  tempoDespejoValido: number | null;
  despejoContinuo: boolean;
  emJanelaDeDespejo: boolean;
  restanteDespejoSeg: number;
}

function CronometroLiquido({
  fase,
  duracaoEtapaSeg,
  decorridoMs,
  restanteExibidoSeg,
  segundosPrep,
  tempoDespejoValido,
  despejoContinuo,
  emJanelaDeDespejo,
  restanteDespejoSeg,
}: CronometroLiquidoProps) {
  const baseId = useId().replace(/:/g, '');
  const clipId = `${baseId}-clip`;
  const hachuraDespejoId = `${baseId}-h-despejo`;
  const hachuraExtracaoId = `${baseId}-h-extracao`;

  const duracaoMs = duracaoEtapaSeg * 1000;
  const progressoTotal =
    fase === 'parado' || fase === 'preparacao' || duracaoMs <= 0
      ? 0
      : Math.max(0, Math.min(1, decorridoMs / duracaoMs));

  const temDivisao =
    tempoDespejoValido !== null && !despejoContinuo && duracaoEtapaSeg > 0;
  const fracaoDespejo = temDivisao ? tempoDespejoValido / duracaoEtapaSeg : 0;

  const yBase = 204;
  const alturaLiquido = 188;
  const linhaDivisaoY = yBase - fracaoDespejo * alturaLiquido;

  const progressoDespejo = temDivisao
    ? Math.min(1, progressoTotal / fracaoDespejo)
    : 0;
  const progressoExtracao =
    temDivisao && progressoTotal > fracaoDespejo
      ? Math.min(1, (progressoTotal - fracaoDespejo) / (1 - fracaoDespejo))
      : 0;

  const yDespejo = yBase - progressoDespejo * fracaoDespejo * alturaLiquido;
  const yExtracao =
    linhaDivisaoY - progressoExtracao * (1 - fracaoDespejo) * alturaLiquido;
  const yUnico = yBase - progressoTotal * alturaLiquido;

  const raioAnel = 102;
  const circunferencia = 2 * Math.PI * raioAnel;
  const progressoAnel =
    fase === 'preparacao'
      ? Math.max(0, Math.min(1, (4 - segundosPrep) / 3))
      : progressoTotal;
  const dashOffset = circunferencia * (1 - progressoAnel);

  const corAnel =
    fase === 'preparacao'
      ? '#9c4a27'
      : fase === 'parado'
      ? '#d6ccbc'
      : tempoDespejoValido !== null && emJanelaDeDespejo
      ? '#395d70'
      : '#9c4a27';

  const classeOndaPausada = fase === 'rodando' ? '' : ' crono-onda-pausada';

  let rotuloSuperior = 'PRONTO';
  let corRotulo = '#82786c';
  let subtitulo = '';

  if (fase === 'preparacao') {
    rotuloSuperior = 'PREPARE-SE';
    corRotulo = '#9c4a27';
    subtitulo = 'pegue a chaleira';
  } else if (fase === 'pausado') {
    rotuloSuperior = 'PAUSADO';
    corRotulo = '#9c4a27';
  } else if (fase === 'rodando') {
    if (tempoDespejoValido !== null && emJanelaDeDespejo) {
      rotuloSuperior = 'DESPEJE';
      corRotulo = '#395d70';
      subtitulo = despejoContinuo ? 'fluxo contínuo' : `faltam ${restanteDespejoSeg}s`;
    } else if (temDivisao) {
      rotuloSuperior = 'EXTRAÇÃO';
      corRotulo = '#9c4a27';
      subtitulo = 'pare de despejar';
    } else {
      rotuloSuperior = 'EXTRAÇÃO';
      corRotulo = '#9c4a27';
    }
  } else if (despejoContinuo) {
    subtitulo = 'despejo contínuo';
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '0.5rem 0 0.75rem' }}>
      <div style={{ position: 'relative', width: '216px', height: '216px' }}>
        <svg
          width="216"
          height="216"
          viewBox="0 0 220 220"
          role="img"
          aria-label={
            fase === 'preparacao'
              ? `Preparando em ${segundosPrep} segundos`
              : `${restanteExibidoSeg} segundos restantes`
          }
          style={{ display: 'block', overflow: 'visible' }}
        >
          <defs>
            <clipPath id={clipId}>
              <circle cx="110" cy="110" r="94" />
            </clipPath>

            <pattern
              id={hachuraDespejoId}
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-42)"
            >
              <line x1="0" y1="0" x2="0" y2="7" stroke="#395d70" strokeWidth="1" strokeOpacity="0.24" />
            </pattern>

            <pattern
              id={hachuraExtracaoId}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(42)"
            >
              <line x1="0" y1="0" x2="0" y2="6" stroke="#9c4a27" strokeWidth="1" strokeOpacity="0.25" />
            </pattern>
          </defs>

          {/* Mostrador em marfim claro destacando sobre o papel */}
          <circle cx="110" cy="110" r="94" fill="#f8f4eb" />

          {/* Líquido subindo com textura de hachura */}
          <g clipPath={`url(#${clipId})`}>
            {temDivisao ? (
              <>
                {progressoExtracao > 0 && (
                  <g
                    style={{
                      transform: `translateY(${yExtracao}px)`,
                      transition: 'transform 0.2s linear',
                    }}
                  >
                    <path
                      d={CAMINHO_ONDA}
                      fill="#dfc0a8"
                      opacity="0.65"
                      className={`crono-onda-fundo${classeOndaPausada}`}
                    />
                    <path
                      d={CAMINHO_ONDA}
                      fill="#e8d0bc"
                      className={`crono-onda-frente${classeOndaPausada}`}
                    />
                    <path
                      d={CAMINHO_ONDA}
                      fill={`url(#${hachuraExtracaoId})`}
                      className={`crono-onda-frente${classeOndaPausada}`}
                    />
                  </g>
                )}

                {progressoDespejo > 0 &&
                  (progressoTotal < fracaoDespejo ? (
                    <g
                      style={{
                        transform: `translateY(${yDespejo}px)`,
                        transition: 'transform 0.2s linear',
                      }}
                    >
                      <path
                        d={CAMINHO_ONDA}
                        fill="#b8cfd9"
                        opacity="0.7"
                        className={`crono-onda-fundo${classeOndaPausada}`}
                      />
                      <path
                        d={CAMINHO_ONDA}
                        fill="#cedfe7"
                        className={`crono-onda-frente${classeOndaPausada}`}
                      />
                      <path
                        d={CAMINHO_ONDA}
                        fill={`url(#${hachuraDespejoId})`}
                        className={`crono-onda-frente${classeOndaPausada}`}
                      />
                    </g>
                  ) : (
                    <>
                      <rect x="0" y={linhaDivisaoY} width="220" height={220 - linhaDivisaoY} fill="#cedfe7" />
                      <rect x="0" y={linhaDivisaoY} width="220" height={220 - linhaDivisaoY} fill={`url(#${hachuraDespejoId})`} />
                    </>
                  ))}

                <line
                  x1="14"
                  y1={linhaDivisaoY}
                  x2="206"
                  y2={linhaDivisaoY}
                  stroke="#395d70"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                  opacity="0.65"
                />
              </>
            ) : (
              progressoTotal > 0 && (
                <g
                  style={{
                    transform: `translateY(${yUnico}px)`,
                    transition: 'transform 0.2s linear',
                  }}
                >
                  <path
                    d={CAMINHO_ONDA}
                    fill={despejoContinuo ? '#b8cfd9' : '#dfc0a8'}
                    opacity="0.65"
                    className={`crono-onda-fundo${classeOndaPausada}`}
                  />
                  <path
                    d={CAMINHO_ONDA}
                    fill={despejoContinuo ? '#cedfe7' : '#e8d0bc'}
                    className={`crono-onda-frente${classeOndaPausada}`}
                  />
                  <path
                    d={CAMINHO_ONDA}
                    fill={`url(#${despejoContinuo ? hachuraDespejoId : hachuraExtracaoId})`}
                    className={`crono-onda-frente${classeOndaPausada}`}
                  />
                </g>
              )
            )}
          </g>

          {/* 12 marcações de relógio (referência ao desenho da jarra) */}
          <g>
            {MARCACAO_RELOGIO.map((angulo) => {
              const principal = angulo % 90 === 0;
              return (
                <line
                  key={angulo}
                  x1="110"
                  y1={principal ? 18 : 20}
                  x2="110"
                  y2={25}
                  stroke="#1d1a16"
                  strokeWidth={principal ? 1.4 : 1}
                  strokeOpacity={principal ? 0.36 : 0.18}
                  strokeLinecap="round"
                  transform={`rotate(${angulo} 110 110)`}
                />
              );
            })}
          </g>

          {/* Contorno de nanquim */}
          <circle cx="110" cy="110" r="94" fill="none" stroke="#1d1a16" strokeWidth="1.2" strokeOpacity="0.28" />

          {/* Trilha e arco externo */}
          <circle cx="110" cy="110" r={raioAnel} fill="none" stroke="#d6ccbc" strokeWidth="3" />
          {(progressoAnel > 0 || fase === 'preparacao') && (
            <circle
              cx="110"
              cy="110"
              r={raioAnel}
              fill="none"
              stroke={corAnel}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={circunferencia}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 110 110)"
              style={{ transition: 'stroke-dashoffset 0.2s linear, stroke 0.25s ease' }}
            />
          )}
        </svg>

        {/* Texto central limpo */}
        <div
          style={{
            position: 'absolute',
            inset: '26px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            textAlign: 'center',
          }}
        >
          <span
            style={{
              fontSize: '0.66rem',
              fontWeight: 700,
              letterSpacing: '0.13em',
              color: corRotulo,
              marginBottom: '2px',
              textShadow: '0 0 10px rgba(248, 244, 235, 0.96)',
            }}
          >
            {rotuloSuperior}
          </span>

          <div
            style={{
              fontFamily: 'var(--fonte-mono)',
              fontSize: fase === 'preparacao' ? '3.7rem' : '3.05rem',
              fontWeight: 600,
              lineHeight: 1.05,
              color: fase === 'preparacao' ? 'var(--terracota)' : 'var(--nanquim)',
              fontVariantNumeric: 'tabular-nums',
              textShadow: '0 0 12px rgba(248, 244, 235, 0.98)',
            }}
          >
            {fase === 'preparacao' ? segundosPrep : `${restanteExibidoSeg}s`}
          </div>

          {subtitulo && (
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 500,
                color: 'var(--nanquim-suave)',
                marginTop: '4px',
                textShadow: '0 0 8px rgba(248, 244, 235, 0.98)',
              }}
            >
              {subtitulo}
            </span>
          )}
        </div>
      </div>

      {/* Linha única de legenda (sem repetir dentro do círculo) */}
      {temDivisao && fase !== 'preparacao' && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: '14px',
            marginTop: '0.45rem',
            fontSize: '0.73rem',
            color: 'var(--nanquim-suave)',
            fontFamily: 'var(--fonte-mono)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--despejo)' }} />
            despejo {tempoDespejoValido}s
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--extracao)' }} />
            extração {duracaoEtapaSeg - tempoDespejoValido}s
          </span>
        </div>
      )}
    </div>
  );
}

export function PreparoGuiado({
  receita,
  receitaOrigem = null,
  remixes = [],
  usuarioId = null,
  autorNome,
  moedorPadrao,
  onVoltar,
  onAbrirReceita,
  onAdaptarReceita,
  onEditarReceita,
  onExcluirReceita,
  onAdicionarAvaliacao,
  onExcluirAvaliacao,
  onRegistrarPreparo,
}: PreparoGuiadoProps) {
  const [estadoInicial] = useState(() => inicializarEstado(receita));

  const [cafeEscolhido, setCafeEscolhido] = useState(estadoInicial.cafeEscolhido);
  const [cafeInput, setCafeInput] = useState(String(estadoInicial.cafeEscolhido));
  const [estrategia, setEstrategia] = useState<EstrategiaAjuste>(estadoInicial.estrategia);
  const [mostrarAjusteDose, setMostrarAjusteDose] = useState(false);
  const [mostrarInfoBypass, setMostrarInfoBypass] = useState(false);
  const [menuAcoesAberto, setMenuAcoesAberto] = useState(false);

  const [fase, setFase] = useState<FaseTimer>(estadoInicial.fase);
  const [indiceEtapa, setIndiceEtapa] = useState(estadoInicial.indiceEtapa);
  const [fimFaseMs, setFimFaseMs] = useState<number | null>(estadoInicial.fimFaseMs);
  const [restanteMs, setRestanteMs] = useState<number>(estadoInicial.restanteMs);

  const [avisoTimer, setAvisoTimer] = useState(estadoInicial.avisoInicial);
  const [somAtivo, setSomAtivo] = useState(true);
  const [manterTelaAcesa, setManterTelaAcesa] = useState(true);
  const [wakeLockStatus, setWakeLockStatus] = useState<'inativa' | 'ativa' | 'indisponivel' | 'bloqueada'>('inativa');

  const [registrandoPreparo, setRegistrandoPreparo] = useState(false);
  const [preparoRegistrado, setPreparoRegistrado] = useState(false);

  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const [excluindoReceita, setExcluindoReceita] = useState(false);
  const [mostrarAvaliacoes, setMostrarAvaliacoes] = useState(false);
  const [mostrarRemixes, setMostrarRemixes] = useState(false);
  const [sinalAbrirFormAvaliacao, setSinalAbrirFormAvaliacao] = useState(0);

  const secaoAvaliacoesRef = useRef<HTMLDivElement>(null);
  const menuAcoesRef = useRef<HTMLDivElement>(null);
  const wakeLockSentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const ultimoBipeRef = useRef<string | null>(null);

  const params = calcularParametrosExtracao(receita, cafeEscolhido, estrategia);
  const {
    doseAumentada,
    doseDiminuida,
    receitaJaTemBypass,
    usarBypass,
    aguaTotalCalculada,
    aguaBypass,
    fatorDespejo,
    etapasAtivas,
  } = params;

  const indiceSeguro = Math.max(0, Math.min(indiceEtapa, Math.max(0, etapasAtivas.length - 1)));
  const etapaAtual = etapasAtivas[indiceSeguro];
  const proximaEtapa = etapasAtivas[indiceSeguro + 1];
  const finalizado = fase === 'finalizado';
  const emFocoTimer = fase === 'preparacao' || fase === 'rodando';

  const faseRef = useRef(fase);
  const indiceRef = useRef(indiceSeguro);
  const fimFaseMsRef = useRef(fimFaseMs);
  const etapasRef = useRef(etapasAtivas);
  const cafeRef = useRef(cafeEscolhido);
  const estrategiaRef = useRef(estrategia);
  const somAtivoRef = useRef(somAtivo);
  const manterTelaAcesaRef = useRef(manterTelaAcesa);

  useEffect(() => {
    faseRef.current = fase;
  }, [fase]);
  useEffect(() => {
    indiceRef.current = indiceSeguro;
  }, [indiceSeguro]);
  useEffect(() => {
    fimFaseMsRef.current = fimFaseMs;
  }, [fimFaseMs]);
  useEffect(() => {
    etapasRef.current = etapasAtivas;
  }, [etapasAtivas]);
  useEffect(() => {
    cafeRef.current = cafeEscolhido;
  }, [cafeEscolhido]);
  useEffect(() => {
    estrategiaRef.current = estrategia;
  }, [estrategia]);
  useEffect(() => {
    somAtivoRef.current = somAtivo;
  }, [somAtivo]);
  useEffect(() => {
    manterTelaAcesaRef.current = manterTelaAcesa;
  }, [manterTelaAcesa]);

  useEffect(() => {
    if (estadoInicial.fase === 'finalizado') {
      limparSnapshot(receita.id);
    }
  }, [estadoInicial.fase, receita.id]);

  useEffect(() => {
    if (!menuAcoesAberto) return;
    function aoClicarFora(e: MouseEvent) {
      if (menuAcoesRef.current && !menuAcoesRef.current.contains(e.target as Node)) {
        setMenuAcoesAberto(false);
      }
    }
    document.addEventListener('mousedown', aoClicarFora);
    return () => document.removeEventListener('mousedown', aoClicarFora);
  }, [menuAcoesAberto]);

  function aplicarCafeEscolhido(valor: number) {
    const limitado = Math.max(5, Math.min(60, Math.round(valor)));
    setCafeEscolhido(limitado);
    setCafeInput(String(limitado));
  }

  function handleCafeInputChange(valor: string) {
    setCafeInput(valor);
    const num = Number(valor.trim().replace(',', '.'));
    if (valor.trim() !== '' && Number.isFinite(num) && num >= 5 && num <= 60) {
      setCafeEscolhido(Math.round(num));
    }
  }

  function handleCafeInputBlur() {
    const num = Number(cafeInput.trim().replace(',', '.'));
    if (cafeInput.trim() === '' || !Number.isFinite(num)) {
      setCafeInput(String(cafeEscolhido));
      return;
    }
    aplicarCafeEscolhido(num);
  }

  const emAndamento =
    fase === 'preparacao' ||
    fase === 'rodando' ||
    (fase === 'pausado' &&
      (indiceSeguro > 0 || restanteMs < (etapaAtual?.duracaoSegundos ?? 0) * 1000));

  const persistirEstadoAtivo = useCallback(
    (
      novaFase: 'preparacao' | 'rodando' | 'pausado',
      novoIndice: number,
      novoFimMs: number | null,
      novoRestantePausadoMs: number | null
    ) => {
      salvarSnapshot({
        versao: 1,
        receitaId: receita.id,
        cafeEscolhido: cafeRef.current,
        estrategia: estrategiaRef.current,
        fase: novaFase,
        indiceEtapa: novoIndice,
        fimFaseMs: novoFimMs,
        restantePausadoMs: novoRestantePausadoMs,
        atualizadoEmMs: Date.now(),
      });
    },
    [receita.id]
  );

  const sincronizarComRelogio = useCallback(
    (agoraMs: number, origem: 'tick' | 'retorno') => {
      const f = faseRef.current;
      const fim = fimFaseMsRef.current;
      if ((f !== 'preparacao' && f !== 'rodando') || fim === null) return;

      const etapas = etapasRef.current;
      const idxAtual = indiceRef.current;
      const res = resolverProgressoPorTimestamp(etapas, f, idxAtual, fim, agoraMs);

      const mudouFaseOuEtapa = res.fase !== f || res.indiceEtapa !== idxAtual;
      const paginaVisivel = document.visibilityState === 'visible';

      if (mudouFaseOuEtapa) {
        faseRef.current = res.fase;
        indiceRef.current = res.indiceEtapa;
        fimFaseMsRef.current = res.fimFaseMs;

        setFase(res.fase);
        setIndiceEtapa(res.indiceEtapa);
        setFimFaseMs(res.fimFaseMs);
        setRestanteMs(res.restanteMs);

        if (res.finalizou) {
          limparSnapshot(receita.id);
          if (paginaVisivel && somAtivoRef.current) {
            tocarSomFinalizado();
          }
          if (origem === 'retorno') {
            setAvisoTimer('Tempo sincronizado — o preparo foi concluído.');
          }
        } else {
          if (res.fase === 'rodando' || res.fase === 'pausado') {
            persistirEstadoAtivo(
              res.fase,
              res.indiceEtapa,
              res.fimFaseMs,
              res.fase === 'pausado' ? res.restanteMs : null
            );
          }
          if (paginaVisivel && somAtivoRef.current) {
            tocarBipe(980, 0.22, 0.17);
          }
          if (origem === 'retorno' && res.avancouEtapa) {
            setAvisoTimer(`Tempo sincronizado — etapa ${res.indiceEtapa + 1} de ${etapas.length}.`);
          }
        }
        return;
      }

      setRestanteMs(res.restanteMs);

      if (!paginaVisivel || !somAtivoRef.current) return;

      if (res.fase === 'preparacao') {
        const segsPrep = Math.ceil(res.restanteMs / 1000);
        if (segsPrep >= 1 && segsPrep <= 3) {
          const chave = `prep:${res.indiceEtapa}:${segsPrep}`;
          if (ultimoBipeRef.current !== chave) {
            ultimoBipeRef.current = chave;
            tocarBipe(600, 0.09, 0.13);
          }
        }
        return;
      }

      if (res.fase === 'rodando') {
        const etapa = etapas[res.indiceEtapa];
        if (!etapa) return;

        const duracaoTotalMs = etapa.duracaoSegundos * 1000;
        const decorrido = Math.max(0, duracaoTotalMs - res.restanteMs);
        const despejo =
          !etapa.ehBypass &&
          etapa.id !== 999 &&
          (etapa.aguaGramas ?? 0) > 0 &&
          typeof etapa.tempoDespejoSegundos === 'number' &&
          etapa.tempoDespejoSegundos > 0 &&
          etapa.tempoDespejoSegundos < etapa.duracaoSegundos
            ? etapa.tempoDespejoSegundos
            : null;

        if (
          despejo !== null &&
          decorrido >= despejo * 1000 &&
          decorrido < despejo * 1000 + 2500
        ) {
          const chaveDespejo = `despejo:${res.indiceEtapa}`;
          if (ultimoBipeRef.current !== chaveDespejo) {
            ultimoBipeRef.current = chaveDespejo;
            tocarBipe(820, 0.14, 0.14);
          }
        }

        const segsRestantes = Math.ceil(res.restanteMs / 1000);
        if (segsRestantes >= 1 && segsRestantes <= 3) {
          const chave = `etapa:${res.indiceEtapa}:${segsRestantes}`;
          if (ultimoBipeRef.current !== chave) {
            ultimoBipeRef.current = chave;
            tocarBipe(600, 0.09, 0.13);
          }
        }
      }
    },
    [persistirEstadoAtivo, receita.id]
  );

  useEffect(() => {
    if (fase !== 'preparacao' && fase !== 'rodando') return;

    const intervalo = window.setInterval(() => {
      sincronizarComRelogio(Date.now(), 'tick');
    }, INTERVALO_TICK_MS);

    return () => window.clearInterval(intervalo);
  }, [fase, sincronizarComRelogio]);

  useEffect(() => {
    const aoRetornar = () => {
      if (document.visibilityState === 'visible') {
        sincronizarComRelogio(Date.now(), 'retorno');
      }
    };

    document.addEventListener('visibilitychange', aoRetornar);
    window.addEventListener('pageshow', aoRetornar);
    window.addEventListener('focus', aoRetornar);

    return () => {
      document.removeEventListener('visibilitychange', aoRetornar);
      window.removeEventListener('pageshow', aoRetornar);
      window.removeEventListener('focus', aoRetornar);
    };
  }, [sincronizarComRelogio]);

  useEffect(() => {
    const precisaTelaAcesa =
      manterTelaAcesa && (fase === 'preparacao' || fase === 'rodando');

    const nav = navigator as unknown as {
      wakeLock?: {
        request: (type: 'screen') => Promise<WakeLockSentinelLike>;
      };
    };

    const liberarWakeLock = async () => {
      const atual = wakeLockSentinelRef.current;
      wakeLockSentinelRef.current = null;
      if (atual && !atual.released) {
        try {
          await atual.release();
        } catch {
          // Ignora
        }
      }
    };

    if (!precisaTelaAcesa) {
      void liberarWakeLock();
      if (!nav.wakeLock) {
        setWakeLockStatus('indisponivel');
      } else {
        setWakeLockStatus('inativa');
      }
      return;
    }

    if (!nav.wakeLock) {
      setWakeLockStatus('indisponivel');
      return;
    }

    let cancelado = false;

    const solicitarWakeLock = async () => {
      if (cancelado || document.visibilityState !== 'visible') return;
      if (wakeLockSentinelRef.current && !wakeLockSentinelRef.current.released) {
        return;
      }

      try {
        const sentinel = await nav.wakeLock!.request('screen');
        if (cancelado || !manterTelaAcesaRef.current) {
          await sentinel.release().catch(() => {});
          return;
        }

        const onRelease = () => {
          if (wakeLockSentinelRef.current === sentinel) {
            wakeLockSentinelRef.current = null;
          }
          if (!cancelado) {
            setWakeLockStatus('inativa');
          }
        };

        sentinel.addEventListener('release', onRelease);
        wakeLockSentinelRef.current = sentinel;
        setWakeLockStatus('ativa');
      } catch {
        if (!cancelado) {
          setWakeLockStatus('bloqueada');
        }
      }
    };

    void solicitarWakeLock();

    const aoMudarVisibilidade = () => {
      if (document.visibilityState === 'visible') {
        void solicitarWakeLock();
      }
    };

    document.addEventListener('visibilitychange', aoMudarVisibilidade);

    return () => {
      cancelado = true;
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      void liberarWakeLock();
    };
  }, [fase, manterTelaAcesa]);

  const ehAutor = Boolean(usuarioId && receita.autorId && usuarioId === receita.autorId);
  const temAcoesMenu = Boolean(
    onAdaptarReceita || (ehAutor && onEditarReceita) || (ehAutor && onExcluirReceita)
  );
  const avaliacoes = receita.avaliacoes ?? [];
  const mediaAvaliacoes =
    avaliacoes.length > 0
      ? (avaliacoes.reduce((soma, av) => soma + av.nota, 0) / avaliacoes.length).toFixed(1)
      : null;

  const proporcaoTexto =
    cafeEscolhido > 0
      ? `1:${Number((aguaTotalCalculada / cafeEscolhido).toFixed(1))}`
      : '';

  const aguaEtapaAtual = calcularAguaEtapa(etapaAtual, fatorDespejo);
  const aguaProximaEtapa = calcularAguaEtapa(proximaEtapa, fatorDespejo);
  const aguaAcumulada = etapasAtivas
    .slice(0, indiceSeguro + 1)
    .reduce((soma, etapa) => soma + calcularAguaEtapa(etapa, fatorDespejo), 0);

  const duracaoEtapaSeg = etapaAtual?.duracaoSegundos ?? 0;
  const duracaoEtapaMs = duracaoEtapaSeg * 1000;
  const restanteEfetivoMs = fase === 'parado' ? duracaoEtapaMs : restanteMs;
  const restanteExibidoSeg = Math.max(0, Math.ceil(restanteEfetivoMs / 1000));
  const decorridoMs =
    fase === 'preparacao' || fase === 'parado'
      ? 0
      : Math.max(0, Math.min(duracaoEtapaMs, duracaoEtapaMs - restanteEfetivoMs));

  const tempoDespejoValido =
    etapaAtual &&
    !etapaAtual.ehBypass &&
    etapaAtual.id !== 999 &&
    aguaEtapaAtual > 0 &&
    duracaoEtapaSeg > 0 &&
    typeof etapaAtual.tempoDespejoSegundos === 'number' &&
    etapaAtual.tempoDespejoSegundos > 0 &&
    etapaAtual.tempoDespejoSegundos <= duracaoEtapaSeg
      ? etapaAtual.tempoDespejoSegundos
      : null;

  const despejoContinuo =
    tempoDespejoValido !== null && tempoDespejoValido === duracaoEtapaSeg;
  const emJanelaDeDespejo =
    tempoDespejoValido !== null && decorridoMs < tempoDespejoValido * 1000;
  const restanteDespejoSeg =
    tempoDespejoValido !== null && emJanelaDeDespejo
      ? Math.max(1, Math.ceil((tempoDespejoValido * 1000 - decorridoMs) / 1000))
      : 0;

  function iniciarComPreparacao() {
    if (!etapaAtual) return;
    desbloquearAudio();
    setAvisoTimer('');
    setMostrarAvaliacoes(false);
    setMostrarRemixes(false);
    setMostrarAjusteDose(false);
    setMenuAcoesAberto(false);

    if (etapaAtual.duracaoSegundos <= 0) {
      avancarEtapa();
      return;
    }

    const agora = Date.now();
    const fim = agora + PREPARACAO_MS;

    ultimoBipeRef.current = `prep:${indiceSeguro}:3`;
    faseRef.current = 'preparacao';
    indiceRef.current = indiceSeguro;
    fimFaseMsRef.current = fim;

    setFase('preparacao');
    setIndiceEtapa(indiceSeguro);
    setFimFaseMs(fim);
    setRestanteMs(PREPARACAO_MS);
    persistirEstadoAtivo('preparacao', indiceSeguro, fim, null);

    if (somAtivoRef.current) {
      tocarBipe(600, 0.09, 0.13);
    }
  }

  function comecarJaSemEspera() {
    if (!etapaAtual) return;
    desbloquearAudio();
    setAvisoTimer('');
    setMostrarAvaliacoes(false);
    setMostrarRemixes(false);
    setMostrarAjusteDose(false);
    setMenuAcoesAberto(false);

    if (etapaAtual.duracaoSegundos <= 0) {
      avancarEtapa();
      return;
    }

    const agora = Date.now();
    const fim = agora + etapaAtual.duracaoSegundos * 1000;

    ultimoBipeRef.current = null;
    faseRef.current = 'rodando';
    indiceRef.current = indiceSeguro;
    fimFaseMsRef.current = fim;

    setFase('rodando');
    setIndiceEtapa(indiceSeguro);
    setFimFaseMs(fim);
    setRestanteMs(etapaAtual.duracaoSegundos * 1000);
    persistirEstadoAtivo('rodando', indiceSeguro, fim, null);

    if (somAtivoRef.current) {
      tocarBipe(980, 0.22, 0.17);
    }
  }

  function pausar() {
    const agora = Date.now();
    const restante =
      fimFaseMsRef.current !== null
        ? Math.max(0, fimFaseMsRef.current - agora)
        : restanteMs;

    faseRef.current = 'pausado';
    fimFaseMsRef.current = null;

    setFase('pausado');
    setFimFaseMs(null);
    setRestanteMs(restante);
    setAvisoTimer('');
    persistirEstadoAtivo('pausado', indiceSeguro, null, restante);
  }

  function retomar() {
    desbloquearAudio();
    setAvisoTimer('');

    if (restanteMs <= 0) {
      avancarEtapa();
      return;
    }

    const fim = Date.now() + restanteMs;
    faseRef.current = 'rodando';
    fimFaseMsRef.current = fim;

    setFase('rodando');
    setFimFaseMs(fim);
    persistirEstadoAtivo('rodando', indiceSeguro, fim, null);
  }

  function avancarEtapa() {
    desbloquearAudio();
    setAvisoTimer('');
    ultimoBipeRef.current = null;

    const proximoIndice = indiceSeguro + 1;

    if (proximoIndice < etapasAtivas.length) {
      const proxima = etapasAtivas[proximoIndice];
      const durMs = proxima.duracaoSegundos * 1000;

      if (faseRef.current === 'parado') {
        faseRef.current = 'parado';
        indiceRef.current = proximoIndice;
        fimFaseMsRef.current = null;

        setIndiceEtapa(proximoIndice);
        setFase('parado');
        setFimFaseMs(null);
        setRestanteMs(durMs);
        return;
      }

      if (proxima.duracaoSegundos > 0) {
        const fim = Date.now() + durMs;

        faseRef.current = 'rodando';
        indiceRef.current = proximoIndice;
        fimFaseMsRef.current = fim;

        setIndiceEtapa(proximoIndice);
        setFase('rodando');
        setFimFaseMs(fim);
        setRestanteMs(durMs);
        persistirEstadoAtivo('rodando', proximoIndice, fim, null);
      } else {
        faseRef.current = 'pausado';
        indiceRef.current = proximoIndice;
        fimFaseMsRef.current = null;

        setIndiceEtapa(proximoIndice);
        setFase('pausado');
        setFimFaseMs(null);
        setRestanteMs(0);
        persistirEstadoAtivo('pausado', proximoIndice, null, 0);
      }
    } else {
      faseRef.current = 'finalizado';
      fimFaseMsRef.current = null;

      setFase('finalizado');
      setFimFaseMs(null);
      setRestanteMs(0);
      limparSnapshot(receita.id);

      if (somAtivoRef.current) {
        tocarSomFinalizado();
      }
    }
  }

  function voltarEtapa() {
    if (indiceSeguro === 0) return;
    setAvisoTimer('');
    ultimoBipeRef.current = null;

    const indiceAnterior = indiceSeguro - 1;
    const etapaAnterior = etapasAtivas[indiceAnterior];
    const durMs = (etapaAnterior?.duracaoSegundos ?? 0) * 1000;

    if (faseRef.current === 'parado') {
      faseRef.current = 'parado';
      indiceRef.current = indiceAnterior;
      fimFaseMsRef.current = null;

      setIndiceEtapa(indiceAnterior);
      setFase('parado');
      setFimFaseMs(null);
      setRestanteMs(durMs);
      return;
    }

    faseRef.current = 'pausado';
    indiceRef.current = indiceAnterior;
    fimFaseMsRef.current = null;

    setIndiceEtapa(indiceAnterior);
    setFase('pausado');
    setFimFaseMs(null);
    setRestanteMs(durMs);
    persistirEstadoAtivo('pausado', indiceAnterior, null, durMs);
  }

  function reiniciar() {
    limparSnapshot(receita.id);
    setAvisoTimer('');
    ultimoBipeRef.current = null;

    const durMs = (etapasAtivas[0]?.duracaoSegundos ?? 0) * 1000;

    faseRef.current = 'parado';
    indiceRef.current = 0;
    fimFaseMsRef.current = null;

    setIndiceEtapa(0);
    setFase('parado');
    setFimFaseMs(null);
    setRestanteMs(durMs);
    setPreparoRegistrado(false);
  }

  function irParaAvaliacoes(abrirFormulario = false) {
    setMostrarAvaliacoes(true);
    if (abrirFormulario) {
      setSinalAbrirFormAvaliacao((atual) => atual + 1);
    }
    window.setTimeout(() => {
      secaoAvaliacoesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  async function handleConfirmarExclusaoReceita() {
    if (!onExcluirReceita) return;
    setExcluindoReceita(true);
    try {
      const ok = await onExcluirReceita();
      if (ok) {
        limparSnapshot(receita.id);
      }
    } finally {
      setExcluindoReceita(false);
      setConfirmandoExclusao(false);
    }
  }

  const segundosPrep = Math.max(1, Math.ceil(restanteMs / 1000));
  const tituloTelaAcesa = !manterTelaAcesa
    ? 'Tela normal (clique para manter acesa no preparo)'
    : wakeLockStatus === 'indisponivel'
    ? 'Manter tela acesa indisponível neste navegador'
    : wakeLockStatus === 'bloqueada'
    ? 'Tela acesa bloqueada pelo sistema'
    : wakeLockStatus === 'ativa'
    ? 'Tela mantida acesa'
    : 'Manter tela acesa durante o timer';

  const telaAcesaOk =
    manterTelaAcesa && wakeLockStatus !== 'indisponivel' && wakeLockStatus !== 'bloqueada';

  const jaDespejou =
    tempoDespejoValido !== null && fase !== 'parado' && !emJanelaDeDespejo;

  return (
    <div
      style={{
        textAlign: 'center',
        color: 'var(--nanquim)',
        padding: '0.25rem 0 1.5rem',
      }}
    >
      {/* BARRA SUPERIOR EM TRAÇO FINO */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          marginBottom: '1rem',
        }}
      >
        <button
          type="button"
          onClick={onVoltar}
          style={{
            background: 'none',
            color: 'var(--nanquim-suave)',
            border: 'none',
            padding: '4px 2px',
            cursor: 'pointer',
            fontSize: '0.86rem',
            fontWeight: 500,
          }}
        >
          ← Voltar
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button
            type="button"
            aria-label={somAtivo ? 'Desativar som' : 'Ativar som'}
            title={somAtivo ? 'Som ligado' : 'Som mudo'}
            onClick={() => {
              desbloquearAudio();
              setSomAtivo((atual) => !atual);
            }}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid transparent',
              backgroundColor: 'transparent',
              color: somAtivo ? 'var(--nanquim)' : 'var(--nanquim-sutil)',
              opacity: somAtivo ? 1 : 0.55,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            <IconeSom ativo={somAtivo} />
          </button>

          <button
            type="button"
            aria-label={tituloTelaAcesa}
            title={tituloTelaAcesa}
            onClick={() => setManterTelaAcesa((atual) => !atual)}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid transparent',
              backgroundColor: 'transparent',
              color: telaAcesaOk ? 'var(--nanquim)' : 'var(--nanquim-sutil)',
              opacity: telaAcesaOk ? 1 : 0.55,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            <IconeTela acesa={manterTelaAcesa} />
          </button>

          {!emFocoTimer && temAcoesMenu && (
            <div ref={menuAcoesRef} style={{ position: 'relative' }}>
              <button
                type="button"
                aria-label="Mais opções da receita"
                aria-expanded={menuAcoesAberto}
                onClick={() => setMenuAcoesAberto((atual) => !atual)}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  border: menuAcoesAberto ? '1px solid var(--borda-forte)' : '1px solid transparent',
                  backgroundColor: menuAcoesAberto ? 'var(--cartao)' : 'transparent',
                  color: 'var(--nanquim)',
                  cursor: 'pointer',
                  fontSize: '1.1rem',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 0,
                }}
              >
                ⋯
              </button>

              {menuAcoesAberto && (
                <div
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: '38px',
                    minWidth: '165px',
                    backgroundColor: 'var(--cartao)',
                    border: '1px solid var(--borda-forte)',
                    borderRadius: '10px',
                    boxShadow: '0 8px 20px rgba(29, 26, 22, 0.09)',
                    padding: '4px',
                    zIndex: 20,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    textAlign: 'left',
                  }}
                >
                  {onAdaptarReceita && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuAcoesAberto(false);
                        onAdaptarReceita();
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        borderRadius: '7px',
                        padding: '8px 10px',
                        textAlign: 'left',
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        color: 'var(--terracota)',
                        cursor: 'pointer',
                      }}
                    >
                      ↳ Adaptar (Remix)
                    </button>
                  )}

                  {ehAutor && onEditarReceita && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuAcoesAberto(false);
                        onEditarReceita();
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        borderRadius: '7px',
                        padding: '8px 10px',
                        textAlign: 'left',
                        fontSize: '0.84rem',
                        color: 'var(--nanquim)',
                        cursor: 'pointer',
                      }}
                    >
                      Editar receita
                    </button>
                  )}

                  {ehAutor && onExcluirReceita && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuAcoesAberto(false);
                        setConfirmandoExclusao(true);
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        borderRadius: '7px',
                        padding: '8px 10px',
                        textAlign: 'left',
                        fontSize: '0.84rem',
                        color: 'var(--perigo)',
                        cursor: 'pointer',
                      }}
                    >
                      Excluir receita
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* CONFIRMAÇÃO DE EXCLUSÃO */}
      {confirmandoExclusao && ehAutor && onExcluirReceita && (
        <div
          style={{
            backgroundColor: 'var(--perigo-fundo)',
            border: '1px solid var(--perigo-borda)',
            borderRadius: '10px',
            padding: '10px 12px',
            marginBottom: '1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            fontSize: '0.82rem',
            color: 'var(--perigo)',
            textAlign: 'left',
          }}
        >
          <span>Excluir esta receita? Os preparos do diário serão mantidos.</span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              disabled={excluindoReceita}
              onClick={handleConfirmarExclusaoReceita}
              style={{
                backgroundColor: 'var(--perigo)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '5px 10px',
                fontWeight: 600,
                cursor: excluindoReceita ? 'wait' : 'pointer',
                fontSize: '0.78rem',
              }}
            >
              {excluindoReceita ? 'Excluindo...' : 'Sim, excluir'}
            </button>
            <button
              type="button"
              disabled={excluindoReceita}
              onClick={() => setConfirmandoExclusao(false)}
              style={{
                backgroundColor: 'var(--cartao)',
                color: 'var(--nanquim)',
                border: '1px solid var(--borda-forte)',
                borderRadius: '6px',
                padding: '5px 10px',
                cursor: 'pointer',
                fontSize: '0.78rem',
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* CABEÇALHO EDITORIAL + DOSE SEM CAIXAS */}
      <h2 style={{ margin: '0 0 0.25rem 0', fontSize: '1.6rem', fontWeight: 600 }}>
        {receita.nome}
      </h2>

      {!emFocoTimer && (
        <div style={{ marginBottom: '0.9rem' }}>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--nanquim-suave)' }}>
            {receita.metodo}
            {receita.temperaturaC != null && receita.temperaturaC > 0 ? ` · ${receita.temperaturaC}°C` : ''}
            {` · ${receita.moagem} · ${receita.autor}`}
            {receita.publica === false ? ' · Privada' : ''}
          </p>

          {!finalizado && (
            <div
              style={{
                marginTop: '0.55rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
                justifyContent: 'center',
                fontFamily: 'var(--fonte-mono)',
                fontSize: '0.84rem',
                color: 'var(--nanquim)',
              }}
            >
              <span>
                <strong>{cafeEscolhido}g</strong> → <strong style={{ color: 'var(--despejo)' }}>{aguaTotalCalculada}g</strong>
                {proporcaoTexto && (
                  <span style={{ color: 'var(--nanquim-sutil)', marginLeft: '5px', fontSize: '0.76rem' }}>
                    ({proporcaoTexto})
                  </span>
                )}
              </span>

              {usarBypass && (
                <span
                  style={{
                    fontSize: '0.7rem',
                    fontFamily: 'var(--fonte-texto)',
                    color: 'var(--despejo)',
                    borderBottom: '1px dotted var(--despejo)',
                  }}
                >
                  +{aguaBypass}g bypass
                </span>
              )}

              {!emAndamento && (
                <button
                  type="button"
                  onClick={() => setMostrarAjusteDose((atual) => !atual)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '2px 4px',
                    fontSize: '0.78rem',
                    fontFamily: 'var(--fonte-texto)',
                    fontWeight: 600,
                    color: 'var(--terracota)',
                    textDecoration: 'underline',
                    textUnderlineOffset: '3px',
                    cursor: 'pointer',
                  }}
                >
                  {mostrarAjusteDose ? 'fechar' : 'ajustar'}
                </button>
              )}
            </div>
          )}

          {receita.receitaOrigemId && receitaOrigem && onAbrirReceita && (
            <div>
              <button
                type="button"
                onClick={() => onAbrirReceita(receitaOrigem.id)}
                style={{
                  marginTop: '4px',
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  fontSize: '0.74rem',
                  color: 'var(--nanquim-sutil)',
                  cursor: 'pointer',
                }}
              >
                ↳ Adaptada de <strong>{receitaOrigem.nome}</strong>
              </button>
            </div>
          )}
        </div>
      )}

      {/* PAINEL DE AJUSTE DE DOSE (SÓ APARECE QUANDO ABERTO) */}
      {!emFocoTimer && !finalizado && mostrarAjusteDose && !emAndamento && (
        <div
          style={{
            backgroundColor: 'var(--cartao)',
            border: '1px solid var(--borda)',
            borderRadius: '10px',
            padding: '0.85rem',
            marginBottom: '1rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              aria-label="Diminuir dose de café em 1g"
              onClick={() => aplicarCafeEscolhido(cafeEscolhido - 1)}
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                border: '1px solid var(--borda-forte)',
                backgroundColor: 'var(--papel)',
                color: 'var(--nanquim)',
                fontSize: '1.1rem',
                cursor: 'pointer',
              }}
            >
              −
            </button>

            <input
              type="text"
              inputMode="numeric"
              aria-label="Dose de café em gramas"
              value={cafeInput}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => handleCafeInputChange(e.target.value)}
              onBlur={handleCafeInputBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              style={{
                width: '66px',
                padding: '5px',
                fontFamily: 'var(--fonte-mono)',
                fontSize: '1.05rem',
                fontWeight: 600,
                textAlign: 'center',
                borderRadius: '8px',
                border: '1px solid var(--borda-forte)',
                backgroundColor: 'var(--cartao)',
                color: 'var(--nanquim)',
              }}
            />

            <button
              type="button"
              aria-label="Aumentar dose de café em 1g"
              onClick={() => aplicarCafeEscolhido(cafeEscolhido + 1)}
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                border: '1px solid var(--borda-forte)',
                backgroundColor: 'var(--papel)',
                color: 'var(--nanquim)',
                fontSize: '1.1rem',
                cursor: 'pointer',
              }}
            >
              +
            </button>
          </div>

          {doseDiminuida && (
            <p style={{ fontSize: '0.78rem', color: 'var(--terracota)', margin: '0.55rem 0 0 0' }}>
              Dose menor: afine levemente a moagem.
            </p>
          )}

          {doseAumentada && (
            <div style={{ marginTop: '0.7rem', textAlign: 'left' }}>
              <p style={{ fontSize: '0.78rem', fontWeight: 600, margin: '0 0 0.4rem 0', color: 'var(--nanquim)' }}>
                Ajuste para dose maior:
              </p>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setEstrategia('moagem')}
                  style={{
                    flex: 1,
                    minWidth: '95px',
                    padding: '6px',
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                    borderRadius: '6px',
                    border: estrategia === 'moagem' ? '1.5px solid var(--terracota)' : '1px solid var(--borda-forte)',
                    backgroundColor: estrategia === 'moagem' ? 'var(--terracota-fundo)' : 'var(--cartao)',
                    color: estrategia === 'moagem' ? 'var(--terracota)' : 'var(--nanquim)',
                    fontWeight: estrategia === 'moagem' ? 600 : 400,
                  }}
                >
                  Engrossar moagem
                </button>

                {!receitaJaTemBypass && (
                  <button
                    type="button"
                    onClick={() => setEstrategia('bypass')}
                    style={{
                      flex: 1,
                      minWidth: '95px',
                      padding: '6px',
                      fontSize: '0.76rem',
                      cursor: 'pointer',
                      borderRadius: '6px',
                      border: estrategia === 'bypass' ? '1.5px solid var(--despejo)' : '1px solid var(--borda-forte)',
                      backgroundColor: estrategia === 'bypass' ? 'var(--despejo-fundo)' : 'var(--cartao)',
                      color: estrategia === 'bypass' ? 'var(--despejo)' : 'var(--nanquim)',
                      fontWeight: estrategia === 'bypass' ? 600 : 400,
                    }}
                  >
                    Bypass (25%)
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setEstrategia('manter')}
                  style={{
                    flex: 1,
                    minWidth: '85px',
                    padding: '6px',
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                    borderRadius: '6px',
                    border: estrategia === 'manter' ? '1.5px solid var(--nanquim)' : '1px solid var(--borda-forte)',
                    backgroundColor: estrategia === 'manter' ? 'var(--papel-escuro)' : 'var(--cartao)',
                    color: 'var(--nanquim)',
                    fontWeight: estrategia === 'manter' ? 600 : 400,
                  }}
                >
                  Manter igual
                </button>
              </div>

              {receitaJaTemBypass && (
                <p style={{ fontSize: '0.75rem', color: 'var(--despejo)', margin: '0.45rem 0 0 0' }}>
                  Esta receita já tem etapa de Bypass recalculada automaticamente.
                </p>
              )}

              <div style={{ marginTop: '0.4rem' }}>
                <button
                  type="button"
                  onClick={() => setMostrarInfoBypass((atual) => !atual)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--despejo)',
                    fontSize: '0.75rem',
                    cursor: 'pointer',
                    padding: 0,
                    textDecoration: 'underline',
                  }}
                >
                  {mostrarInfoBypass ? 'Ocultar explicação' : 'O que é bypass?'}
                </button>

                {mostrarInfoBypass && (
                  <p style={{ fontSize: '0.77rem', color: 'var(--nanquim-suave)', margin: '6px 0 0 0', lineHeight: 1.4 }}>
                    <strong>Bypass</strong> é passar 75% da água pelo pó e completar os 25% restantes direto na jarra, evitando amargor ou entupimento em doses maiores.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* AVISO DE RESTAURAÇÃO / SINCRONIZAÇÃO */}
      {avisoTimer && (
        <div
          style={{
            backgroundColor: 'var(--despejo-fundo)',
            border: '1px solid var(--despejo-borda)',
            color: 'var(--despejo)',
            borderRadius: '8px',
            padding: '7px 10px',
            fontSize: '0.78rem',
            marginBottom: '0.9rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <span>{avisoTimer}</span>
          {emAndamento && (
            <button
              type="button"
              onClick={reiniciar}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--despejo)',
                textDecoration: 'underline',
                fontSize: '0.75rem',
                cursor: 'pointer',
              }}
            >
              Reiniciar
            </button>
          )}
        </div>
      )}

      {/* TRAÇO FINO DE PROGRESSO DAS ETAPAS */}
      <div style={{ display: 'flex', gap: '5px', margin: '0.25rem 0 1.35rem 0' }}>
        {etapasAtivas.map((etapa, index) => {
          const concluida = finalizado || index < indiceSeguro;
          const atual = !finalizado && index === indiceSeguro;

          return (
            <div
              key={etapa.id}
              title={etapa.titulo}
              style={{
                flex: 1,
                height: '3px',
                borderRadius: '999px',
                backgroundColor: concluida
                  ? 'var(--nanquim)'
                  : atual
                  ? 'var(--terracota)'
                  : 'var(--borda)',
                transition: 'background-color 0.25s',
              }}
            />
          );
        })}
      </div>

      {/* ÁREA PRINCIPAL — DIRETO NO PAPEL, SEM CAIXA PESADA */}
      {finalizado ? (
        <div
          style={{
            padding: '1.75rem 1rem',
            borderTop: '1px solid var(--borda)',
            borderBottom: '1px solid var(--borda)',
          }}
        >
          <h2 style={{ color: 'var(--sucesso)', margin: '0 0 0.35rem 0', fontSize: '1.6rem' }}>
            Café pronto
          </h2>
          <p
            style={{
              margin: '0 0 1.25rem 0',
              fontSize: '0.88rem',
              fontFamily: 'var(--fonte-mono)',
              color: 'var(--nanquim-suave)',
            }}
          >
            {cafeEscolhido}g café / {aguaTotalCalculada}g água
            {usarBypass ? ` (+${aguaBypass}g bypass)` : ''}
          </p>

          {onRegistrarPreparo && (
            <div style={{ marginBottom: '0.8rem' }}>
              <button
                type="button"
                disabled={registrandoPreparo || preparoRegistrado}
                onClick={async () => {
                  setRegistrandoPreparo(true);
                  try {
                    const ok = await onRegistrarPreparo({
                      receitaId: receita.id,
                      cafeGramas: cafeEscolhido,
                      aguaTotalGramas: aguaTotalCalculada,
                      usouBypass: usarBypass,
                      aguaBypassGramas: aguaBypass,
                    });
                    if (ok) setPreparoRegistrado(true);
                  } finally {
                    setRegistrandoPreparo(false);
                  }
                }}
                style={{
                  padding: '10px 22px',
                  fontSize: '0.9rem',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: preparoRegistrado ? 'var(--sucesso)' : 'var(--nanquim)',
                  color: 'var(--cartao)',
                  fontWeight: 600,
                  cursor: registrandoPreparo || preparoRegistrado ? 'default' : 'pointer',
                }}
              >
                {preparoRegistrado
                  ? '✓ Registrado no diário'
                  : registrandoPreparo
                  ? 'Registrando...'
                  : 'Registrar no meu diário'}
              </button>
            </div>
          )}

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={reiniciar}
              style={{
                padding: '8px 16px',
                fontSize: '0.86rem',
                borderRadius: '8px',
                border: '1px solid var(--borda-forte)',
                backgroundColor: 'transparent',
                color: 'var(--nanquim)',
                cursor: 'pointer',
              }}
            >
              Fazer novamente
            </button>
            <button
              type="button"
              onClick={() => irParaAvaliacoes(true)}
              style={{
                padding: '8px 14px',
                fontSize: '0.86rem',
                cursor: 'pointer',
                backgroundColor: 'transparent',
                border: '1px solid var(--terracota-borda)',
                borderRadius: '8px',
                color: 'var(--terracota)',
                fontWeight: 600,
              }}
            >
              Avaliar xícara ↓
            </button>
          </div>
        </div>
      ) : etapaAtual ? (
        <div>
          <span
            style={{
              fontFamily: 'var(--fonte-mono)',
              fontSize: '0.7rem',
              fontWeight: 600,
              color: 'var(--nanquim-sutil)',
              letterSpacing: '0.1em',
            }}
          >
            ETAPA {indiceSeguro + 1} / {etapasAtivas.length}
          </span>

          <h3 style={{ margin: '0.2rem 0 0.35rem 0', fontSize: '1.35rem', fontWeight: 600 }}>
            {etapaAtual.titulo}
          </h3>

          <p
            style={{
              margin: '0 auto 1rem',
              maxWidth: '410px',
              fontSize: '0.9rem',
              color: 'var(--nanquim-suave)',
              lineHeight: 1.45,
            }}
          >
            {etapaAtual.instrucao}
          </p>

          {/* LEITURA LIMPA DE BALANÇA (SEM CAIXAS COLORIDAS) */}
          {aguaEtapaAtual > 0 && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '22px',
                marginBottom: '0.65rem',
                padding: '2px 8px',
              }}
            >
              <div style={{ textAlign: 'center' }}>
                <span
                  style={{
                    fontSize: '0.64rem',
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    color: jaDespejou ? 'var(--nanquim-sutil)' : 'var(--despejo)',
                    display: 'block',
                  }}
                >
                  {jaDespejou ? 'DESPEJADO' : 'DESPEJAR'}
                </span>
                <strong
                  style={{
                    fontFamily: 'var(--fonte-mono)',
                    fontSize: '1.4rem',
                    color: jaDespejou ? 'var(--nanquim-sutil)' : 'var(--despejo)',
                  }}
                >
                  +{aguaEtapaAtual}g
                </strong>
              </div>

              <div style={{ width: '1px', height: '30px', backgroundColor: 'var(--borda)' }} />

              <div style={{ textAlign: 'center' }}>
                <span
                  style={{
                    fontSize: '0.64rem',
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    color: 'var(--nanquim-sutil)',
                    display: 'block',
                  }}
                >
                  BALANÇA
                </span>
                <strong
                  style={{
                    fontFamily: 'var(--fonte-mono)',
                    fontSize: '1.4rem',
                    color: 'var(--nanquim)',
                  }}
                >
                  {aguaAcumulada}g
                </strong>
              </div>
            </div>
          )}

          {/* CRONÔMETRO CIRCULAR COM HACHURA */}
          {duracaoEtapaSeg > 0 && (
            <CronometroLiquido
              fase={fase}
              duracaoEtapaSeg={duracaoEtapaSeg}
              decorridoMs={decorridoMs}
              restanteExibidoSeg={restanteExibidoSeg}
              segundosPrep={segundosPrep}
              tempoDespejoValido={tempoDespejoValido}
              despejoContinuo={despejoContinuo}
              emJanelaDeDespejo={emJanelaDeDespejo}
              restanteDespejoSeg={restanteDespejoSeg}
            />
          )}

          {emFocoTimer && proximaEtapa && (
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.78rem', color: 'var(--nanquim-sutil)' }}>
              Próxima: <strong style={{ color: 'var(--nanquim-suave)' }}>{proximaEtapa.titulo}</strong>
              {aguaProximaEtapa > 0 ? ` (+${aguaProximaEtapa}g)` : ''}
            </p>
          )}

          {/* CONTROLES ESSENCIAIS */}
          {fase === 'preparacao' ? (
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '1rem' }}>
              <button
                type="button"
                onClick={comecarJaSemEspera}
                style={{
                  padding: '11px 22px',
                  fontSize: '0.92rem',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: 'var(--nanquim)',
                  color: 'var(--cartao)',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Começar já →
              </button>
              <button
                type="button"
                onClick={reiniciar}
                style={{
                  padding: '11px 16px',
                  fontSize: '0.9rem',
                  borderRadius: '10px',
                  border: '1px solid var(--borda-forte)',
                  backgroundColor: 'transparent',
                  color: 'var(--nanquim)',
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', alignItems: 'center', marginTop: '1rem' }}>
              <button
                type="button"
                aria-label="Etapa anterior"
                onClick={voltarEtapa}
                disabled={indiceSeguro === 0}
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '10px',
                  border: '1px solid var(--borda-forte)',
                  backgroundColor: 'transparent',
                  color: 'var(--nanquim)',
                  fontSize: '1.05rem',
                  cursor: indiceSeguro === 0 ? 'not-allowed' : 'pointer',
                  opacity: indiceSeguro === 0 ? 0.28 : 1,
                }}
              >
                ←
              </button>

              {duracaoEtapaSeg > 0 && (
                fase === 'rodando' ? (
                  <button
                    type="button"
                    onClick={pausar}
                    style={{
                      minWidth: '154px',
                      height: '44px',
                      padding: '0 22px',
                      fontSize: '0.94rem',
                      cursor: 'pointer',
                      borderRadius: '10px',
                      border: '1.5px solid var(--nanquim)',
                      backgroundColor: 'transparent',
                      color: 'var(--nanquim)',
                      fontWeight: 600,
                    }}
                  >
                    Pausar
                  </button>
                ) : fase === 'parado' ? (
                  <button
                    type="button"
                    onClick={iniciarComPreparacao}
                    style={{
                      minWidth: '170px',
                      height: '44px',
                      padding: '0 24px',
                      fontSize: '0.94rem',
                      cursor: 'pointer',
                      fontWeight: 600,
                      borderRadius: '10px',
                      border: 'none',
                      backgroundColor: 'var(--nanquim)',
                      color: 'var(--cartao)',
                    }}
                  >
                    Iniciar preparo
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={retomar}
                    style={{
                      minWidth: '154px',
                      height: '44px',
                      padding: '0 22px',
                      fontSize: '0.94rem',
                      cursor: 'pointer',
                      fontWeight: 600,
                      borderRadius: '10px',
                      border: 'none',
                      backgroundColor: 'var(--terracota)',
                      color: 'var(--cartao)',
                    }}
                  >
                    Retomar
                  </button>
                )
              )}

              <button
                type="button"
                aria-label={duracaoEtapaSeg === 0 ? 'Concluir etapa e avançar' : 'Pular para próxima etapa'}
                onClick={avancarEtapa}
                style={{
                  minWidth: duracaoEtapaSeg === 0 ? '160px' : '44px',
                  height: '44px',
                  padding: duracaoEtapaSeg === 0 ? '0 18px' : 0,
                  borderRadius: '10px',
                  border: duracaoEtapaSeg === 0 ? 'none' : '1px solid var(--borda-forte)',
                  backgroundColor: duracaoEtapaSeg === 0 ? 'var(--nanquim)' : 'transparent',
                  color: duracaoEtapaSeg === 0 ? 'var(--cartao)' : 'var(--nanquim)',
                  fontSize: duracaoEtapaSeg === 0 ? '0.92rem' : '1.05rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {duracaoEtapaSeg === 0 ? 'Pronto, próximo →' : '→'}
              </button>
            </div>
          )}

          {emAndamento && fase !== 'preparacao' && (
            <div style={{ marginTop: '0.75rem' }}>
              <button
                type="button"
                onClick={reiniciar}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--nanquim-sutil)',
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                Reiniciar preparo
              </button>
            </div>
          )}
        </div>
      ) : null}

      {/* RODAPÉ EDITORIAL COM LINHAS FINAS (SEM CARDS PESADOS) */}
      {!emFocoTimer && (
        <div style={{ marginTop: '1.75rem', textAlign: 'left' }}>
          {remixes.length > 0 && (
            <div style={{ borderTop: '1px solid var(--borda)' }}>
              <button
                type="button"
                aria-expanded={mostrarRemixes}
                onClick={() => setMostrarRemixes((atual) => !atual)}
                style={{
                  width: '100%',
                  background: 'none',
                  border: 'none',
                  padding: '12px 2px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  cursor: 'pointer',
                  color: 'var(--terracota)',
                  fontWeight: 600,
                  fontSize: '0.86rem',
                }}
              >
                <span>↳ Adaptações ({remixes.length})</span>
                <span style={{ fontSize: '0.76rem' }}>{mostrarRemixes ? 'Ocultar ▲' : 'Ver ▼'}</span>
              </button>

              {mostrarRemixes && (
                <div style={{ paddingBottom: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {remixes.map((remix) => (
                    <button
                      key={remix.id}
                      type="button"
                      onClick={() => onAbrirReceita?.(remix.id)}
                      style={{
                        textAlign: 'left',
                        backgroundColor: 'var(--cartao)',
                        color: 'var(--nanquim)',
                        border: '1px solid var(--borda)',
                        borderRadius: '8px',
                        padding: '8px 10px',
                        cursor: onAbrirReceita ? 'pointer' : 'default',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <span>
                        <strong>{remix.nome}</strong>
                        <span style={{ fontSize: '0.78rem', color: 'var(--nanquim-suave)', marginLeft: '6px' }}>
                          por {remix.autor}
                        </span>
                      </span>
                      {remix.metodo && (
                        <span style={{ fontSize: '0.7rem', color: 'var(--terracota)', fontWeight: 700, textTransform: 'uppercase' }}>
                          {remix.metodo}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div ref={secaoAvaliacoesRef} style={{ borderTop: '1px solid var(--borda)' }}>
            <button
              type="button"
              aria-expanded={mostrarAvaliacoes}
              onClick={() => setMostrarAvaliacoes((atual) => !atual)}
              style={{
                width: '100%',
                background: 'none',
                border: 'none',
                padding: '12px 2px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                cursor: 'pointer',
                color: 'var(--nanquim)',
                fontWeight: 600,
                fontSize: '0.86rem',
              }}
            >
              <span>
                Avaliações ({avaliacoes.length})
                {mediaAvaliacoes && (
                  <span style={{ marginLeft: '8px', color: 'var(--terracota)', fontFamily: 'var(--fonte-mono)', fontSize: '0.82rem' }}>
                    ★ {mediaAvaliacoes}
                  </span>
                )}
              </span>
              <span style={{ fontSize: '0.76rem', color: 'var(--nanquim-sutil)' }}>
                {mostrarAvaliacoes ? 'Ocultar ▲' : 'Ver ▼'}
              </span>
            </button>

            {mostrarAvaliacoes && (
              <div style={{ paddingBottom: '12px' }}>
                <Avaliacoes
                  avaliacoes={avaliacoes}
                  onAdicionarAvaliacao={onAdicionarAvaliacao}
                  onExcluirAvaliacao={onExcluirAvaliacao}
                  usuarioId={usuarioId}
                  autorNome={autorNome}
                  moedorPadrao={moedorPadrao}
                  mostrarTitulo={false}
                  sinalAbrirFormulario={sinalAbrirFormAvaliacao}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}