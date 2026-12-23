import { useState, useEffect } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { METODOS_CAFE } from './types';
import type {
  EstatisticasUsuario,
  PerfilUsuario,
  Receita,
  RegistroPreparo,
} from './types';
import { calcularNivel } from './niveis';

interface PerfilProps {
  perfil: PerfilUsuario;
  estatisticas: EstatisticasUsuario;
  receitas: Receita[];
  receitasSalvasIds: string[];
  preparos: RegistroPreparo[];
  onVoltar: () => void;
  onAbrirReceita: (receitaId: string) => void;
  onEditarReceita: (receita: Receita) => void;
  onExcluirReceita: (receitaId: string) => Promise<boolean>;
  onExcluirPreparo: (preparoId: string) => Promise<boolean>;
  onRemoverSalva: (receitaId: string) => void;
  onSalvarPerfil: (dados: {
    nome: string;
    username: string | null;
    metodoFavorito: string | null;
    moedorPadrao: string | null;
  }) => Promise<{ ok: boolean; erro?: string }>;
  onSair: () => void;
}

const estiloInputPerfil: CSSProperties = {
  padding: '9px 10px',
  borderRadius: '8px',
  border: '1px solid var(--borda-forte)',
  backgroundColor: 'var(--papel)',
  color: 'var(--nanquim)',
  fontFamily: 'var(--fonte-texto)',
  fontSize: '0.92rem',
  colorScheme: 'light',
};

const estiloBotaoSecundario: CSSProperties = {
  background: 'transparent',
  border: '1px solid var(--borda-forte)',
  color: 'var(--nanquim-suave)',
  borderRadius: '8px',
  padding: '6px 12px',
  cursor: 'pointer',
  fontSize: '0.84rem',
  fontFamily: 'var(--fonte-texto)',
};

