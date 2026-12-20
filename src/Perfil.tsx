import { useState, useEffect } from 'react';
import type { FormEvent } from 'react';
import type {
  EstatisticasUsuario,
  PerfilUsuario,
  Receita,
  RegistroPreparo,
} from './types';
import { calcularNivel } from './niveis';

const METODOS = ['V60', 'Melitta', 'Prensa Francesa', 'AeroPress', 'Chemex'];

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

  function estiloAba(ativa: boolean) {
    return {
      flex: 1,
      padding: '8px 10px',
      borderRadius: '8px',
      cursor: 'pointer',
      border: ativa ? '2px solid #d97706' : '1px solid #d1d5db',
      backgroundColor: ativa ? '#fef3c7' : '#fff',
      fontWeight: ativa ? ('bold' as const) : ('normal' as const),
      fontSize: '0.85rem',
    };
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem' }}>
        <button
          onClick={onVoltar}
          style={{
            background: 'none',
            border: '1px solid #d1d5db',
            borderRadius: '6px',
            padding: '6px 12px',
            cursor: 'pointer',
            fontSize: '0.9rem',
          }}
        >
          ← Voltar ao catálogo
        </button>

        <button
          onClick={onSair}
          style={{
            background: 'none',
            border: '1px solid #d1d5db',
            borderRadius: '6px',
            padding: '6px 12px',
            cursor: 'pointer',
            fontSize: '0.85rem',
          }}
        >
          Sair
        </button>
      </div>

      {/* CARTÃO DE PERFIL + NÍVEL */}
      <div
        style={{
          padding: '1.25rem',
          border: '1px solid #e5e7eb',
          borderRadius: '12px',
          backgroundColor: '#fff',
          marginBottom: '1.25rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <div>
            <h2 style={{ margin: 0 }}>{perfil.nome}</h2>
            <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.9rem', color: '#6b7280' }}>
              {perfil.username ? `@${perfil.username}` : 'Sem @username ainda'}
            </p>
          </div>

          <span
            style={{
              backgroundColor: '#fef3c7',
              color: '#92400e',
              padding: '5px 10px',
              borderRadius: '20px',
              fontSize: '0.8rem',
              fontWeight: 'bold',
              whiteSpace: 'nowrap',
            }}
          >
            {nivel.atual.nome}
          </span>
        </div>

        {(perfil.metodoFavorito || perfil.moedorPadrao) && (
          <p style={{ margin: '0.75rem 0 0 0', fontSize: '0.85rem', color: '#4b5563' }}>
            {perfil.metodoFavorito ? `Método favorito: ${perfil.metodoFavorito}` : ''}
            {perfil.metodoFavorito && perfil.moedorPadrao ? ' • ' : ''}
            {perfil.moedorPadrao ? `Moedor: ${perfil.moedorPadrao}` : ''}
          </p>
        )}

        <div style={{ display: 'flex', gap: '12px', marginTop: '1rem' }}>
          <div style={{ flex: 1, backgroundColor: '#f9fafb', padding: '10px', borderRadius: '8px', textAlign: 'center' }}>
            <strong style={{ display: 'block', fontSize: '1.3rem' }}>{estatisticas.totalPreparos}</strong>
            <span style={{ fontSize: '0.75rem', color: '#6b7280' }}>Preparos</span>
          </div>
          <div style={{ flex: 1, backgroundColor: '#f9fafb', padding: '10px', borderRadius: '8px', textAlign: 'center' }}>
            <strong style={{ display: 'block', fontSize: '1.3rem' }}>{estatisticas.totalAvaliacoes}</strong>
            <span style={{ fontSize: '0.75rem', color: '#6b7280' }}>Avaliações</span>
          </div>
          <div style={{ flex: 1, backgroundColor: '#f9fafb', padding: '10px', borderRadius: '8px', textAlign: 'center' }}>
            <strong style={{ display: 'block', fontSize: '1.3rem' }}>{minhasReceitas.length}</strong>
            <span style={{ fontSize: '0.75rem', color: '#6b7280' }}>Receitas</span>
          </div>
        </div>

        <p style={{ margin: '0.75rem 0 0 0', fontSize: '0.8rem', color: '#6b7280' }}>
          {nivel.proximo
            ? `Próximo nível (${nivel.proximo.nome}): faltam ${nivel.preparosFaltando} preparo(s) e ${nivel.avaliacoesFaltando} avaliação(ões).`
            : 'Você alcançou o nível máximo atual!'}
        </p>

        {sucesso && (
          <p style={{ margin: '0.75rem 0 0 0', fontSize: '0.85rem', color: '#15803d' }}>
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
                borderRadius: '6px',
                border: '1px solid #d1d5db',
                backgroundColor: '#fff',
                cursor: 'pointer',
                fontSize: '0.85rem',
              }}
            >
              Editar perfil
            </button>
          ) : (
            <form onSubmit={handleSalvar} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '0.5rem' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
                Nome
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  style={{ padding: '8px', borderRadius: '6px', border: '1px solid #d1d5db' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
                @username (opcional)
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex: lucas_v60"
                  style={{ padding: '8px', borderRadius: '6px', border: '1px solid #d1d5db' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
                Método favorito
                <select
                  value={metodoFavorito}
                  onChange={(e) => setMetodoFavorito(e.target.value)}
                  style={{ padding: '8px', borderRadius: '6px', border: '1px solid #d1d5db' }}
                >
                  <option value="">Não informado</option>
                  {METODOS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
                Moedor padrão
                <input
                  type="text"
                  value={moedorPadrao}
                  onChange={(e) => setMoedorPadrao(e.target.value)}
                  placeholder="ex: Timemore C2"
                  style={{ padding: '8px', borderRadius: '6px', border: '1px solid #d1d5db' }}
                />
              </label>

              {erro && (
                <p style={{ margin: 0, color: '#b91c1c', backgroundColor: '#fef2f2', padding: '8px', borderRadius: '6px', fontSize: '0.8rem' }}>
                  {erro}
                </p>
              )}

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="submit"
                  disabled={salvando}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#d97706',
                    color: '#fff',
                    fontWeight: 'bold',
                    cursor: salvando ? 'wait' : 'pointer',
                  }}
                >
                  {salvando ? 'Salvando...' : 'Salvar'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditando(false)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: '1px solid #d1d5db',
                    backgroundColor: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* ABAS */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '1rem' }}>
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
            <p style={{ textAlign: 'center', color: '#6b7280', fontSize: '0.9rem' }}>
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
                    padding: '1rem',
                    border: '1px solid #e5e7eb',
                    borderRadius: '10px',
                    cursor: 'pointer',
                    backgroundColor: '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#d97706', textTransform: 'uppercase' }}>
                        {receita.metodo}
                      </span>
                      {receita.publica === false && (
                        <span style={{ fontSize: '0.72rem', color: '#6b7280' }}>• Privada</span>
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
                              background: '#fff',
                              border: '1px solid #d1d5db',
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
                              background: '#fff',
                              border: '1px solid #fecaca',
                              color: '#b91c1c',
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
                              background: '#dc2626',
                              border: 'none',
                              color: '#fff',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              fontSize: '0.75rem',
                              fontWeight: 'bold',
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
                              background: '#fff',
                              border: '1px solid #d1d5db',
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
                  <h3 style={{ margin: '0.3rem 0' }}>{receita.nome}</h3>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: '#4b5563' }}>
                    {receita.cafeGramas}g café • {receita.aguaTotalGramas}g água • {receita.etapas.length} etapas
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
            <p style={{ textAlign: 'center', color: '#6b7280', fontSize: '0.9rem' }}>
              Nenhuma receita salva ainda. Clique em ☆ Salvar no catálogo.
            </p>
          ) : (
            receitasSalvas.map((receita) => (
              <div
                key={receita.id}
                onClick={() => onAbrirReceita(receita.id)}
                style={{
                  padding: '1rem',
                  border: '1px solid #e5e7eb',
                  borderRadius: '10px',
                  cursor: 'pointer',
                  backgroundColor: '#fff',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#d97706', textTransform: 'uppercase' }}>
                    {receita.metodo} • por {receita.autor}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoverSalva(receita.id);
                    }}
                    style={{
                      background: 'none',
                      border: '1px solid #d1d5db',
                      borderRadius: '6px',
                      padding: '4px 8px',
                      fontSize: '0.75rem',
                      cursor: 'pointer',
                    }}
                  >
                    Remover
                  </button>
                </div>
                <h3 style={{ margin: '0.3rem 0' }}>{receita.nome}</h3>
                <p style={{ margin: 0, fontSize: '0.85rem', color: '#4b5563' }}>
                  {receita.cafeGramas}g café • {receita.aguaTotalGramas}g água • {receita.etapas.length} etapas
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {aba === 'diario' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {preparos.length === 0 ? (
            <p style={{ textAlign: 'center', color: '#6b7280', fontSize: '0.9rem' }}>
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
                    padding: '1rem',
                    border: '1px solid #e5e7eb',
                    borderRadius: '10px',
                    backgroundColor: '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <strong>{nomeReceita}</strong>
                    <span style={{ fontSize: '0.75rem', color: '#6b7280' }}>
                      {new Date(preparo.realizadoEm).toLocaleDateString('pt-BR')}
                    </span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '0.35rem', flexWrap: 'wrap' }}>
                    <p style={{ margin: 0, fontSize: '0.85rem', color: '#4b5563' }}>
                      {preparo.cafeGramas}g café → {preparo.aguaTotalGramas}g água
                      {preparo.usouBypass ? ` • Bypass ${preparo.aguaBypassGramas}g` : ''}
                      {preparo.moedorUsado ? ` • ${preparo.moedorUsado}` : ''}
                    </p>

                    {!confirmando ? (
                      <button
                        onClick={() => setConfirmandoPreparoId(preparo.id)}
                        style={{
                          background: '#fff',
                          border: '1px solid #fecaca',
                          color: '#b91c1c',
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
                            background: '#dc2626',
                            border: 'none',
                            color: '#fff',
                            borderRadius: '6px',
                            padding: '3px 8px',
                            fontSize: '0.74rem',
                            fontWeight: 'bold',
                            cursor: excluindo ? 'wait' : 'pointer',
                          }}
                        >
                          {excluindo ? 'Excluindo...' : 'Confirmar'}
                        </button>
                        <button
                          disabled={excluindo}
                          onClick={() => setConfirmandoPreparoId(null)}
                          style={{
                            background: '#fff',
                            border: '1px solid #d1d5db',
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