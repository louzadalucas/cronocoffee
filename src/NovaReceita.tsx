import { useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { METODOS_CAFE } from './types';
import type { Etapa, MetodoCafe, Receita } from './types';

const estiloCampo: CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  padding: '10px 12px',
  borderRadius: '8px',
  border: '1px solid var(--borda-forte)',
  backgroundColor: 'var(--cartao)',
  color: 'var(--nanquim)',
  colorScheme: 'light',
  fontFamily: 'var(--fonte-texto)',
  fontSize: '0.96rem',
  lineHeight: 1.35,
};

const estiloCampoInterno: CSSProperties = {
  ...estiloCampo,
  backgroundColor: 'var(--papel)',
};

const estiloInputStepper: CSSProperties = {
  ...estiloCampoInterno,
  textAlign: 'center',
  fontFamily: 'var(--fonte-mono)',
  fontWeight: 600,
  padding: '10px 6px',
};

const estiloBotaoStepper: CSSProperties = {
  flexShrink: 0,
  minWidth: '42px',
  height: '44px',
  padding: '0 8px',
  borderRadius: '8px',
  border: '1px solid var(--borda-forte)',
  backgroundColor: 'var(--papel-escuro)',
  color: 'var(--nanquim)',
  fontFamily: 'var(--fonte-mono)',
  fontSize: '0.88rem',
  fontWeight: 600,
  cursor: 'pointer',
};

const estiloLabel: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '5px',
  fontSize: '0.85rem',
  fontWeight: 500,
  color: 'var(--nanquim-suave)',
  minWidth: 0,
};

interface EtapaForm {
  uid: number;
  titulo: string;
  instrucao: string;
  duracaoSegundos: string;
  aguaGramas: string;
  tempoDespejoSegundos: string;
  ehBypass: boolean;
}

interface NovaReceitaProps {
  onSalvar: (receita: Receita) => Promise<boolean> | void;
  onCancelar: () => void;
  receitaBase?: Receita | null;
  receitaParaEditar?: Receita | null;
  autorNome?: string;
}

function criarEtapasIniciais(receitaReferencia?: Receita | null): EtapaForm[] {
  if (receitaReferencia && receitaReferencia.etapas.length > 0) {
    return receitaReferencia.etapas.map((etapa, index) => ({
      uid: index + 1,
      titulo: etapa.titulo,
      instrucao: etapa.instrucao,
      duracaoSegundos: String(etapa.duracaoSegundos),
      aguaGramas: etapa.aguaGramas ? String(etapa.aguaGramas) : '',
      tempoDespejoSegundos: etapa.tempoDespejoSegundos
        ? String(etapa.tempoDespejoSegundos)
        : '',
      ehBypass: Boolean(etapa.ehBypass),
    }));
  }

  return [
    {
      uid: 1,
      titulo: 'Pré-infusão (Bloom)',
      instrucao: '',
      duracaoSegundos: '45',
      aguaGramas: '',
      tempoDespejoSegundos: '',
      ehBypass: false,
    },
  ];
}

function parseNumero(valor: string): number {
  return Number(valor.trim().replace(',', '.'));
}

function ajustarNumero(
  valorAtual: string,
  delta: number,
  min: number,
  max: number,
  fallback: number,
  vazioNoMinimo = false
): string {
  const parsed = parseNumero(valorAtual);
  const base = valorAtual.trim() !== '' && Number.isFinite(parsed) ? parsed : fallback;
  const novo = Math.max(min, Math.min(max, Math.round(base + delta)));
  if (vazioNoMinimo && novo <= min) return '';
  return String(novo);
}

function gerarAtalhosDespejo(duracao: number): { valor: number; rotulo: string }[] {
  if (!Number.isFinite(duracao) || duracao <= 0) return [];

  const candidatos = [10, 15, 20, Math.max(1, Math.floor(duracao / 2)), duracao];
  const unicos = Array.from(
    new Set(candidatos.filter((s) => s > 0 && s <= duracao))
  ).sort((a, b) => a - b);

  return unicos.map((valor) => ({
    valor,
    rotulo: valor === duracao ? `${valor}s (toda)` : `${valor}s`,
  }));
}

