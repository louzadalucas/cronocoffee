import { useState, useEffect, useRef, useCallback } from 'react';
import type { Avaliacao, DadosPreparo, Etapa, Receita } from './types';
import { Avaliacoes } from './Avaliacoes';

const PREPARACAO_MS = 3000;
const INTERVALO_TICK_MS = 200;
const MAX_IDADE_SNAPSHOT_MS = 2 * 60 * 60 * 1000; // 2 horas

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
      : 'Preparo em andamento restaurado com o tempo sincronizado.',
  };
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
  const [mostrarInfoBypass, setMostrarInfoBypass] = useState(false);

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

  const secaoAvaliacoesRef = useRef<HTMLDivElement>(null);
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
  const finalizado = fase === 'finalizado';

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
            setAvisoTimer('Tempo sincronizado — o preparo foi concluído enquanto a tela estava fora.');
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
            setAvisoTimer(`Tempo sincronizado após retorno — etapa ${res.indiceEtapa + 1} de ${etapas.length}.`);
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
  const avaliacoes = receita.avaliacoes ?? [];
  const mediaAvaliacoes =
    avaliacoes.length > 0
      ? (avaliacoes.reduce((soma, av) => soma + av.nota, 0) / avaliacoes.length).toFixed(1)
      : null;

  const aguaEtapaAtual = calcularAguaEtapa(etapaAtual, fatorDespejo);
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
  const fimDespejoNoTimerSeg =
    tempoDespejoValido !== null ? duracaoEtapaSeg - tempoDespejoValido : 0;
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
      const proximaEtapa = etapasAtivas[proximoIndice];
      const durMs = proximaEtapa.duracaoSegundos * 1000;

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

      if (proximaEtapa.duracaoSegundos > 0) {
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

  function irParaAvaliacoes() {
    secaoAvaliacoesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
  const progressoSimplesPct =
    duracaoEtapaMs > 0 ? Math.min(100, (decorridoMs / duracaoEtapaMs) * 100) : 0;

  return (
    <div
      style={{
        textAlign: 'center',
        colorScheme: 'light',
        color: '#1f2937',
        backgroundColor: '#ffffff',
        border: '1px solid #e5e7eb',
        borderRadius: '14px',
        padding: '1rem',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '1rem',
        }}
      >
        <button
          onClick={onVoltar}
          style={{
            backgroundColor: '#ffffff',
            color: '#1f2937',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            padding: '7px 12px',
            cursor: 'pointer',
            fontSize: '0.9rem',
          }}
        >
          ← Voltar ao catálogo
        </button>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {ehAutor && onEditarReceita && (
            <button
              onClick={onEditarReceita}
              style={{
                backgroundColor: '#ffffff',
                border: '1px solid #cbd5e1',
                color: '#374151',
                borderRadius: '8px',
                padding: '7px 10px',
                cursor: 'pointer',
                fontSize: '0.82rem',
              }}
            >
              Editar
            </button>
          )}

          {ehAutor && onExcluirReceita && (
            <button
              onClick={() => setConfirmandoExclusao((atual) => !atual)}
              style={{
                backgroundColor: '#ffffff',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                borderRadius: '8px',
                padding: '7px 10px',
                cursor: 'pointer',
                fontSize: '0.82rem',
              }}
            >
              Excluir
            </button>
          )}

          {onAdaptarReceita && (
            <button
              onClick={onAdaptarReceita}
              style={{
                backgroundColor: '#fef3c7',
                border: '1px solid #d97706',
                color: '#92400e',
                borderRadius: '8px',
                padding: '7px 12px',
                cursor: 'pointer',
                fontSize: '0.85rem',
                fontWeight: 'bold',
              }}
            >
              Adaptar (Remix)
            </button>
          )}
        </div>
      </div>

      {confirmandoExclusao && ehAutor && onExcluirReceita && (
        <div
          style={{
            backgroundColor: '#fef2f2',
            border: '1px solid #fca5a5',
            borderRadius: '10px',
            padding: '10px 12px',
            marginBottom: '1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            fontSize: '0.84rem',
            color: '#991b1b',
          }}
        >
          <span>Tem certeza? Os preparos no diário serão mantidos como &quot;Receita removida&quot;.</span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              disabled={excluindoReceita}
              onClick={handleConfirmarExclusaoReceita}
              style={{
                backgroundColor: '#dc2626',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '5px 12px',
                fontWeight: 'bold',
                cursor: excluindoReceita ? 'wait' : 'pointer',
                fontSize: '0.8rem',
              }}
            >
              {excluindoReceita ? 'Excluindo...' : 'Sim, excluir'}
            </button>
            <button
              disabled={excluindoReceita}
              onClick={() => setConfirmandoExclusao(false)}
              style={{
                backgroundColor: '#ffffff',
                color: '#1f2937',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                padding: '5px 10px',
                cursor: 'pointer',
                fontSize: '0.8rem',
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <h2 style={{ margin: '0 0 0.25rem 0', color: '#111827' }}>{receita.nome}</h2>
      <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.9rem', color: '#4b5563' }}>
        {receita.metodo}
        {receita.temperaturaC != null && receita.temperaturaC > 0
          ? ` • ${receita.temperaturaC}°C`
          : ''}
        {` • Moagem ${receita.moagem} • por ${receita.autor}`}
        {receita.publica === false ? ' • Privada' : ''}
      </p>

      {/* ATALHO PARA AVALIAÇÕES ANTES DO PREPARO */}
      <div style={{ margin: '0 0 0.9rem 0', display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={irParaAvaliacoes}
          style={{
            backgroundColor: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: '16px',
            padding: '5px 12px',
            fontSize: '0.8rem',
            color: '#92400e',
            cursor: 'pointer',
          }}
        >
          {mediaAvaliacoes
            ? `★ ${mediaAvaliacoes} (${avaliacoes.length}) • ver dicas antes de preparar ↓`
            : 'Sem avaliações ainda • ir para avaliações ↓'}
        </button>

        {receita.receitaOrigemId &&
          (receitaOrigem && onAbrirReceita ? (
            <button
              type="button"
              onClick={() => onAbrirReceita(receitaOrigem.id)}
              style={{
                backgroundColor: '#fef3c7',
                border: '1px solid #f59e0b',
                borderRadius: '16px',
                padding: '5px 12px',
                fontSize: '0.8rem',
                color: '#92400e',
                cursor: 'pointer',
              }}
            >
              ↳ Adaptada de <strong>{receitaOrigem.nome}</strong> (por {receitaOrigem.autor})
            </button>
          ) : (
            <span
              style={{
                display: 'inline-block',
                backgroundColor: '#f3f4f6',
                borderRadius: '16px',
                padding: '5px 12px',
                fontSize: '0.8rem',
                color: '#4b5563',
              }}
            >
              ↳ Adaptada de outra receita da comunidade
            </span>
          ))}
      </div>

      {/* CALCULADORA DE PROPORÇÃO */}
      <div
        style={{
          backgroundColor: '#f8fafc',
          padding: '1rem',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          marginBottom: '1rem',
          color: '#1f2937',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            disabled={emAndamento}
            aria-label="Diminuir dose de café em 1g"
            onClick={() => aplicarCafeEscolhido(cafeEscolhido - 1)}
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#111827',
              fontSize: '1.25rem',
              fontWeight: 700,
              cursor: emAndamento ? 'not-allowed' : 'pointer',
              opacity: emAndamento ? 0.45 : 1,
            }}
          >
            -
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Dose de café em gramas"
              disabled={emAndamento}
              value={cafeInput}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => handleCafeInputChange(e.target.value)}
              onBlur={handleCafeInputBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              style={{
                width: '68px',
                padding: '7px 8px',
                fontSize: '1.2rem',
                fontWeight: 700,
                textAlign: 'center',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: emAndamento ? '#f1f5f9' : '#ffffff',
                color: '#111827',
                colorScheme: 'light',
                boxSizing: 'border-box',
              }}
            />
            <span style={{ fontSize: '0.95rem', color: '#374151' }}>g café</span>
            <span style={{ margin: '0 4px', color: '#6b7280' }}>→</span>
            <strong style={{ fontSize: '1.3rem', color: '#1d4ed8' }}>{aguaTotalCalculada}g</strong>
            <span style={{ fontSize: '0.95rem', color: '#374151' }}>água</span>
          </div>

          <button
            type="button"
            disabled={emAndamento}
            aria-label="Aumentar dose de café em 1g"
            onClick={() => aplicarCafeEscolhido(cafeEscolhido + 1)}
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#111827',
              fontSize: '1.25rem',
              fontWeight: 700,
              cursor: emAndamento ? 'not-allowed' : 'pointer',
              opacity: emAndamento ? 0.45 : 1,
            }}
          >
            +
          </button>
        </div>

        {!emAndamento && (
          <p style={{ fontSize: '0.75rem', color: '#6b7280', margin: '0.45rem 0 0 0' }}>
            Ajuste entre 5g e 60g pelos botões ou digitando direto no campo.
          </p>
        )}

        {emAndamento && (
          <p style={{ fontSize: '0.76rem', color: '#6b7280', margin: '0.5rem 0 0 0' }}>
            Dose e estratégia travadas enquanto o preparo está em andamento. Reinicie para alterar.
          </p>
        )}

        {doseDiminuida && (
          <p style={{ fontSize: '0.85rem', color: '#b45309', margin: '0.75rem 0 0 0' }}>
            💡 Dose menor: afine levemente a moagem para a água não passar rápido demais.
          </p>
        )}

        {doseAumentada && (
          <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0', textAlign: 'left' }}>
            <p style={{ fontSize: '0.85rem', fontWeight: 'bold', margin: '0 0 0.5rem 0', color: '#374151' }}>
              Dose aumentada! Como você prefere ajustar a extração?
            </p>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                disabled={emAndamento}
                onClick={() => setEstrategia('moagem')}
                style={{
                  flex: 1,
                  minWidth: '100px',
                  padding: '8px',
                  fontSize: '0.8rem',
                  cursor: emAndamento ? 'not-allowed' : 'pointer',
                  opacity: emAndamento ? 0.65 : 1,
                  borderRadius: '6px',
                  border: estrategia === 'moagem' ? '2px solid #d97706' : '1px solid #cbd5e1',
                  backgroundColor: estrategia === 'moagem' ? '#fef3c7' : '#ffffff',
                  color: estrategia === 'moagem' ? '#92400e' : '#1f2937',
                  fontWeight: estrategia === 'moagem' ? 'bold' : 'normal',
                }}
              >
                Engrossar moagem
              </button>

              {!receitaJaTemBypass && (
                <button
                  disabled={emAndamento}
                  onClick={() => setEstrategia('bypass')}
                  style={{
                    flex: 1,
                    minWidth: '100px',
                    padding: '8px',
                    fontSize: '0.8rem',
                    cursor: emAndamento ? 'not-allowed' : 'pointer',
                    opacity: emAndamento ? 0.65 : 1,
                    borderRadius: '6px',
                    border: estrategia === 'bypass' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    backgroundColor: estrategia === 'bypass' ? '#dbeafe' : '#ffffff',
                    color: estrategia === 'bypass' ? '#1e3a8a' : '#1f2937',
                    fontWeight: estrategia === 'bypass' ? 'bold' : 'normal',
                  }}
                >
                  Fazer Bypass (25%)
                </button>
              )}

              <button
                disabled={emAndamento}
                onClick={() => setEstrategia('manter')}
                style={{
                  flex: 1,
                  minWidth: '100px',
                  padding: '8px',
                  fontSize: '0.8rem',
                  cursor: emAndamento ? 'not-allowed' : 'pointer',
                  opacity: emAndamento ? 0.65 : 1,
                  borderRadius: '6px',
                  border: estrategia === 'manter' ? '2px solid #4b5563' : '1px solid #cbd5e1',
                  backgroundColor: estrategia === 'manter' ? '#e5e7eb' : '#ffffff',
                  color: '#1f2937',
                  fontWeight: estrategia === 'manter' ? 'bold' : 'normal',
                }}
              >
                Manter igual
              </button>
            </div>

            {receitaJaTemBypass && (
              <p style={{ fontSize: '0.8rem', color: '#1d4ed8', margin: '0.5rem 0 0 0' }}>
                ℹ️ Esta receita já possui etapa de Bypass — ela foi recalculada proporcionalmente.
              </p>
            )}

            <div style={{ marginTop: '0.5rem' }}>
              <button
                onClick={() => setMostrarInfoBypass(!mostrarInfoBypass)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#2563eb',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  padding: 0,
                  textDecoration: 'underline',
                }}
              >
                {mostrarInfoBypass ? 'Esconder explicação' : '(?) O que é bypass?'}
              </button>

              {mostrarInfoBypass && (
                <p style={{ fontSize: '0.8rem', color: '#374151', backgroundColor: '#ffffff', padding: '8px', borderRadius: '6px', marginTop: '6px', border: '1px solid #e2e8f0' }}>
                  <strong>Bypass</strong> é adicionar uma parte da água quente direto na jarra depois de passar o café. Quando você aumenta muito a dose sem engrossar a moagem, passar 75% pelo pó e completar 25% direto na jarra evita que o café fique amargo ou entupa o filtro.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* CONTROLES DE APOIO DO PREPARO (SOM + TELA ACESA) */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '0.9rem',
        }}
      >
        <button
          type="button"
          onClick={() => {
            desbloquearAudio();
            setSomAtivo((atual) => !atual);
          }}
          style={{
            padding: '6px 12px',
            borderRadius: '16px',
            border: somAtivo ? '1px solid #d97706' : '1px solid #cbd5e1',
            backgroundColor: somAtivo ? '#fffbeb' : '#f3f4f6',
            color: somAtivo ? '#92400e' : '#4b5563',
            fontSize: '0.8rem',
            cursor: 'pointer',
          }}
        >
          {somAtivo ? '🔔 Som ligado' : '🔕 Som mudo'}
        </button>

        <button
          type="button"
          onClick={() => setManterTelaAcesa((atual) => !atual)}
          style={{
            padding: '6px 12px',
            borderRadius: '16px',
            border: manterTelaAcesa ? '1px solid #16a34a' : '1px solid #cbd5e1',
            backgroundColor: manterTelaAcesa ? '#f0fdf4' : '#f3f4f6',
            color: manterTelaAcesa ? '#166534' : '#4b5563',
            fontSize: '0.8rem',
            cursor: 'pointer',
          }}
        >
          {!manterTelaAcesa
            ? '🌙 Tela normal'
            : wakeLockStatus === 'indisponivel'
            ? '⚠️ Tela acesa indisponível'
            : wakeLockStatus === 'bloqueada'
            ? '⚠️ Tela acesa bloqueada'
            : wakeLockStatus === 'ativa'
            ? '☀️ Tela mantida acesa'
            : '☀️ Tela acesa no timer'}
        </button>
      </div>

      {/* AVISO DE RESTAURAÇÃO / SINCRONIZAÇÃO */}
      {avisoTimer && (
        <div
          style={{
            backgroundColor: '#eff6ff',
            border: '1px solid #93c5fd',
            color: '#1e3a8a',
            borderRadius: '8px',
            padding: '8px 12px',
            fontSize: '0.82rem',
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
                backgroundColor: '#ffffff',
                border: '1px solid #93c5fd',
                color: '#1d4ed8',
                borderRadius: '6px',
                padding: '4px 8px',
                fontSize: '0.75rem',
                cursor: 'pointer',
              }}
            >
              Descartar e reiniciar
            </button>
          )}
        </div>
      )}

      {/* GUIA VISUAL DAS ETAPAS */}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', margin: '1rem 0 1.25rem 0' }}>
        {etapasAtivas.map((etapa, index) => {
          const concluida = finalizado || index < indiceSeguro;
          const atual = !finalizado && index === indiceSeguro;

          return (
            <div key={etapa.id} style={{ flex: 1, textAlign: 'center', minWidth: 0 }}>
              <div
                style={{
                  height: '8px',
                  borderRadius: '4px',
                  backgroundColor: concluida ? '#4caf50' : atual ? '#d97706' : '#e5e7eb',
                  transition: 'background-color 0.3s',
                }}
              />
              <span
                style={{
                  fontSize: '0.72rem',
                  display: 'block',
                  marginTop: '4px',
                  fontWeight: atual ? 'bold' : 'normal',
                  color: atual ? '#b45309' : concluida ? '#15803d' : '#6b7280',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {etapa.titulo.split(' ')[0]}
              </span>
            </div>
          );
        })}
      </div>

      {finalizado ? (
        <div
          style={{
            marginTop: '1.5rem',
            padding: '2rem 1.25rem',
            border: '2px solid #4caf50',
            borderRadius: '12px',
            backgroundColor: '#f0fdf4',
            color: '#14532d',
          }}
        >
          <h2 style={{ color: '#14532d', marginTop: 0 }}>Café pronto! ☕✨</h2>
          <p>
            Extração de {cafeEscolhido}g / {aguaTotalCalculada}g concluída
            {usarBypass ? ` (com ${aguaBypass}g de bypass)` : ''}.
          </p>

          {onRegistrarPreparo && (
            <div style={{ marginBottom: '0.75rem' }}>
              <button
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
                  padding: '10px 20px',
                  fontSize: '0.95rem',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: preparoRegistrado ? '#16a34a' : '#d97706',
                  color: '#ffffff',
                  fontWeight: 'bold',
                  cursor: registrandoPreparo || preparoRegistrado ? 'default' : 'pointer',
                }}
              >
                {preparoRegistrado
                  ? '✓ Preparo registrado no diário'
                  : registrandoPreparo
                  ? 'Registrando...'
                  : 'Registrar este preparo no meu diário'}
              </button>
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={reiniciar}
              style={{
                padding: '10px 20px',
                fontSize: '1rem',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#1f2937',
                cursor: 'pointer',
              }}
            >
              Fazer novamente
            </button>
            <button
              type="button"
              onClick={irParaAvaliacoes}
              style={{
                padding: '10px 18px',
                fontSize: '0.95rem',
                cursor: 'pointer',
                backgroundColor: '#fffbeb',
                border: '1px solid #f59e0b',
                borderRadius: '8px',
                color: '#92400e',
              }}
            >
              Avaliar esta xícara ↓
            </button>
          </div>
        </div>
      ) : fase === 'preparacao' && etapaAtual ? (
        <div
          style={{
            marginTop: '0.75rem',
            padding: '2rem 1.25rem',
            border: '2px solid #f59e0b',
            backgroundColor: '#fffbeb',
            borderRadius: '12px',
            color: '#78350f',
          }}
        >
          <span style={{ fontSize: '0.85rem', fontWeight: 'bold', color: '#b45309', textTransform: 'uppercase' }}>
            Prepare-se
          </span>

          <div style={{ fontSize: '4.5rem', fontWeight: 'bold', color: '#d97706', margin: '0.4rem 0', lineHeight: 1.1 }}>
            {segundosPrep}
          </div>

          <p style={{ margin: '0 0 0.75rem 0', fontSize: '0.95rem', color: '#78350f' }}>
            Zere a balança, posicione o filtro e pegue a chaleira.
          </p>

          <p style={{ margin: '0 0 1.25rem 0', fontSize: '0.85rem', color: '#92400e' }}>
            A seguir: <strong>{etapaAtual.titulo}</strong>
            {aguaEtapaAtual > 0 ? ` (+${aguaEtapaAtual}g` : ''}
            {aguaEtapaAtual > 0 && tempoDespejoValido !== null
              ? ` nos primeiros ${tempoDespejoValido}s)`
              : aguaEtapaAtual > 0
              ? ')'
              : ''}
          </p>

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={comecarJaSemEspera}
              style={{
                padding: '10px 20px',
                fontSize: '0.95rem',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#d97706',
                color: '#ffffff',
                fontWeight: 'bold',
                cursor: 'pointer',
              }}
            >
              Começar já →
            </button>
            <button
              type="button"
              onClick={reiniciar}
              style={{
                padding: '10px 18px',
                fontSize: '0.95rem',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#1f2937',
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : etapaAtual ? (
        <div
          style={{
            marginTop: '0.75rem',
            padding: '1.75rem 1.25rem',
            border: '1px solid #cbd5e1',
            borderRadius: '12px',
            backgroundColor: '#ffffff',
            color: '#1f2937',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.9rem', color: '#4b5563' }}>
              Etapa {indiceSeguro + 1} de {etapasAtivas.length}
            </span>
            {fase === 'pausado' && emAndamento && duracaoEtapaSeg > 0 && (
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 'bold',
                  color: '#92400e',
                  backgroundColor: '#fef3c7',
                  padding: '2px 8px',
                  borderRadius: '10px',
                }}
              >
                PAUSADO
              </span>
            )}
          </div>

          <h2 style={{ margin: '0.45rem 0', color: '#111827' }}>{etapaAtual.titulo}</h2>
          <p style={{ fontSize: '1.02rem', minHeight: '2.2rem', color: '#374151', margin: '0.25rem 0 0.75rem 0' }}>
            {etapaAtual.instrucao}
          </p>

          {/* BANNER DA JANELA DE DESPEJO */}
          {tempoDespejoValido !== null ? (
            <div
              style={{
                margin: '0.75rem 0',
                padding: '10px 12px',
                borderRadius: '10px',
                backgroundColor:
                  fase === 'parado'
                    ? '#eff6ff'
                    : emJanelaDeDespejo
                    ? '#dbeafe'
                    : '#f0fdf4',
                border:
                  fase === 'parado'
                    ? '1px solid #bfdbfe'
                    : emJanelaDeDespejo
                    ? '2px solid #2563eb'
                    : '2px solid #16a34a',
                color:
                  fase === 'parado' || emJanelaDeDespejo ? '#1e3a8a' : '#14532d',
                fontSize: '0.88rem',
              }}
            >
              {fase === 'parado' ? (
                despejoContinuo ? (
                  <span>
                    <strong>Despejo contínuo:</strong> distribua os +{aguaEtapaAtual}g ao longo dos {duracaoEtapaSeg}s.
                  </span>
                ) : (
                  <span>
                    <strong>Janela de despejo:</strong> termine de jogar +{aguaEtapaAtual}g nos primeiros{' '}
                    <strong>{tempoDespejoValido}s</strong> (até marcar <strong>{fimDespejoNoTimerSeg}s</strong> no timer).
                  </span>
                )
              ) : emJanelaDeDespejo ? (
                despejoContinuo ? (
                  <span>
                    <strong>💧 DESPEJE AGORA (+{aguaEtapaAtual}g)</strong> • mantenha o fluxo pelos próximos{' '}
                    <strong>{restanteDespejoSeg}s</strong>
                  </span>
                ) : (
                  <span>
                    <strong>💧 DESPEJE AGORA (+{aguaEtapaAtual}g)</strong> • finalize em{' '}
                    <strong>{restanteDespejoSeg}s</strong> (até marcar <strong>{fimDespejoNoTimerSeg}s</strong>)
                  </span>
                )
              ) : (
                <span>
                  <strong>⏳ PARE DE DESPEJAR</strong> • aguarde drenar pelos próximos{' '}
                  <strong>{restanteExibidoSeg}s</strong>
                </span>
              )}
            </div>
          ) : (
            fase === 'parado' &&
            ehAutor &&
            onEditarReceita &&
            !etapaAtual.ehBypass &&
            etapaAtual.id !== 999 &&
            aguaEtapaAtual > 0 &&
            duracaoEtapaSeg > 0 && (
              <p style={{ margin: '0.4rem 0 0.75rem 0', fontSize: '0.76rem', color: '#4b5563' }}>
                Sem janela de despejo configurada nesta etapa — clique em <strong>Editar</strong> acima se quiser definir.
              </p>
            )
          )}

          {aguaEtapaAtual > 0 && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', margin: '1rem 0', flexWrap: 'wrap' }}>
              <div
                style={{
                  backgroundColor:
                    tempoDespejoValido !== null && fase !== 'parado' && !emJanelaDeDespejo
                      ? '#f3f4f6'
                      : '#eff6ff',
                  padding: '10px 16px',
                  borderRadius: '8px',
                  opacity:
                    tempoDespejoValido !== null && fase !== 'parado' && !emJanelaDeDespejo
                      ? 0.75
                      : 1,
                }}
              >
                <span
                  style={{
                    fontSize: '0.75rem',
                    color:
                      tempoDespejoValido !== null && fase !== 'parado' && !emJanelaDeDespejo
                        ? '#4b5563'
                        : '#1d4ed8',
                    display: 'block',
                  }}
                >
                  {tempoDespejoValido !== null && fase !== 'parado' && !emJanelaDeDespejo
                    ? 'DESPEJO CONCLUÍDO'
                    : 'DESPEJAR AGORA'}
                </span>
                <strong
                  style={{
                    fontSize: '1.5rem',
                    color:
                      tempoDespejoValido !== null && fase !== 'parado' && !emJanelaDeDespejo
                        ? '#374151'
                        : '#1e3a8a',
                  }}
                >
                  +{aguaEtapaAtual}g
                </strong>
              </div>
              <div style={{ backgroundColor: '#f0fdf4', padding: '10px 16px', borderRadius: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: '#15803d', display: 'block' }}>ALVO NA BALANÇA</span>
                <strong style={{ fontSize: '1.5rem', color: '#14532d' }}>{aguaAcumulada}g</strong>
              </div>
            </div>
          )}

          {duracaoEtapaSeg > 0 && (
            <>
              <div
                style={{
                  fontSize: '4rem',
                  fontWeight: 'bold',
                  margin: '0.4rem 0',
                  lineHeight: 1.1,
                  color: '#111827',
                }}
              >
                {restanteExibidoSeg}s
              </div>

              {tempoDespejoValido !== null && !despejoContinuo ? (
                <div style={{ margin: '0.5rem auto 0.25rem auto', maxWidth: '420px' }}>
                  <div style={{ display: 'flex', height: '10px', borderRadius: '6px', overflow: 'hidden', gap: '2px' }}>
                    <div
                      style={{
                        width: `${(tempoDespejoValido / duracaoEtapaSeg) * 100}%`,
                        backgroundColor: '#dbeafe',
                        position: 'relative',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.min(100, (decorridoMs / (tempoDespejoValido * 1000)) * 100)}%`,
                          height: '100%',
                          backgroundColor: '#2563eb',
                          transition: 'width 0.15s linear',
                        }}
                      />
                    </div>
                    <div
                      style={{
                        flex: 1,
                        backgroundColor: '#dcfce7',
                        position: 'relative',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.max(
                            0,
                            Math.min(
                              100,
                              ((decorridoMs - tempoDespejoValido * 1000) /
                                ((duracaoEtapaSeg - tempoDespejoValido) * 1000)) *
                                100
                            )
                          )}%`,
                          height: '100%',
                          backgroundColor: '#16a34a',
                          transition: 'width 0.15s linear',
                        }}
                      />
                    </div>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '0.72rem',
                      color: '#4b5563',
                      marginTop: '4px',
                      gap: '4px',
                    }}
                  >
                    <span style={{ color: '#1d4ed8' }}>Despejo: {tempoDespejoValido}s</span>
                    <span>Fim do despejo: {fimDespejoNoTimerSeg}s</span>
                    <span style={{ color: '#15803d' }}>Drenar: {duracaoEtapaSeg - tempoDespejoValido}s</span>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    margin: '0.5rem auto 0.25rem auto',
                    maxWidth: '420px',
                    height: '8px',
                    borderRadius: '6px',
                    backgroundColor: '#e5e7eb',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${progressoSimplesPct}%`,
                      height: '100%',
                      backgroundColor: tempoDespejoValido !== null ? '#2563eb' : '#d97706',
                      transition: 'width 0.15s linear',
                    }}
                  />
                </div>
              )}
            </>
          )}

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '1.25rem', flexWrap: 'wrap' }}>
            <button
              onClick={voltarEtapa}
              disabled={indiceSeguro === 0}
              style={{
                padding: '12px 18px',
                fontSize: '1rem',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#1f2937',
                cursor: indiceSeguro === 0 ? 'not-allowed' : 'pointer',
                opacity: indiceSeguro === 0 ? 0.45 : 1,
              }}
            >
              ← Voltar
            </button>

            {duracaoEtapaSeg > 0 && (
              fase === 'rodando' ? (
                <button
                  onClick={pausar}
                  style={{
                    padding: '12px 24px',
                    fontSize: '1rem',
                    cursor: 'pointer',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    color: '#111827',
                    fontWeight: 'bold',
                  }}
                >
                  Pausar
                </button>
              ) : fase === 'parado' ? (
                <button
                  onClick={iniciarComPreparacao}
                  style={{
                    padding: '12px 24px',
                    fontSize: '1rem',
                    cursor: 'pointer',
                    fontWeight: 'bold',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: '#d97706',
                    color: '#ffffff',
                  }}
                >
                  Iniciar preparo (3s)
                </button>
              ) : (
                <button
                  onClick={retomar}
                  style={{
                    padding: '12px 24px',
                    fontSize: '1rem',
                    cursor: 'pointer',
                    fontWeight: 'bold',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: '#d97706',
                    color: '#ffffff',
                  }}
                >
                  Retomar
                </button>
              )
            )}

            <button
              onClick={avancarEtapa}
              style={{
                padding: '12px 24px',
                fontSize: '1rem',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#f8fafc',
                color: '#111827',
                cursor: 'pointer',
                fontWeight: 'bold',
              }}
            >
              {duracaoEtapaSeg === 0 ? 'Pronto, próximo →' : 'Pular →'}
            </button>
          </div>

          {emAndamento && (
            <div style={{ marginTop: '0.85rem' }}>
              <button
                type="button"
                onClick={reiniciar}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#4b5563',
                  fontSize: '0.82rem',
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

      {/* ÁRVORE DE REMIXES */}
      {remixes.length > 0 && (
        <div
          style={{
            marginTop: '1.75rem',
            padding: '1rem',
            border: '1px solid #fde68a',
            backgroundColor: '#fffbeb',
            borderRadius: '12px',
            textAlign: 'left',
            color: '#78350f',
          }}
        >
          <h3 style={{ margin: '0 0 0.6rem 0', fontSize: '0.95rem', color: '#92400e' }}>
            Adaptações desta receita ({remixes.length})
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {remixes.map((remix) => (
              <button
                key={remix.id}
                type="button"
                onClick={() => onAbrirReceita?.(remix.id)}
                style={{
                  textAlign: 'left',
                  backgroundColor: '#ffffff',
                  color: '#111827',
                  border: '1px solid #fcd34d',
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
                  <span style={{ fontSize: '0.78rem', color: '#4b5563', marginLeft: '6px' }}>
                    por {remix.autor}
                  </span>
                </span>
                {remix.metodo && (
                  <span style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 'bold', textTransform: 'uppercase' }}>
                    {remix.metodo}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* AVALIAÇÕES SEMPRE VISÍVEIS */}
      <div ref={secaoAvaliacoesRef}>
        <Avaliacoes
          avaliacoes={avaliacoes}
          onAdicionarAvaliacao={onAdicionarAvaliacao}
          onExcluirAvaliacao={onExcluirAvaliacao}
          usuarioId={usuarioId}
          autorNome={autorNome}
          moedorPadrao={moedorPadrao}
        />
      </div>
    </div>
  );
}