export function Perfil({
  perfil,
  estatisticas,
  receitas,
  receitasSalvasIds,
  preparos,
  onVoltar,
  onAbrirReceita,
  onEditarReceita,
  onExcluirReceita,
  onExcluirPreparo,
  onRemoverSalva,
  onSalvarPerfil,
  onSair,
}: PerfilProps) {
  const [aba, setAba] = useState<'minhas' | 'salvas' | 'diario'>('minhas');
  const [editando, setEditando] = useState(false);

  const [nome, setNome] = useState(perfil.nome);
  const [username, setUsername] = useState(perfil.username ?? '');
  const [metodoFavorito, setMetodoFavorito] = useState(perfil.metodoFavorito ?? '');
  const [moedorPadrao, setMoedorPadrao] = useState(perfil.moedorPadrao ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  const [confirmandoReceitaId, setConfirmandoReceitaId] = useState<string | null>(null);
  const [excluindoReceitaId, setExcluindoReceitaId] = useState<string | null>(null);
  const [confirmandoPreparoId, setConfirmandoPreparoId] = useState<string | null>(null);
  const [excluindoPreparoId, setExcluindoPreparoId] = useState<string | null>(null);

  useEffect(() => {
    setNome(perfil.nome);
    setUsername(perfil.username ?? '');
    setMetodoFavorito(perfil.metodoFavorito ?? '');
    setMoedorPadrao(perfil.moedorPadrao ?? '');
  }, [perfil.id, perfil.nome, perfil.username, perfil.metodoFavorito, perfil.moedorPadrao]);

  const nivel = calcularNivel(estatisticas.totalPreparos, estatisticas.totalAvaliacoes);
  const minhasReceitas = receitas.filter((r) => r.autorId === perfil.id);
  const receitasSalvas = receitas.filter((r) => receitasSalvasIds.includes(r.id));

  function trocarAba(novaAba: 'minhas' | 'salvas' | 'diario') {
    setAba(novaAba);
    setConfirmandoReceitaId(null);
    setConfirmandoPreparoId(null);
  }

  async function handleSalvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setSucesso('');

    const nomeLimpo = nome.trim();
    const usernameLimpo = username.trim().toLowerCase();

    if (!nomeLimpo) {
      setErro('O nome não pode ficar em branco.');
      return;
    }

    if (usernameLimpo && !/^[a-z0-9_]{3,24}$/.test(usernameLimpo)) {
      setErro('Use entre 3 e 24 caracteres: letras minúsculas, números ou _.');
      return;
    }

    setSalvando(true);
    const resultado = await onSalvarPerfil({
      nome: nomeLimpo,
      username: usernameLimpo || null,
      metodoFavorito: metodoFavorito || null,
      moedorPadrao: moedorPadrao.trim() || null,
    });
    setSalvando(false);

    if (!resultado.ok) {
      setErro(resultado.erro ?? 'Não foi possível salvar o perfil.');
      return;
    }

    setSucesso('Perfil atualizado!');
    setEditando(false);
  }

  async function handleConfirmarExcluirReceita(receitaId: string) {
    setExcluindoReceitaId(receitaId);
    try {
      await onExcluirReceita(receitaId);
    } finally {
      setExcluindoReceitaId(null);
      setConfirmandoReceitaId(null);
    }
  }

  async function handleConfirmarExcluirPreparo(preparoId: string) {
    setExcluindoPreparoId(preparoId);
    try {
      await onExcluirPreparo(preparoId);
    } finally {
      setExcluindoPreparoId(null);
      setConfirmandoPreparoId(null);
    }
  }

  function estiloAba(ativa: boolean): CSSProperties {
    return {
      flex: 1,
      padding: '7px 10px',
      borderRadius: '7px',
      border: 'none',
      cursor: 'pointer',
      fontSize: '0.84rem',
      fontFamily: 'var(--fonte-texto)',
      fontWeight: ativa ? 600 : 500,
      backgroundColor: ativa ? 'var(--cartao)' : 'transparent',
      color: ativa ? 'var(--nanquim)' : 'var(--nanquim-suave)',
      boxShadow: ativa ? '0 1px 2px rgba(29, 26, 22, 0.08)' : 'none',
    };
  }

  return (
    <div style={{ color: 'var(--nanquim)', fontFamily: 'var(--fonte-texto)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem', gap: '8px' }}>
        <button onClick={onVoltar} style={estiloBotaoSecundario}>
          ← Voltar ao catálogo
        </button>

        <button onClick={onSair} style={estiloBotaoSecundario}>
          Sair
        </button>
      </div>

      {/* CARTÃO DE PERFIL + NÍVEL (SEM CARTÕES ANINHADOS) */}
      <div
        style={{
          padding: '1.25rem',
          border: '1px solid var(--borda)',
          borderRadius: '12px',
          backgroundColor: 'var(--cartao)',
          marginBottom: '1.25rem',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--fonte-titulo)',
                fontSize: '1.5rem',
                fontWeight: 600,
                color: 'var(--nanquim)',
              }}
            >
              {perfil.nome}
            </h2>
            <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.86rem', color: 'var(--nanquim-sutil)' }}>
              {perfil.username ? `@${perfil.username}` : 'Sem @username ainda'}
            </p>
          </div>

          <span
            style={{
              backgroundColor: 'var(--terracota-fundo)',
              border: '1px solid var(--terracota-borda)',
              color: 'var(--terracota)',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '0.76rem',
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            {nivel.atual.nome}
          </span>
        </div>

        {(perfil.metodoFavorito || perfil.moedorPadrao) && (
          <p style={{ margin: '0.75rem 0 0 0', fontSize: '0.84rem', color: 'var(--nanquim-suave)' }}>
            {perfil.metodoFavorito ? `Método favorito: ${perfil.metodoFavorito}` : ''}
            {perfil.metodoFavorito && perfil.moedorPadrao ? ' • ' : ''}
            {perfil.moedorPadrao ? `Moedor: ${perfil.moedorPadrao}` : ''}
          </p>
        )}

        {/* ESTATÍSTICAS EM LINHA EDITORIAL COM FIOS (ZERO CAIXAS INTERNAS) */}
        <div
          style={{
            display: 'flex',
            marginTop: '1.1rem',
            padding: '0.85rem 0',
            borderTop: '1px solid var(--borda)',
            borderBottom: '1px solid var(--borda)',
          }}
        >
          <div style={{ flex: 1, textAlign: 'center' }}>
            <strong
              style={{
                display: 'block',
                fontFamily: 'var(--fonte-mono)',
                fontSize: '1.3rem',
                fontWeight: 600,
                color: 'var(--nanquim)',
              }}
            >
              {estatisticas.totalPreparos}
            </strong>
            <span
              style={{
                fontSize: '0.72rem',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--nanquim-sutil)',
              }}
            >
              Preparos
            </span>
          </div>

          <div style={{ flex: 1, textAlign: 'center', borderLeft: '1px solid var(--borda)' }}>
            <strong
              style={{
                display: 'block',
                fontFamily: 'var(--fonte-mono)',
                fontSize: '1.3rem',
                fontWeight: 600,
                color: 'var(--nanquim)',
              }}
            >
              {estatisticas.totalAvaliacoes}
            </strong>
            <span
              style={{
                fontSize: '0.72rem',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--nanquim-sutil)',
              }}
            >
              Avaliações
            </span>
          </div>

          <div style={{ flex: 1, textAlign: 'center', borderLeft: '1px solid var(--borda)' }}>
            <strong
              style={{
                display: 'block',
                fontFamily: 'var(--fonte-mono)',
                fontSize: '1.3rem',
                fontWeight: 600,
                color: 'var(--nanquim)',
              }}
            >
              {minhasReceitas.length}
            </strong>
            <span
              style={{
                fontSize: '0.72rem',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--nanquim-sutil)',
              }}
            >
              Receitas
            </span>
          </div>
        </div>

        <p style={{ margin: '0.8rem 0 0 0', fontSize: '0.8rem', color: 'var(--nanquim-sutil)' }}>
          {nivel.proximo
            ? `Próximo nível (${nivel.proximo.nome}): faltam ${nivel.preparosFaltando} preparo(s) e ${nivel.avaliacoesFaltando} avaliação(ões).`
            : 'Você alcançou o nível máximo atual!'}
        </p>

        {sucesso && (
          <p style={{ margin: '0.75rem 0 0 0', fontSize: '0.84rem', color: '#255c3c', fontWeight: 500 }}>
            {sucesso}
          </p>
        )}

        <div style={{ marginTop: '1rem' }}>
          {!editando ? (
            <button
              onClick={() => {
                setSucesso('');
                setErro('');
                setEditando(true);
              }}
              style={{
                padding: '7px 14px',
                borderRadius: '8px',
                border: '1px solid var(--borda-forte)',
                backgroundColor: 'transparent',
                color: 'var(--nanquim)',
                cursor: 'pointer',
                fontSize: '0.84rem',
                fontWeight: 500,
              }}
            >
              Editar perfil
            </button>
          ) : (
            <form
              onSubmit={handleSalvar}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginTop: '0.75rem',
                paddingTop: '1rem',
                borderTop: '1px solid var(--borda)',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  fontSize: '0.83rem',
                  color: 'var(--nanquim-suave)',
                  fontWeight: 500,
                }}
              >
                Nome
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  style={estiloInputPerfil}
                />
              </label>

              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  fontSize: '0.83rem',
                  color: 'var(--nanquim-suave)',
                  fontWeight: 500,
                }}
              >
                @username (opcional)
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex: lucas_v60"
                  style={estiloInputPerfil}
                />
              </label>

              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  fontSize: '0.83rem',
                  color: 'var(--nanquim-suave)',
                  fontWeight: 500,
                }}
              >
                Método favorito
                <select
                  value={metodoFavorito}
                  onChange={(e) => setMetodoFavorito(e.target.value)}
                  style={estiloInputPerfil}
                >
                  <option value="">Não informado</option>
                  {METODOS_CAFE.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  fontSize: '0.83rem',
                  color: 'var(--nanquim-suave)',
                  fontWeight: 500,
                }}
              >
                Moedor padrão
                <input
                  type="text"
                  value={moedorPadrao}
                  onChange={(e) => setMoedorPadrao(e.target.value)}
                  placeholder="ex: Timemore C2"
                  style={estiloInputPerfil}
                />
              </label>

              {erro && (
                <p
                  style={{
                    margin: 0,
                    color: 'var(--perigo)',
                    backgroundColor: 'var(--perigo-fundo)',
                    border: '1px solid var(--perigo-borda)',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    fontSize: '0.8rem',
                  }}
                >
                  {erro}
                </p>
              )}

              <div style={{ display: 'flex', gap: '8px', marginTop: '2px' }}>
                <button
                  type="submit"
                  disabled={salvando}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: 'var(--nanquim)',
                    color: 'var(--cartao)',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: salvando ? 'wait' : 'pointer',
                  }}
                >
                  {salvando ? 'Salvando...' : 'Salvar'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditando(false)}
                  style={estiloBotaoSecundario}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* ABAS EM CONTROLE SEGMENTADO */}
      <div
        style={{
          display: 'flex',
          backgroundColor: 'var(--papel-escuro)',
          border: '1px solid var(--borda)',
          padding: '3px',
          borderRadius: '10px',
          gap: '2px',
          marginBottom: '1rem',
        }}
      >
        <button onClick={() => trocarAba('minhas')} style={estiloAba(aba === 'minhas')}>
          Minhas ({minhasReceitas.length})
        </button>
        <button onClick={() => trocarAba('salvas')} style={estiloAba(aba === 'salvas')}>
          Salvas ({receitasSalvas.length})
        </button>
        <button onClick={() => trocarAba('diario')} style={estiloAba(aba === 'diario')}>
          Diário ({preparos.length})
        </button>
      </div>

      {/* CONTEÚDO DAS ABAS */}
      {aba === 'minhas' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {minhasReceitas.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--nanquim-sutil)', fontSize: '0.9rem' }}>
              Você ainda não criou nenhuma receita.
            </p>
          ) : (
            minhasReceitas.map((receita) => {
              const confirmando = confirmandoReceitaId === receita.id;
              const excluindo = excluindoReceitaId === receita.id;

              return (
                <div
                  key={receita.id}
                  onClick={() => onAbrirReceita(receita.id)}
                  style={{
                    padding: '1rem 1.1rem',
                    border: '1px solid var(--borda)',
                    borderRadius: '12px',
                    cursor: 'pointer',
                    backgroundColor: 'var(--cartao)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          color: 'var(--terracota)',
                          backgroundColor: 'var(--terracota-fundo)',
                          border: '1px solid var(--terracota-borda)',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em',
                        }}
                      >
                        {receita.metodo}
                      </span>
                      {receita.publica === false && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--nanquim-sutil)' }}>
                          • Privada
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      {!confirmando ? (
                        <>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditarReceita(receita);
                            }}
                            style={{
                              background: 'transparent',
                              border: '1px solid var(--borda-forte)',
                              color: 'var(--nanquim)',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              fontSize: '0.75rem',
                              cursor: 'pointer',
                            }}
                          >
                            Editar
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmandoReceitaId(receita.id);
                            }}
                            style={{
                              background: 'transparent',
                              border: '1px solid var(--perigo-borda)',
                              color: 'var(--perigo)',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              fontSize: '0.75rem',
                              cursor: 'pointer',
                            }}
                          >
                            Excluir
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            disabled={excluindo}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleConfirmarExcluirReceita(receita.id);
                            }}
                            style={{
                              background: 'var(--perigo)',
                              border: 'none',
                              color: 'var(--cartao)',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: excluindo ? 'wait' : 'pointer',
                            }}
                          >
                            {excluindo ? 'Excluindo...' : 'Confirmar'}
                          </button>
                          <button
                            disabled={excluindo}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmandoReceitaId(null);
                            }}
                            style={{
                              background: 'transparent',
                              border: '1px solid var(--borda-forte)',
                              color: 'var(--nanquim-suave)',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              fontSize: '0.75rem',
                              cursor: 'pointer',
                            }}
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <h3
                    style={{
                      margin: '0.45rem 0 0.25rem 0',
                      fontFamily: 'var(--fonte-titulo)',
                      fontSize: '1.1rem',
                      fontWeight: 600,
                      color: 'var(--nanquim)',
                    }}
                  >
                    {receita.nome}
                  </h3>
                  <p
                    style={{
                      margin: 0,
                      fontFamily: 'var(--fonte-mono)',
                      fontSize: '0.79rem',
                      color: 'var(--nanquim-suave)',
                    }}
                  >
                    {receita.cafeGramas}g café • {receita.aguaTotalGramas}g água •{' '}
                    {receita.etapas.length} etapas
                  </p>
                </div>
              );
            })
          )}
        </div>
      )}

      {aba === 'salvas' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {receitasSalvas.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--nanquim-sutil)', fontSize: '0.9rem' }}>
              Nenhuma receita salva ainda. Clique em ☆ Salvar no catálogo.
            </p>
          ) : (
            receitasSalvas.map((receita) => (
              <div
                key={receita.id}
                onClick={() => onAbrirReceita(receita.id)}
                style={{
                  padding: '1rem 1.1rem',
                  border: '1px solid var(--borda)',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  backgroundColor: 'var(--cartao)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        color: 'var(--terracota)',
                        backgroundColor: 'var(--terracota-fundo)',
                        border: '1px solid var(--terracota-borda)',
                        padding: '2px 8px',
                        borderRadius: '999px',
                        textTransform: 'uppercase',
                        letterSpacing: '0.03em',
                      }}
                    >
                      {receita.metodo}
                    </span>
                    <span style={{ fontSize: '0.78rem', color: 'var(--nanquim-sutil)' }}>
                      por {receita.autor}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoverSalva(receita.id);
                    }}
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--borda-forte)',
                      color: 'var(--nanquim-suave)',
                      borderRadius: '6px',
                      padding: '4px 8px',
                      fontSize: '0.75rem',
                      cursor: 'pointer',
                    }}
                  >
                    Remover
                  </button>
                </div>
                <h3
                  style={{
                    margin: '0.45rem 0 0.25rem 0',
                    fontFamily: 'var(--fonte-titulo)',
                    fontSize: '1.1rem',
                    fontWeight: 600,
                    color: 'var(--nanquim)',
                  }}
                >
                  {receita.nome}
                </h3>
                <p
                  style={{
                    margin: 0,
                    fontFamily: 'var(--fonte-mono)',
                    fontSize: '0.79rem',
                    color: 'var(--nanquim-suave)',
                  }}
                >
                  {receita.cafeGramas}g café • {receita.aguaTotalGramas}g água •{' '}
                  {receita.etapas.length} etapas
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {aba === 'diario' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {preparos.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--nanquim-sutil)', fontSize: '0.9rem' }}>
              Nenhum preparo registrado ainda. Conclua uma receita e registre no final!
            </p>
          ) : (
            preparos.map((preparo) => {
              const nomeReceita =
                receitas.find((r) => r.id === preparo.receitaId)?.nome ?? 'Receita removida';
              const confirmando = confirmandoPreparoId === preparo.id;
              const excluindo = excluindoPreparoId === preparo.id;

              return (
                <div
                  key={preparo.id}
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
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong
                      style={{
                        fontFamily: 'var(--fonte-titulo)',
                        fontSize: '1.05rem',
                        fontWeight: 600,
                        color: 'var(--nanquim)',
                      }}
                    >
                      {nomeReceita}
                    </strong>
                    <span
                      style={{
                        fontFamily: 'var(--fonte-mono)',
                        fontSize: '0.74rem',
                        color: 'var(--nanquim-sutil)',
                      }}
                    >
                      {new Date(preparo.realizadoEm).toLocaleDateString('pt-BR')}
                    </span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      marginTop: '0.4rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <p
                      style={{
                        margin: 0,
                        fontFamily: 'var(--fonte-mono)',
                        fontSize: '0.79rem',
                        color: 'var(--nanquim-suave)',
                      }}
                    >
                      {preparo.cafeGramas}g café → {preparo.aguaTotalGramas}g água
                      {preparo.usouBypass ? ` • Bypass ${preparo.aguaBypassGramas}g` : ''}
                      {preparo.moedorUsado ? ` • ${preparo.moedorUsado}` : ''}
                    </p>

                    {!confirmando ? (
                      <button
                        onClick={() => setConfirmandoPreparoId(preparo.id)}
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
                    ) : (
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <button
                          disabled={excluindo}
                          onClick={() => handleConfirmarExcluirPreparo(preparo.id)}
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
                          {excluindo ? 'Excluindo...' : 'Confirmar'}
                        </button>
                        <button
                          disabled={excluindo}
                          onClick={() => setConfirmandoPreparoId(null)}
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
            })
          )}
        </div>
      )}
    </div>
  );
}