export function NovaReceita({
  onSalvar,
  onCancelar,
  receitaBase = null,
  receitaParaEditar = null,
  autorNome,
}: NovaReceitaProps) {
  const modoEdicao = Boolean(receitaParaEditar);
  const receitaReferencia = receitaParaEditar ?? receitaBase;
  const etapasIniciais = criarEtapasIniciais(receitaReferencia);

  const [nome, setNome] = useState(
    receitaParaEditar
      ? receitaParaEditar.nome
      : receitaBase
      ? `${receitaBase.nome} (minha versão)`
      : ''
  );
  const [metodo, setMetodo] = useState<MetodoCafe>(receitaReferencia?.metodo ?? 'V60');
  const [cafeGramas, setCafeGramas] = useState(
    receitaReferencia ? String(receitaReferencia.cafeGramas) : '15'
  );
  const [aguaTotalGramas, setAguaTotalGramas] = useState(
    receitaReferencia ? String(receitaReferencia.aguaTotalGramas) : '250'
  );
  const [temperaturaC, setTemperaturaC] = useState(
    receitaReferencia?.temperaturaC != null ? String(receitaReferencia.temperaturaC) : ''
  );
  const [moagem, setMoagem] = useState(receitaReferencia?.moagem ?? 'Média');
  const [publica, setPublica] = useState(
    receitaParaEditar ? receitaParaEditar.publica !== false : true
  );
  const [etapas, setEtapas] = useState<EtapaForm[]>(etapasIniciais);
  const [proximoUid, setProximoUid] = useState(etapasIniciais.length + 1);

  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const cafePreview = parseNumero(cafeGramas);
  const aguaPreview = parseNumero(aguaTotalGramas);
  const proporcaoPreview =
    Number.isFinite(cafePreview) &&
    cafePreview > 0 &&
    Number.isFinite(aguaPreview) &&
    aguaPreview > 0
      ? Number((aguaPreview / cafePreview).toFixed(1))
      : null;

  const somaAguaEtapas = Math.round(
    etapas.reduce((soma, etapa) => {
      if (!etapa.aguaGramas.trim()) return soma;
      const valor = parseNumero(etapa.aguaGramas);
      return soma + (Number.isFinite(valor) && valor > 0 ? valor : 0);
    }, 0)
  );

  const aguaTotalAlvo =
    Number.isFinite(aguaPreview) && aguaPreview > 0 ? Math.round(aguaPreview) : 0;
  const aguaRestante = aguaTotalAlvo > 0 ? aguaTotalAlvo - somaAguaEtapas : 0;

  function atualizarEtapa<K extends keyof Omit<EtapaForm, 'uid'>>(
    uid: number,
    campo: K,
    valor: EtapaForm[K]
  ) {
    setEtapas((anteriores) =>
      anteriores.map((etapa) =>
        etapa.uid === uid ? { ...etapa, [campo]: valor } : etapa
      )
    );
  }

  function adicionarEtapa() {
    setEtapas((anteriores) => [
      ...anteriores,
      {
        uid: proximoUid,
        titulo: '',
        instrucao: '',
        duracaoSegundos: '30',
        aguaGramas: '',
        tempoDespejoSegundos: '',
        ehBypass: false,
      },
    ]);
    setProximoUid((atual) => atual + 1);
  }

  function removerEtapa(uid: number) {
    if (etapas.length <= 1) return;
    setEtapas((anteriores) => anteriores.filter((etapa) => etapa.uid !== uid));
  }

  function moverEtapa(index: number, direcao: -1 | 1) {
    const destino = index + direcao;
    if (destino < 0 || destino >= etapas.length) return;

    setEtapas((anteriores) => {
      const copia = [...anteriores];
      const [movida] = copia.splice(index, 1);
      copia.splice(destino, 0, movida);
      return copia;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErro('');

    const nomeLimpo = nome.trim();
    const moagemLimpa = moagem.trim();
    const cafeNum = parseNumero(cafeGramas);
    const aguaNum = parseNumero(aguaTotalGramas);

    if (!nomeLimpo) {
      setErro('Informe o nome da receita.');
      return;
    }

    if (!Number.isFinite(cafeNum) || cafeNum <= 0) {
      setErro('Informe uma quantidade válida de café (maior que 0g).');
      return;
    }

    if (!Number.isFinite(aguaNum) || aguaNum <= 0) {
      setErro('Informe uma quantidade válida de água total (maior que 0g).');
      return;
    }

    let tempFinal: number | null = null;
    if (temperaturaC.trim() !== '') {
      const tempNum = parseNumero(temperaturaC);
      if (!Number.isFinite(tempNum) || tempNum < 1 || tempNum > 100) {
        setErro('Informe uma temperatura válida entre 1°C e 100°C, ou deixe em branco.');
        return;
      }
      tempFinal = Math.round(tempNum);
    }

    if (!moagemLimpa) {
      setErro('Informe a moagem recomendada.');
      return;
    }

    if (etapas.length === 0) {
      setErro('Adicione pelo menos uma etapa.');
      return;
    }

    const etapasValidadas: Etapa[] = [];

    for (let i = 0; i < etapas.length; i++) {
      const etapa = etapas[i];
      const tituloLimpo = etapa.titulo.trim();
      const instrucaoLimpa = etapa.instrucao.trim();
      const duracaoNum = parseNumero(etapa.duracaoSegundos);

      if (!tituloLimpo) {
        setErro(`Preencha o título da etapa ${i + 1}.`);
        return;
      }

      if (!instrucaoLimpa) {
        setErro(`Preencha a instrução da etapa ${i + 1}.`);
        return;
      }

      if (
        etapa.duracaoSegundos.trim() === '' ||
        !Number.isFinite(duracaoNum) ||
        duracaoNum < 0
      ) {
        setErro(`Informe uma duração válida (0 ou mais segundos) na etapa ${i + 1}.`);
        return;
      }

      const duracaoArredondada = Math.round(duracaoNum);

      let aguaEtapa: number | undefined;
      if (etapa.aguaGramas.trim() !== '') {
        const aguaEtapaNum = parseNumero(etapa.aguaGramas);
        if (!Number.isFinite(aguaEtapaNum) || aguaEtapaNum < 0) {
          setErro(`Informe um valor de água válido na etapa ${i + 1}.`);
          return;
        }
        if (aguaEtapaNum > 0) {
          aguaEtapa = Math.round(aguaEtapaNum);
        }
      }

      let tempoDespejo: number | undefined;
      const permiteJanelaDespejo =
        !etapa.ehBypass && aguaEtapa !== undefined && duracaoArredondada > 0;

      if (permiteJanelaDespejo && etapa.tempoDespejoSegundos.trim() !== '') {
        const despejoNum = parseNumero(etapa.tempoDespejoSegundos);
        if (!Number.isFinite(despejoNum) || despejoNum <= 0) {
          setErro(
            `Informe um tempo de despejo válido (maior que 0s) na etapa ${i + 1}, ou deixe em branco.`
          );
          return;
        }
        const despejoArredondado = Math.round(despejoNum);
        if (despejoArredondado > duracaoArredondada) {
          setErro(
            `O tempo de despejo da etapa ${i + 1} (${despejoArredondado}s) não pode ser maior que a duração da etapa (${duracaoArredondada}s).`
          );
          return;
        }
        tempoDespejo = despejoArredondado;
      }

      etapasValidadas.push({
        id: i + 1,
        titulo: tituloLimpo,
        instrucao: instrucaoLimpa,
        duracaoSegundos: duracaoArredondada,
        ...(aguaEtapa !== undefined ? { aguaGramas: aguaEtapa } : {}),
        ...(tempoDespejo !== undefined ? { tempoDespejoSegundos: tempoDespejo } : {}),
        ...(etapa.ehBypass ? { ehBypass: true } : {}),
      });
    }

    const receitaFinal: Receita = receitaParaEditar
      ? {
          ...receitaParaEditar,
          nome: nomeLimpo,
          metodo,
          cafeGramas: Math.round(cafeNum),
          aguaTotalGramas: Math.round(aguaNum),
          temperaturaC: tempFinal,
          moagem: moagemLimpa,
          publica,
          etapas: etapasValidadas,
        }
      : {
          id: String(Date.now()),
          receitaOrigemId: receitaBase ? receitaBase.id : null,
          nome: nomeLimpo,
          autor: autorNome?.trim() || 'Barista',
          metodo,
          cafeGramas: Math.round(cafeNum),
          aguaTotalGramas: Math.round(aguaNum),
          temperaturaC: tempFinal,
          moagem: moagemLimpa,
          publica,
          etapas: etapasValidadas,
        };

    setSalvando(true);
    try {
      await onSalvar(receitaFinal);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div
      style={{
        colorScheme: 'light',
        color: 'var(--nanquim)',
        fontFamily: 'var(--fonte-texto)',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ marginBottom: '1rem' }}>
        <button
          type="button"
          onClick={onCancelar}
          style={{
            background: 'transparent',
            color: 'var(--nanquim-suave)',
            border: '1px solid var(--borda-forte)',
            borderRadius: '8px',
            padding: '6px 12px',
            cursor: 'pointer',
            fontSize: '0.84rem',
            fontFamily: 'var(--fonte-texto)',
          }}
        >
          ←{' '}
          {modoEdicao
            ? 'Voltar'
            : receitaBase
            ? 'Voltar para a receita original'
            : 'Voltar ao catálogo'}
        </button>
      </div>

      <h2
        style={{
          margin: '0 0 0.85rem 0',
          fontFamily: 'var(--fonte-titulo)',
          fontSize: '1.5rem',
          fontWeight: 600,
          color: 'var(--nanquim)',
        }}
      >
        {modoEdicao
          ? 'Editar receita'
          : receitaBase
          ? 'Adaptar receita (Remix)'
          : 'Nova receita'}
      </h2>

      {!modoEdicao && receitaBase && (
        <div
          style={{
            backgroundColor: 'var(--terracota-fundo)',
            border: '1px solid var(--terracota-borda)',
            borderRadius: '10px',
            padding: '10px 12px',
            marginBottom: '1.1rem',
            fontSize: '0.84rem',
            color: 'var(--terracota)',
          }}
        >
          ↳ Você está criando uma variação de <strong>{receitaBase.nome}</strong> (por{' '}
          {receitaBase.autor}). A receita original permanece intacta.
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <label style={estiloLabel}>
          Nome da receita
          <input
            type="text"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="ex: V60 Doce em 3 despejos"
            style={estiloCampo}
          />
        </label>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: '10px',
          }}
        >
          <label style={estiloLabel}>
            Método
            <select
              value={metodo}
              onChange={(e) => setMetodo(e.target.value as MetodoCafe)}
              style={estiloCampo}
            >
              {METODOS_CAFE.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label style={estiloLabel}>
            Moagem
            <input
              type="text"
              value={moagem}
              onChange={(e) => setMoagem(e.target.value)}
              placeholder="ex: Média-fina"
              style={estiloCampo}
            />
          </label>
        </div>

        {/* QUANTIDADES PRINCIPAIS — CARTÃO ÚNICO */}
        <div
          style={{
            backgroundColor: 'var(--cartao)',
            border: '1px solid var(--borda)',
            borderRadius: '12px',
            padding: '1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={estiloLabel}>
            <span>Café (g)</span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                aria-label="Diminuir café em 1g"
                onClick={() => setCafeGramas((v) => ajustarNumero(v, -1, 1, 500, 15))}
                style={estiloBotaoStepper}
              >
                -1
              </button>
              <input
                type="text"
                inputMode="decimal"
                value={cafeGramas}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setCafeGramas(e.target.value)}
                placeholder="15"
                style={estiloInputStepper}
              />
              <button
                type="button"
                aria-label="Aumentar café em 1g"
                onClick={() => setCafeGramas((v) => ajustarNumero(v, 1, 1, 500, 15))}
                style={estiloBotaoStepper}
              >
                +1
              </button>
            </div>
          </div>

          <div style={estiloLabel}>
            <span>Água total (g)</span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                aria-label="Diminuir água total em 10g"
                onClick={() => setAguaTotalGramas((v) => ajustarNumero(v, -10, 1, 5000, 250))}
                style={estiloBotaoStepper}
              >
                -10
              </button>
              <input
                type="text"
                inputMode="decimal"
                value={aguaTotalGramas}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setAguaTotalGramas(e.target.value)}
                placeholder="250"
                style={estiloInputStepper}
              />
              <button
                type="button"
                aria-label="Aumentar água total em 10g"
                onClick={() => setAguaTotalGramas((v) => ajustarNumero(v, 10, 1, 5000, 250))}
                style={estiloBotaoStepper}
              >
                +10
              </button>
            </div>
          </div>

          <div style={estiloLabel}>
            <span>Temperatura (°C, opcional)</span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                aria-label="Diminuir temperatura em 1 grau"
                onClick={() => setTemperaturaC((v) => ajustarNumero(v, -1, 1, 100, 92))}
                style={estiloBotaoStepper}
              >
                -1
              </button>
              <input
                type="text"
                inputMode="decimal"
                value={temperaturaC}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setTemperaturaC(e.target.value)}
                placeholder="opcional"
                style={estiloInputStepper}
              />
              <button
                type="button"
                aria-label="Aumentar temperatura em 1 grau"
                onClick={() => setTemperaturaC((v) => ajustarNumero(v, 1, 1, 100, 92))}
                style={estiloBotaoStepper}
              >
                +1
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              fontSize: '0.82rem',
              color: 'var(--nanquim-suave)',
              paddingTop: '10px',
              borderTop: '1px solid var(--borda)',
            }}
          >
            <span>
              {proporcaoPreview ? (
                <>
                  Proporção atual:{' '}
                  <strong
                    style={{
                      color: 'var(--nanquim)',
                      fontFamily: 'var(--fonte-mono)',
                    }}
                  >
                    1:{proporcaoPreview}
                  </strong>
                </>
              ) : (
                'Preencha café e água para ver a proporção'
              )}
            </span>

            {somaAguaEtapas > 0 && aguaTotalAlvo > 0 && aguaRestante === 0 && (
              <span
                style={{
                  fontSize: '0.78rem',
                  fontFamily: 'var(--fonte-mono)',
                  color: '#255c3c',
                  fontWeight: 600,
                }}
              >
                ✓ Soma das etapas bate ({somaAguaEtapas}g)
              </span>
            )}

            {somaAguaEtapas > 0 && aguaTotalAlvo > 0 && aguaRestante > 0 && (
              <span style={{ fontSize: '0.78rem', color: 'var(--despejo)' }}>
                Faltam distribuir{' '}
                <strong style={{ fontFamily: 'var(--fonte-mono)' }}>{aguaRestante}g</strong> nas
                etapas
              </span>
            )}

            {somaAguaEtapas > 0 && aguaTotalAlvo > 0 && aguaRestante < 0 && (
              <button
                type="button"
                onClick={() => setAguaTotalGramas(String(somaAguaEtapas))}
                style={{
                  backgroundColor: 'var(--despejo-fundo)',
                  border: '1px solid var(--despejo-borda)',
                  borderRadius: '6px',
                  padding: '5px 9px',
                  fontSize: '0.78rem',
                  fontFamily: 'var(--fonte-mono)',
                  color: 'var(--despejo)',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Usar soma das etapas ({somaAguaEtapas}g)
              </button>
            )}
          </div>
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '0.86rem',
            color: 'var(--nanquim-suave)',
          }}
        >
          <input
            type="checkbox"
            checked={publica}
            onChange={(e) => setPublica(e.target.checked)}
            style={{
              width: '18px',
              height: '18px',
              accentColor: 'var(--terracota)',
              flexShrink: 0,
            }}
          />
          Deixar esta receita pública no catálogo da comunidade
        </label>

        {/* ETAPAS */}
        <div style={{ marginTop: '0.4rem' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              marginBottom: '0.75rem',
            }}
          >
            <h3
              style={{
                margin: 0,
                fontFamily: 'var(--fonte-titulo)',
                fontSize: '1.2rem',
                fontWeight: 600,
                color: 'var(--nanquim)',
              }}
            >
              Etapas ({etapas.length})
            </h3>
            <button
              type="button"
              onClick={adicionarEtapa}
              style={{
                backgroundColor: 'var(--terracota-fundo)',
                border: '1px solid var(--terracota-borda)',
                color: 'var(--terracota)',
                borderRadius: '8px',
                padding: '7px 12px',
                cursor: 'pointer',
                fontSize: '0.84rem',
                fontWeight: 600,
              }}
            >
              + Adicionar etapa
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {etapas.map((etapa, index) => {
              const duracaoNumPreview = Math.round(parseNumero(etapa.duracaoSegundos));
              const aguaNumPreview = parseNumero(etapa.aguaGramas);
              const despejoNumPreview = Math.round(parseNumero(etapa.tempoDespejoSegundos));

              const aguaEtapaAtualNum =
                etapa.aguaGramas.trim() !== '' &&
                Number.isFinite(aguaNumPreview) &&
                aguaNumPreview > 0
                  ? Math.round(aguaNumPreview)
                  : 0;

              const podeConfigurarDespejo =
                !etapa.ehBypass &&
                aguaEtapaAtualNum > 0 &&
                Number.isFinite(duracaoNumPreview) &&
                duracaoNumPreview > 0;

              const previewDespejoValido =
                podeConfigurarDespejo &&
                etapa.tempoDespejoSegundos.trim() !== '' &&
                Number.isFinite(despejoNumPreview) &&
                despejoNumPreview > 0 &&
                despejoNumPreview <= duracaoNumPreview;

              const atalhosDespejo = podeConfigurarDespejo
                ? gerarAtalhosDespejo(duracaoNumPreview)
                : [];

              const valorComRestante = aguaEtapaAtualNum + aguaRestante;

              return (
                <div
                  key={etapa.uid}
                  style={{
                    padding: '1rem',
                    border: '1px solid var(--borda)',
                    borderRadius: '12px',
                    backgroundColor: 'var(--cartao)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    color: 'var(--nanquim)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <strong
                      style={{
                        fontFamily: 'var(--fonte-mono)',
                        fontSize: '0.82rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        color: 'var(--terracota)',
                      }}
                    >
                      Etapa {index + 1}
                    </strong>

                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => moverEtapa(index, -1)}
                        disabled={index === 0}
                        title="Mover para cima"
                        style={{
                          padding: '4px 10px',
                          borderRadius: '6px',
                          border: '1px solid var(--borda-forte)',
                          backgroundColor: 'transparent',
                          color: 'var(--nanquim)',
                          cursor: index === 0 ? 'not-allowed' : 'pointer',
                          opacity: index === 0 ? 0.35 : 1,
                        }}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => moverEtapa(index, 1)}
                        disabled={index === etapas.length - 1}
                        title="Mover para baixo"
                        style={{
                          padding: '4px 10px',
                          borderRadius: '6px',
                          border: '1px solid var(--borda-forte)',
                          backgroundColor: 'transparent',
                          color: 'var(--nanquim)',
                          cursor: index === etapas.length - 1 ? 'not-allowed' : 'pointer',
                          opacity: index === etapas.length - 1 ? 0.35 : 1,
                        }}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => removerEtapa(etapa.uid)}
                        disabled={etapas.length <= 1}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '6px',
                          border: '1px solid var(--perigo-borda)',
                          backgroundColor: 'transparent',
                          color: 'var(--perigo)',
                          cursor: etapas.length <= 1 ? 'not-allowed' : 'pointer',
                          opacity: etapas.length <= 1 ? 0.35 : 1,
                          fontSize: '0.78rem',
                        }}
                      >
                        Remover
                      </button>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={etapa.titulo}
                    onChange={(e) => atualizarEtapa(etapa.uid, 'titulo', e.target.value)}
                    placeholder="Título (ex: Primeiro despejo)"
                    style={estiloCampoInterno}
                  />

                  <textarea
                    rows={2}
                    value={etapa.instrucao}
                    onChange={(e) => atualizarEtapa(etapa.uid, 'instrucao', e.target.value)}
                    placeholder="Instrução para essa etapa"
                    style={{
                      ...estiloCampoInterno,
                      resize: 'vertical',
                    }}
                  />

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: '10px',
                    }}
                  >
                    <div style={estiloLabel}>
                      <span>Duração (segundos)</span>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <button
                          type="button"
                          aria-label={`Diminuir duração da etapa ${index + 1} em 5 segundos`}
                          onClick={() =>
                            atualizarEtapa(
                              etapa.uid,
                              'duracaoSegundos',
                              ajustarNumero(etapa.duracaoSegundos, -5, 0, 3600, 0)
                            )
                          }
                          style={estiloBotaoStepper}
                        >
                          -5
                        </button>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={etapa.duracaoSegundos}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            atualizarEtapa(etapa.uid, 'duracaoSegundos', e.target.value)
                          }
                          placeholder="0 = sem timer"
                          style={estiloInputStepper}
                        />
                        <button
                          type="button"
                          aria-label={`Aumentar duração da etapa ${index + 1} em 5 segundos`}
                          onClick={() =>
                            atualizarEtapa(
                              etapa.uid,
                              'duracaoSegundos',
                              ajustarNumero(etapa.duracaoSegundos, 5, 0, 3600, 0)
                            )
                          }
                          style={estiloBotaoStepper}
                        >
                          +5
                        </button>
                      </div>
                    </div>

                    <div style={estiloLabel}>
                      <span>Água nesta etapa (g, opcional)</span>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <button
                          type="button"
                          aria-label={`Diminuir água da etapa ${index + 1} em 10g`}
                          onClick={() =>
                            atualizarEtapa(
                              etapa.uid,
                              'aguaGramas',
                              ajustarNumero(etapa.aguaGramas, -10, 0, 5000, 0, true)
                            )
                          }
                          style={estiloBotaoStepper}
                        >
                          -10
                        </button>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={etapa.aguaGramas}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            atualizarEtapa(etapa.uid, 'aguaGramas', e.target.value)
                          }
                          placeholder="ex: 50"
                          style={estiloInputStepper}
                        />
                        <button
                          type="button"
                          aria-label={`Aumentar água da etapa ${index + 1} em 10g`}
                          onClick={() =>
                            atualizarEtapa(
                              etapa.uid,
                              'aguaGramas',
                              ajustarNumero(etapa.aguaGramas, 10, 0, 5000, 0, true)
                            )
                          }
                          style={estiloBotaoStepper}
                        >
                          +10
                        </button>
                      </div>

                      {aguaRestante > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            atualizarEtapa(
                              etapa.uid,
                              'aguaGramas',
                              String(valorComRestante)
                            )
                          }
                          style={{
                            alignSelf: 'flex-start',
                            marginTop: '2px',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--despejo-borda)',
                            backgroundColor: 'var(--despejo-fundo)',
                            color: 'var(--despejo)',
                            fontFamily: 'var(--fonte-mono)',
                            fontSize: '0.73rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {aguaEtapaAtualNum === 0
                            ? `Usar restante (${aguaRestante}g)`
                            : `Completar (+${aguaRestante}g → ${valorComRestante}g)`}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* JANELA DE DESPEJO SEM CAIXA ANINHADA */}
                  {!etapa.ehBypass ? (
                    <div
                      style={{
                        borderTop: '1px dashed var(--borda-forte)',
                        paddingTop: '10px',
                        marginTop: '2px',
                      }}
                    >
                      <label
                        style={{
                          ...estiloLabel,
                          fontSize: '0.82rem',
                          color: podeConfigurarDespejo ? 'var(--despejo)' : 'var(--nanquim-sutil)',
                        }}
                      >
                        <span>
                          <strong>Janela de despejo</strong> — terminar de jogar a água em quantos
                          segundos? (opcional)
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={!podeConfigurarDespejo}
                          value={etapa.tempoDespejoSegundos}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            atualizarEtapa(etapa.uid, 'tempoDespejoSegundos', e.target.value)
                          }
                          placeholder={
                            podeConfigurarDespejo
                              ? `ex: ${Math.min(15, duracaoNumPreview)} (máx ${duracaoNumPreview}s)`
                              : 'Defina duração e água (> 0) acima'
                          }
                          style={{
                            ...estiloCampoInterno,
                            fontFamily: 'var(--fonte-mono)',
                            border: podeConfigurarDespejo
                              ? '1px solid var(--despejo-borda)'
                              : '1px solid var(--borda)',
                            backgroundColor: podeConfigurarDespejo
                              ? 'var(--papel)'
                              : 'var(--papel-escuro)',
                            color: podeConfigurarDespejo ? 'var(--nanquim)' : 'var(--nanquim-sutil)',
                            cursor: podeConfigurarDespejo ? 'text' : 'not-allowed',
                          }}
                        />
                      </label>

                      {atalhosDespejo.length > 0 && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                          {atalhosDespejo.map((atalho) => {
                            const selecionado =
                              etapa.tempoDespejoSegundos === String(atalho.valor);
                            return (
                              <button
                                key={atalho.valor}
                                type="button"
                                onClick={() =>
                                  atualizarEtapa(
                                    etapa.uid,
                                    'tempoDespejoSegundos',
                                    String(atalho.valor)
                                  )
                                }
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '6px',
                                  border: selecionado
                                    ? '1.5px solid var(--despejo)'
                                    : '1px solid var(--despejo-borda)',
                                  backgroundColor: selecionado
                                    ? 'var(--despejo-fundo)'
                                    : 'transparent',
                                  color: 'var(--despejo)',
                                  fontFamily: 'var(--fonte-mono)',
                                  fontSize: '0.74rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                {atalho.rotulo}
                              </button>
                            );
                          })}
                          {etapa.tempoDespejoSegundos.trim() !== '' && (
                            <button
                              type="button"
                              onClick={() =>
                                atualizarEtapa(etapa.uid, 'tempoDespejoSegundos', '')
                              }
                              style={{
                                padding: '4px 8px',
                                borderRadius: '6px',
                                border: '1px solid var(--borda-forte)',
                                backgroundColor: 'transparent',
                                color: 'var(--nanquim-suave)',
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                              }}
                            >
                              Limpar
                            </button>
                          )}
                        </div>
                      )}

                      {!podeConfigurarDespejo ? (
                        <span
                          style={{
                            display: 'block',
                            fontSize: '0.75rem',
                            color: 'var(--nanquim-sutil)',
                            marginTop: '6px',
                          }}
                        >
                          Preencha Duração e Água nesta etapa (maiores que 0) para ativar a janela
                          de despejo.
                        </span>
                      ) : previewDespejoValido ? (
                        <span
                          style={{
                            display: 'block',
                            fontSize: '0.77rem',
                            color: 'var(--despejo)',
                            marginTop: '6px',
                          }}
                        >
                          {despejoNumPreview < duracaoNumPreview
                            ? `Despeja nos primeiros ${despejoNumPreview}s (até marcar ${duracaoNumPreview - despejoNumPreview}s no timer) e aguarda drenar por ${duracaoNumPreview - despejoNumPreview}s.`
                            : `Despejo contínuo durante os ${duracaoNumPreview}s da etapa.`}
                        </span>
                      ) : (
                        <span
                          style={{
                            display: 'block',
                            fontSize: '0.75rem',
                            color: 'var(--nanquim-sutil)',
                            marginTop: '6px',
                          }}
                        >
                          Se deixar em branco, o timer mostra apenas o tempo total da etapa.
                        </span>
                      )}
                    </div>
                  ) : (
                    <span style={{ fontSize: '0.78rem', color: 'var(--nanquim-sutil)' }}>
                      Etapas de Bypass não usam janela de despejo.
                    </span>
                  )}

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '0.84rem',
                      color: 'var(--nanquim-suave)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={etapa.ehBypass}
                      onChange={(e) =>
                        atualizarEtapa(etapa.uid, 'ehBypass', e.target.checked)
                      }
                      style={{
                        width: '18px',
                        height: '18px',
                        accentColor: 'var(--terracota)',
                        flexShrink: 0,
                      }}
                    />
                    Esta etapa é um Bypass (água adicionada direto na jarra)
                  </label>
                </div>
              );
            })}
          </div>
        </div>

        {erro && (
          <p
            style={{
              margin: 0,
              color: 'var(--perigo)',
              backgroundColor: 'var(--perigo-fundo)',
              border: '1px solid var(--perigo-borda)',
              padding: '10px 12px',
              borderRadius: '8px',
              fontSize: '0.86rem',
            }}
          >
            {erro}
          </p>
        )}

        <div style={{ display: 'flex', gap: '10px', marginTop: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="submit"
            disabled={salvando}
            style={{
              flex: 1,
              minWidth: '180px',
              padding: '12px 18px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--nanquim)',
              color: 'var(--cartao)',
              fontFamily: 'var(--fonte-texto)',
              fontWeight: 600,
              fontSize: '0.96rem',
              cursor: salvando ? 'wait' : 'pointer',
            }}
          >
            {salvando
              ? 'Salvando...'
              : modoEdicao
              ? 'Salvar alterações'
              : receitaBase
              ? 'Publicar minha adaptação'
              : 'Salvar receita'}
          </button>

          <button
            type="button"
            onClick={onCancelar}
            disabled={salvando}
            style={{
              padding: '12px 16px',
              borderRadius: '8px',
              border: '1px solid var(--borda-forte)',
              backgroundColor: 'transparent',
              color: 'var(--nanquim-suave)',
              fontFamily: 'var(--fonte-texto)',
              fontSize: '0.92rem',
              cursor: 'pointer',
            }}
          >
            Cancelar
          </button>
        </div>
      </form>
    </div>
  );
}