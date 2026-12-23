import { useState, useEffect, useMemo, useRef } from 'react';
import type {
  Avaliacao,
  DadosPreparo,
  EstatisticasUsuario,
  Etapa,
  MetodoCafe,
  PerfilUsuario,
  Receita,
  RegistroPreparo,
} from './types';
import { receitasIniciais } from './receitas';
import { PreparoGuiado } from './PreparoGuiado';
import { NovaReceita } from './NovaReceita';
import { Perfil } from './Perfil';
import { supabase } from './supabase';
import { Auth } from './Auth';
import { calcularNivel } from './niveis';
import { METODOS_CAFE } from './types';

type Sessao = Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session'];
type OrdenacaoCatalogo = 'recentes' | 'melhor' | 'mais_avaliadas';
type AbaCatalogo = 'todas' | 'minhas' | 'salvas';

const metodosFiltro = ['Todos', ...METODOS_CAFE] as const;

function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function mediaAvaliacoes(receita: Receita): number {
  const avs = receita.avaliacoes ?? [];
  if (avs.length === 0) return -1;
  return avs.reduce((soma, av) => soma + av.nota, 0) / avs.length;
}

function timestampReceita(receita: Receita): number {
  const ts = Date.parse(receita.criadaEm ?? '');
  return Number.isFinite(ts) ? ts : 0;
}

function App() {
  const [sessao, setSessao] = useState<Sessao>(null);
  const [verificandoSessao, setVerificandoSessao] = useState(true);

  const [perfil, setPerfil] = useState<PerfilUsuario | null>(null);
  const [estatisticas, setEstatisticas] = useState<EstatisticasUsuario>({
    totalPreparos: 0,
    totalAvaliacoes: 0,
  });
  const [receitas, setReceitas] = useState<Receita[]>([]);
  const [receitasSalvasIds, setReceitasSalvasIds] = useState<string[]>([]);
  const [preparos, setPreparos] = useState<RegistroPreparo[]>([]);

  const [carregandoDados, setCarregandoDados] = useState(false);
  const [importandoIniciais, setImportandoIniciais] = useState(false);
  const [erroDados, setErroDados] = useState('');

  const [receitaSelecionadaId, setReceitaSelecionadaId] = useState<string | null>(null);
  const [receitaParaAdaptar, setReceitaParaAdaptar] = useState<Receita | null>(null);
  const [receitaParaEditar, setReceitaParaEditar] = useState<Receita | null>(null);
  const [origemFormulario, setOrigemFormulario] = useState<'catalogo' | 'receita' | 'perfil'>('catalogo');
  const [criandoReceita, setCriandoReceita] = useState(false);
  const [mostrandoPerfil, setMostrandoPerfil] = useState(false);

  const [metodoSelecionado, setMetodoSelecionado] = useState<string>('Todos');
  const [buscaCatalogo, setBuscaCatalogo] = useState('');
  const [ordenacaoCatalogo, setOrdenacaoCatalogo] = useState<OrdenacaoCatalogo>('recentes');
  const [abaCatalogo, setAbaCatalogo] = useState<AbaCatalogo>('todas');
  const filtroMetodosRef = useRef<HTMLDivElement>(null);

  function rolarMetodos(direcao: -1 | 1) {
    filtroMetodosRef.current?.scrollBy({
      left: direcao * 220,
      behavior: 'smooth',
    });
  }

  const usuarioId = sessao?.user.id ?? null;

  useEffect(() => {
    let ativo = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!ativo) return;
      setSessao(data.session);
      setVerificandoSessao(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!ativo) return;
      setSessao(session);
      setVerificandoSessao(false);

      if (!session) {
        setPerfil(null);
        setEstatisticas({ totalPreparos: 0, totalAvaliacoes: 0 });
        setReceitas([]);
        setReceitasSalvasIds([]);
        setPreparos([]);
        setReceitaSelecionadaId(null);
        setReceitaParaAdaptar(null);
        setReceitaParaEditar(null);
        setOrigemFormulario('catalogo');
        setCriandoReceita(false);
        setMostrandoPerfil(false);
        setBuscaCatalogo('');
        setOrdenacaoCatalogo('recentes');
        setErroDados('');
        setAbaCatalogo('todas');
        setMetodoSelecionado('Todos');
      }
    });

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!usuarioId) return;
    let ativo = true;

    async function carregarTudo() {
      setCarregandoDados(true);
      setErroDados('');

      const [
        perfisRes,
        estatisticasRes,
        receitasRes,
        salvasRes,
        avaliacoesRes,
        preparosRes,
      ] = await Promise.all([
        supabase
          .from('perfis')
          .select('id, nome, username, metodo_favorito, moedor_padrao'),
        supabase
          .from('estatisticas_usuario')
          .select('total_preparos, total_avaliacoes')
          .eq('usuario_id', usuarioId)
          .maybeSingle(),
        supabase
          .from('receitas')
          .select(
            'id, autor_id, receita_origem_id, nome, metodo, cafe_gramas, agua_total_gramas, temperatura_c, moagem, etapas, publica, criada_em'
          )
          .order('criada_em', { ascending: false }),
        supabase
          .from('receitas_salvas')
          .select('receita_id')
          .eq('usuario_id', usuarioId),
        supabase
          .from('avaliacoes')
          .select(
            'id, receita_id, usuario_id, nota, perfil_extracao, grao, torra, moedor_usado, comentario, criada_em'
          )
          .order('criada_em', { ascending: false }),
        supabase
          .from('preparos')
          .select(
            'id, receita_id, cafe_gramas, agua_total_gramas, usou_bypass, agua_bypass_gramas, grao, moedor_usado, concluido_com_timer, realizado_em'
          )
          .eq('usuario_id', usuarioId)
          .order('realizado_em', { ascending: false }),
      ]);

      if (!ativo) return;

      const primeiroErro =
        perfisRes.error ||
        estatisticasRes.error ||
        receitasRes.error ||
        salvasRes.error ||
        avaliacoesRes.error ||
        preparosRes.error;

      if (primeiroErro) {
        setErroDados(`Erro ao carregar dados: ${primeiroErro.message}`);
        setCarregandoDados(false);
        return;
      }

      const mapaNomes = new Map<string, string>();
      for (const p of perfisRes.data ?? []) {
        mapaNomes.set(p.id, p.nome);
      }

      const meuPerfil = (perfisRes.data ?? []).find((p) => p.id === usuarioId);
      setPerfil(
        meuPerfil
          ? {
              id: meuPerfil.id,
              nome: meuPerfil.nome,
              username: meuPerfil.username,
              metodoFavorito: meuPerfil.metodo_favorito,
              moedorPadrao: meuPerfil.moedor_padrao,
            }
          : {
              id: usuarioId!,
              nome: 'Barista',
              username: null,
              metodoFavorito: null,
              moedorPadrao: null,
            }
      );

      setEstatisticas({
        totalPreparos: estatisticasRes.data?.total_preparos ?? 0,
        totalAvaliacoes: estatisticasRes.data?.total_avaliacoes ?? 0,
      });

      const avaliacoesPorReceita = new Map<string, Avaliacao[]>();
      for (const row of avaliacoesRes.data ?? []) {
        const av: Avaliacao = {
          id: row.id,
          usuarioId: row.usuario_id,
          autor: mapaNomes.get(row.usuario_id) ?? 'Barista',
          nota: row.nota,
          perfilExtracao: row.perfil_extracao ?? undefined,
          grao: row.grao ?? undefined,
          torra: row.torra ?? undefined,
          moedorUsado: row.moedor_usado ?? undefined,
          comentario: row.comentario ?? '',
          data: new Date(row.criada_em).toLocaleDateString('pt-BR'),
        };
        const lista = avaliacoesPorReceita.get(row.receita_id) ?? [];
        lista.push(av);
        avaliacoesPorReceita.set(row.receita_id, lista);
      }

      const receitasFormatadas: Receita[] = (receitasRes.data ?? []).map((row) => ({
        id: row.id,
        autorId: row.autor_id,
        receitaOrigemId: row.receita_origem_id,
        nome: row.nome,
        autor: mapaNomes.get(row.autor_id) ?? 'Barista',
        metodo: row.metodo as MetodoCafe,
        cafeGramas: row.cafe_gramas,
        aguaTotalGramas: row.agua_total_gramas,
        temperaturaC: row.temperatura_c ?? null,
        moagem: row.moagem ?? 'Média',
        etapas: Array.isArray(row.etapas) ? (row.etapas as Etapa[]) : [],
        publica: row.publica,
        criadaEm: row.criada_em,
        avaliacoes: avaliacoesPorReceita.get(row.id) ?? [],
      }));

      setReceitas(receitasFormatadas);
      setReceitasSalvasIds((salvasRes.data ?? []).map((s) => s.receita_id));
      setPreparos(
        (preparosRes.data ?? []).map((row) => ({
          id: row.id,
          receitaId: row.receita_id,
          cafeGramas: row.cafe_gramas,
          aguaTotalGramas: row.agua_total_gramas,
          usouBypass: row.usou_bypass,
          aguaBypassGramas: row.agua_bypass_gramas,
          grao: row.grao,
          moedorUsado: row.moedor_usado,
          concluidoComTimer: row.concluido_com_timer,
          realizadoEm: row.realizado_em,
        }))
      );

      setCarregandoDados(false);
    }

    carregarTudo();

    return () => {
      ativo = false;
    };
  }, [usuarioId]);

  async function atualizarEstatisticas(idUsuario: string) {
    const { data, error } = await supabase
      .from('estatisticas_usuario')
      .select('total_preparos, total_avaliacoes')
      .eq('usuario_id', idUsuario)
      .maybeSingle();

    if (!error) {
      setEstatisticas({
        totalPreparos: data?.total_preparos ?? 0,
        totalAvaliacoes: data?.total_avaliacoes ?? 0,
      });
    }
  }

  async function importarReceitasIniciais() {
    if (!usuarioId || importandoIniciais) return;
    setImportandoIniciais(true);
    setErroDados('');

    const lote = receitasIniciais.map((r) => ({
      autor_id: usuarioId,
      nome: r.nome,
      metodo: r.metodo,
      cafe_gramas: Math.round(r.cafeGramas),
      agua_total_gramas: Math.round(r.aguaTotalGramas),
      temperatura_c:
        r.temperaturaC != null && r.temperaturaC > 0
          ? Math.round(r.temperaturaC)
          : null,
      moagem: r.moagem,
      etapas: r.etapas,
      publica: true,
    }));

    const { data, error } = await supabase
      .from('receitas')
      .insert(lote)
      .select(
        'id, autor_id, receita_origem_id, nome, metodo, cafe_gramas, agua_total_gramas, temperatura_c, moagem, etapas, publica, criada_em'
      );

    setImportandoIniciais(false);

    if (error) {
      setErroDados(`Erro ao importar receitas: ${error.message}`);
      return;
    }

    const novas: Receita[] = (data ?? []).map((row) => ({
      id: row.id,
      autorId: row.autor_id,
      receitaOrigemId: row.receita_origem_id,
      nome: row.nome,
      autor: perfil?.nome ?? 'Barista',
      metodo: row.metodo as MetodoCafe,
      cafeGramas: row.cafe_gramas,
      aguaTotalGramas: row.agua_total_gramas,
      temperaturaC: row.temperatura_c ?? null,
      moagem: row.moagem ?? 'Média',
      etapas: Array.isArray(row.etapas) ? (row.etapas as Etapa[]) : [],
      publica: row.publica,
      criadaEm: row.criada_em,
      avaliacoes: [],
    }));

    setReceitas((anteriores) => [...novas, ...anteriores]);
  }

  async function salvarNovaReceita(novaReceita: Receita): Promise<boolean> {
    if (!usuarioId) return false;
    setErroDados('');

    const { data, error } = await supabase
      .from('receitas')
      .insert({
        autor_id: usuarioId,
        receita_origem_id: novaReceita.receitaOrigemId ?? null,
        nome: novaReceita.nome,
        metodo: novaReceita.metodo,
        cafe_gramas: Math.round(novaReceita.cafeGramas),
        agua_total_gramas: Math.round(novaReceita.aguaTotalGramas),
        temperatura_c:
          novaReceita.temperaturaC != null && novaReceita.temperaturaC > 0
            ? Math.round(novaReceita.temperaturaC)
            : null,
        moagem: novaReceita.moagem,
        etapas: novaReceita.etapas,
        publica: novaReceita.publica ?? true,
      })
      .select(
        'id, autor_id, receita_origem_id, nome, metodo, cafe_gramas, agua_total_gramas, temperatura_c, moagem, etapas, publica, criada_em'
      )
      .single();

    if (error || !data) {
      setErroDados(`Erro ao salvar receita: ${error?.message ?? 'desconhecido'}`);
      return false;
    }

    const receitaSalva: Receita = {
      id: data.id,
      autorId: data.autor_id,
      receitaOrigemId: data.receita_origem_id,
      nome: data.nome,
      autor: perfil?.nome ?? novaReceita.autor,
      metodo: data.metodo as MetodoCafe,
      cafeGramas: data.cafe_gramas,
      aguaTotalGramas: data.agua_total_gramas,
      temperaturaC: data.temperatura_c ?? null,
      moagem: data.moagem ?? 'Média',
      etapas: Array.isArray(data.etapas) ? (data.etapas as Etapa[]) : [],
      publica: data.publica,
      criadaEm: data.criada_em,
      avaliacoes: [],
    };

    setReceitas((anteriores) => [receitaSalva, ...anteriores]);
    setCriandoReceita(false);
    setReceitaParaAdaptar(null);
    setReceitaParaEditar(null);
    setReceitaSelecionadaId(receitaSalva.id);
    return true;
  }

  async function atualizarReceita(receitaEditada: Receita): Promise<boolean> {
    if (!usuarioId) return false;
    setErroDados('');

    // autor_id e receita_origem_id ficam fora do payload para preservar dono e vínculo de remix
    const { data, error } = await supabase
      .from('receitas')
      .update({
        nome: receitaEditada.nome,
        metodo: receitaEditada.metodo,
        cafe_gramas: Math.round(receitaEditada.cafeGramas),
        agua_total_gramas: Math.round(receitaEditada.aguaTotalGramas),
        temperatura_c:
          receitaEditada.temperaturaC != null && receitaEditada.temperaturaC > 0
            ? Math.round(receitaEditada.temperaturaC)
            : null,
        moagem: receitaEditada.moagem,
        etapas: receitaEditada.etapas,
        publica: receitaEditada.publica ?? true,
      })
      .eq('id', receitaEditada.id)
      .eq('autor_id', usuarioId)
      .select(
        'id, autor_id, receita_origem_id, nome, metodo, cafe_gramas, agua_total_gramas, temperatura_c, moagem, etapas, publica, criada_em'
      )
      .single();

    if (error || !data) {
      setErroDados(`Erro ao atualizar receita: ${error?.message ?? 'sem permissão ou receita não encontrada'}`);
      return false;
    }

    setReceitas((anteriores) =>
      anteriores.map((r) => {
        if (r.id !== data.id) return r;
        return {
          ...r,
          nome: data.nome,
          autor: perfil?.nome ?? r.autor,
          metodo: data.metodo as MetodoCafe,
          cafeGramas: data.cafe_gramas,
          aguaTotalGramas: data.agua_total_gramas,
          temperaturaC: data.temperatura_c ?? null,
          moagem: data.moagem ?? 'Média',
          etapas: Array.isArray(data.etapas) ? (data.etapas as Etapa[]) : [],
          publica: data.publica,
          criadaEm: data.criada_em,
        };
      })
    );

    setCriandoReceita(false);
    setReceitaParaEditar(null);
    setReceitaSelecionadaId(data.id);
    return true;
  }

  async function excluirReceita(receitaId: string): Promise<boolean> {
    if (!usuarioId) return false;
    setErroDados('');

    const { data, error } = await supabase
      .from('receitas')
      .delete()
      .eq('id', receitaId)
      .eq('autor_id', usuarioId)
      .select('id');

    if (error || !data || data.length === 0) {
      setErroDados(
        `Erro ao excluir receita: ${error?.message ?? 'sem permissão ou receita já removida'}`
      );
      return false;
    }

    // Espelha o ON DELETE SET NULL em remixes e preparos e remove dos salvos
    setReceitas((anteriores) =>
      anteriores
        .filter((r) => r.id !== receitaId)
        .map((r) => (r.receitaOrigemId === receitaId ? { ...r, receitaOrigemId: null } : r))
    );
    setReceitasSalvasIds((anteriores) => anteriores.filter((id) => id !== receitaId));
    setPreparos((anteriores) =>
      anteriores.map((p) => (p.receitaId === receitaId ? { ...p, receitaId: null } : p))
    );

    if (receitaSelecionadaId === receitaId) {
      setReceitaSelecionadaId(null);
    }

    // Avaliações ligadas sofrem CASCADE e disparam o trigger de estatísticas
    await atualizarEstatisticas(usuarioId);
    return true;
  }

  async function alternarReceitaSalva(receitaId: string) {
    if (!usuarioId) return;
    setErroDados('');

    const jaSalva = receitasSalvasIds.includes(receitaId);

    if (jaSalva) {
      const { error } = await supabase
        .from('receitas_salvas')
        .delete()
        .eq('usuario_id', usuarioId)
        .eq('receita_id', receitaId);

      if (error) {
        setErroDados(`Erro ao remover dos salvos: ${error.message}`);
        return;
      }

      setReceitasSalvasIds((anteriores) => anteriores.filter((id) => id !== receitaId));
    } else {
      const { error } = await supabase
        .from('receitas_salvas')
        .insert({ usuario_id: usuarioId, receita_id: receitaId });

      if (error) {
        setErroDados(`Erro ao salvar receita: ${error.message}`);
        return;
      }

      setReceitasSalvasIds((anteriores) => [...anteriores, receitaId]);
    }
  }

  async function adicionarAvaliacao(receitaId: string, novaAvaliacao: Avaliacao) {
    if (!usuarioId) return;
    setErroDados('');

    const { data, error } = await supabase
      .from('avaliacoes')
      .insert({
        receita_id: receitaId,
        usuario_id: usuarioId,
        nota: novaAvaliacao.nota,
        perfil_extracao: novaAvaliacao.perfilExtracao ?? null,
        grao: novaAvaliacao.grao?.trim() || null,
        torra: novaAvaliacao.torra?.trim() || null,
        moedor_usado: novaAvaliacao.moedorUsado?.trim() || null,
        comentario: novaAvaliacao.comentario.trim() || null,
      })
      .select(
        'id, receita_id, usuario_id, nota, perfil_extracao, grao, torra, moedor_usado, comentario, criada_em'
      )
      .single();

    if (error || !data) {
      setErroDados(`Erro ao salvar avaliação: ${error?.message ?? 'desconhecido'}`);
      return;
    }

    const avaliacaoSalva: Avaliacao = {
      id: data.id,
      usuarioId: data.usuario_id,
      autor: perfil?.nome ?? novaAvaliacao.autor,
      nota: data.nota,
      perfilExtracao: data.perfil_extracao ?? undefined,
      grao: data.grao ?? undefined,
      torra: data.torra ?? undefined,
      moedorUsado: data.moedor_usado ?? undefined,
      comentario: data.comentario ?? '',
      data: new Date(data.criada_em).toLocaleDateString('pt-BR'),
    };

    setReceitas((anteriores) =>
      anteriores.map((receita) => {
        if (receita.id !== receitaId) return receita;
        return {
          ...receita,
          avaliacoes: [avaliacaoSalva, ...(receita.avaliacoes ?? [])],
        };
      })
    );

    await atualizarEstatisticas(usuarioId);
  }

  async function excluirAvaliacao(
    receitaId: string,
    avaliacaoId: string | number
  ): Promise<boolean> {
    if (!usuarioId) return false;
    setErroDados('');

    const { data, error } = await supabase
      .from('avaliacoes')
      .delete()
      .eq('id', avaliacaoId)
      .eq('usuario_id', usuarioId)
      .select('id');

    if (error || !data || data.length === 0) {
      setErroDados(
        `Erro ao excluir avaliação: ${error?.message ?? 'sem permissão ou avaliação não encontrada'}`
      );
      return false;
    }

    setReceitas((anteriores) =>
      anteriores.map((receita) => {
        if (receita.id !== receitaId) return receita;
        return {
          ...receita,
          avaliacoes: (receita.avaliacoes ?? []).filter((av) => av.id !== avaliacaoId),
        };
      })
    );

    await atualizarEstatisticas(usuarioId);
    return true;
  }

  async function registrarPreparo(dados: DadosPreparo): Promise<boolean> {
    if (!usuarioId) return false;
    setErroDados('');

    const { data, error } = await supabase
      .from('preparos')
      .insert({
        usuario_id: usuarioId,
        receita_id: dados.receitaId,
        cafe_gramas: Math.round(dados.cafeGramas),
        agua_total_gramas: Math.round(dados.aguaTotalGramas),
        usou_bypass: dados.usouBypass,
        agua_bypass_gramas: Math.round(dados.aguaBypassGramas),
        moedor_usado: perfil?.moedorPadrao ?? null,
        concluido_com_timer: true,
      })
      .select(
        'id, receita_id, cafe_gramas, agua_total_gramas, usou_bypass, agua_bypass_gramas, grao, moedor_usado, concluido_com_timer, realizado_em'
      )
      .single();

    if (error || !data) {
      setErroDados(`Erro ao registrar preparo: ${error?.message ?? 'desconhecido'}`);
      return false;
    }

    const novoRegistro: RegistroPreparo = {
      id: data.id,
      receitaId: data.receita_id,
      cafeGramas: data.cafe_gramas,
      aguaTotalGramas: data.agua_total_gramas,
      usouBypass: data.usou_bypass,
      aguaBypassGramas: data.agua_bypass_gramas,
      grao: data.grao,
      moedorUsado: data.moedor_usado,
      concluidoComTimer: data.concluido_com_timer,
      realizadoEm: data.realizado_em,
    };

    setPreparos((anteriores) => [novoRegistro, ...anteriores]);
    await atualizarEstatisticas(usuarioId);
    return true;
  }

  async function excluirPreparo(preparoId: string): Promise<boolean> {
    if (!usuarioId) return false;
    setErroDados('');

    const { data, error } = await supabase
      .from('preparos')
      .delete()
      .eq('id', preparoId)
      .eq('usuario_id', usuarioId)
      .select('id');

    if (error || !data || data.length === 0) {
      setErroDados(
        `Erro ao excluir registro do diário: ${error?.message ?? 'sem permissão ou registro não encontrado'}`
      );
      return false;
    }

    setPreparos((anteriores) => anteriores.filter((p) => p.id !== preparoId));
    await atualizarEstatisticas(usuarioId);
    return true;
  }

  async function salvarPerfil(dados: {
    nome: string;
    username: string | null;
    metodoFavorito: string | null;
    moedorPadrao: string | null;
  }): Promise<{ ok: boolean; erro?: string }> {
    if (!usuarioId) return { ok: false, erro: 'Sessão inválida.' };

    const { data, error } = await supabase
      .from('perfis')
      .update({
        nome: dados.nome,
        username: dados.username,
        metodo_favorito: dados.metodoFavorito,
        moedor_padrao: dados.moedorPadrao,
      })
      .eq('id', usuarioId)
      .select('id, nome, username, metodo_favorito, moedor_padrao')
      .single();

    if (error || !data) {
      if (error?.code === '23505') {
        return { ok: false, erro: 'Esse @username já está em uso. Escolha outro.' };
      }
      if (error?.code === '23514') {
        return {
          ok: false,
          erro: 'O @username deve ter entre 3 e 24 caracteres (letras minúsculas, números ou _).',
        };
      }
      return { ok: false, erro: error?.message ?? 'Erro ao atualizar perfil.' };
    }

    setPerfil({
      id: data.id,
      nome: data.nome,
      username: data.username,
      metodoFavorito: data.metodo_favorito,
      moedorPadrao: data.moedor_padrao,
    });

    setReceitas((anteriores) =>
      anteriores.map((r) => ({
        ...r,
        autor: r.autorId === usuarioId ? data.nome : r.autor,
        avaliacoes: (r.avaliacoes ?? []).map((av) =>
          av.usuarioId === usuarioId ? { ...av, autor: data.nome } : av
        ),
      }))
    );

    return { ok: true };
  }

  function abrirCatalogo() {
    setErroDados('');
    setReceitaSelecionadaId(null);
    setReceitaParaAdaptar(null);
    setReceitaParaEditar(null);
    setOrigemFormulario('catalogo');
    setCriandoReceita(false);
    setMostrandoPerfil(false);
  }

  function abrirPerfil() {
    setErroDados('');
    setReceitaSelecionadaId(null);
    setReceitaParaAdaptar(null);
    setReceitaParaEditar(null);
    setOrigemFormulario('catalogo');
    setCriandoReceita(false);
    setMostrandoPerfil(true);
  }

  function abrirNovaReceita() {
    setErroDados('');
    setReceitaSelecionadaId(null);
    setReceitaParaAdaptar(null);
    setReceitaParaEditar(null);
    setOrigemFormulario('catalogo');
    setMostrandoPerfil(false);
    setCriandoReceita(true);
  }

  function abrirAdaptacao(receita: Receita) {
    setErroDados('');
    setReceitaSelecionadaId(null);
    setReceitaParaEditar(null);
    setMostrandoPerfil(false);
    setReceitaParaAdaptar(receita);
    setOrigemFormulario('receita');
    setCriandoReceita(true);
  }

  function abrirEdicao(receita: Receita, origem: 'receita' | 'perfil') {
    if (!usuarioId || receita.autorId !== usuarioId) return;
    setErroDados('');
    setReceitaSelecionadaId(null);
    setReceitaParaAdaptar(null);
    setMostrandoPerfil(false);
    setReceitaParaEditar(receita);
    setOrigemFormulario(origem);
    setCriandoReceita(true);
  }

  function abrirReceita(id: string) {
    setErroDados('');
    setCriandoReceita(false);
    setReceitaParaAdaptar(null);
    setReceitaParaEditar(null);
    setMostrandoPerfil(false);
    setReceitaSelecionadaId(id);
  }

  const contagemRemixesPorReceita = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const r of receitas) {
      if (!r.receitaOrigemId) continue;
      mapa.set(r.receitaOrigemId, (mapa.get(r.receitaOrigemId) ?? 0) + 1);
    }
    return mapa;
  }, [receitas]);

  const receitasFiltradas = useMemo(() => {
    const termo = normalizarTexto(buscaCatalogo.trim());

    const filtradas = receitas.filter((r) => {
      if (abaCatalogo === 'minhas' && r.autorId !== usuarioId) {
        return false;
      }

      if (abaCatalogo === 'salvas' && !receitasSalvasIds.includes(r.id)) {
        return false;
      }

      if (metodoSelecionado !== 'Todos' && r.metodo !== metodoSelecionado) {
        return false;
      }

      if (!termo) return true;

      const camposBase = [r.nome, r.autor, r.metodo, r.moagem];
      if (camposBase.some((campo) => normalizarTexto(campo).includes(termo))) {
        return true;
      }

      const graosAvaliados = (r.avaliacoes ?? []).map((av) => av.grao ?? '');
      return graosAvaliados.some((g) => g && normalizarTexto(g).includes(termo));
    });

    return [...filtradas].sort((a, b) => {
      if (ordenacaoCatalogo === 'melhor') {
        const mediaA = mediaAvaliacoes(a);
        const mediaB = mediaAvaliacoes(b);
        if (mediaB !== mediaA) return mediaB - mediaA;
        const qtdA = a.avaliacoes?.length ?? 0;
        const qtdB = b.avaliacoes?.length ?? 0;
        if (qtdB !== qtdA) return qtdB - qtdA;
        return timestampReceita(b) - timestampReceita(a);
      }

      if (ordenacaoCatalogo === 'mais_avaliadas') {
        const qtdA = a.avaliacoes?.length ?? 0;
        const qtdB = b.avaliacoes?.length ?? 0;
        if (qtdB !== qtdA) return qtdB - qtdA;
        const mediaA = mediaAvaliacoes(a);
        const mediaB = mediaAvaliacoes(b);
        if (mediaB !== mediaA) return mediaB - mediaA;
        return timestampReceita(b) - timestampReceita(a);
      }

      return timestampReceita(b) - timestampReceita(a);
    });
  }, [
    receitas,
    abaCatalogo,
    usuarioId,
    receitasSalvasIds,
    metodoSelecionado,
    buscaCatalogo,
    ordenacaoCatalogo,
  ]);

  if (verificandoSessao) {
    return (
      <p
        style={{
          textAlign: 'center',
          marginTop: '3rem',
          color: 'var(--nanquim-suave)',
          fontFamily: 'var(--fonte-texto)',
        }}
      >
        Carregando...
      </p>
    );
  }

  if (!sessao) {
    return <Auth />;
  }

  const receitaSelecionada = receitas.find((r) => r.id === receitaSelecionadaId) ?? null;
  const receitaOrigemSelecionada = receitaSelecionada?.receitaOrigemId
    ? receitas.find((r) => r.id === receitaSelecionada.receitaOrigemId) ?? null
    : null;
  const remixesDaSelecionada = receitaSelecionada
    ? receitas
        .filter((r) => r.receitaOrigemId === receitaSelecionada.id)
        .map((r) => ({ id: r.id, nome: r.nome, autor: r.autor, metodo: r.metodo }))
    : [];

  const nivelAtual = calcularNivel(estatisticas.totalPreparos, estatisticas.totalAvaliacoes).atual;
  const qtdMinhas = receitas.filter((r) => r.autorId === usuarioId).length;
  const qtdSalvas = receitas.filter((r) => receitasSalvasIds.includes(r.id)).length;
  const temFiltroAtivo =
    abaCatalogo !== 'todas' || metodoSelecionado !== 'Todos' || buscaCatalogo.trim() !== '';

  return (
    <div
      style={{
        padding: '1.25rem 1rem 2rem',
        fontFamily: 'var(--fonte-texto)',
        color: 'var(--nanquim)',
        maxWidth: '640px',
        margin: '0 auto',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1.4rem',
          paddingBottom: '0.85rem',
          borderBottom: '1px solid var(--borda)',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <h1
          onClick={abrirCatalogo}
          style={{
            margin: 0,
            cursor: 'pointer',
            fontFamily: 'var(--fonte-titulo)',
            fontSize: '1.65rem',
            fontWeight: 600,
            color: 'var(--nanquim)',
            letterSpacing: '-0.02em',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '9px',
          }}
        >
          <img
            src={`${import.meta.env.BASE_URL}favicon.jpg`}
            alt=""
            className="logo-crono"
            style={{ width: 34, height: 34, objectFit: 'contain', display: 'block' }}
          />
          CronoCoffee
        </h1>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            onClick={abrirPerfil}
            style={{
              background: mostrandoPerfil ? 'var(--terracota-fundo)' : 'var(--cartao)',
              border: mostrandoPerfil
                ? '1px solid var(--terracota-borda)'
                : '1px solid var(--borda-forte)',
              color: mostrandoPerfil ? 'var(--terracota)' : 'var(--nanquim)',
              borderRadius: '999px',
              padding: '6px 12px',
              cursor: 'pointer',
              fontSize: '0.84rem',
              fontWeight: mostrandoPerfil ? 600 : 500,
            }}
          >
            {perfil?.nome ?? 'Perfil'} • {nivelAtual.nome}
          </button>

          <button
            onClick={() => supabase.auth.signOut({ scope: 'local' })}
            style={{
              background: 'transparent',
              border: '1px solid var(--borda-forte)',
              color: 'var(--nanquim-suave)',
              borderRadius: '8px',
              padding: '6px 12px',
              cursor: 'pointer',
              fontSize: '0.84rem',
            }}
          >
            Sair
          </button>
        </div>
      </div>

      {erroDados && (
        <p
          style={{
            color: 'var(--perigo)',
            backgroundColor: 'var(--perigo-fundo)',
            border: '1px solid var(--perigo-borda)',
            padding: '10px 12px',
            borderRadius: '8px',
            fontSize: '0.85rem',
            marginBottom: '1rem',
          }}
        >
          {erroDados}
        </p>
      )}

      {carregandoDados ? (
        <p style={{ textAlign: 'center', color: 'var(--nanquim-suave)', marginTop: '2rem' }}>
          Sincronizando com o Supabase...
        </p>
      ) : mostrandoPerfil && perfil ? (
        <Perfil
          perfil={perfil}
          estatisticas={estatisticas}
          receitas={receitas}
          receitasSalvasIds={receitasSalvasIds}
          preparos={preparos}
          onVoltar={abrirCatalogo}
          onAbrirReceita={abrirReceita}
          onEditarReceita={(receita) => abrirEdicao(receita, 'perfil')}
          onExcluirReceita={excluirReceita}
          onExcluirPreparo={excluirPreparo}
          onRemoverSalva={alternarReceitaSalva}
          onSalvarPerfil={salvarPerfil}
          onSair={() => supabase.auth.signOut({ scope: 'local' })}
        />
      ) : receitaSelecionada ? (
        <PreparoGuiado
          key={receitaSelecionada.id}
          usuarioId={usuarioId}
          autorNome={perfil?.nome}
          moedorPadrao={perfil?.moedorPadrao}
          receita={receitaSelecionada}
          receitaOrigem={
            receitaOrigemSelecionada
              ? {
                  id: receitaOrigemSelecionada.id,
                  nome: receitaOrigemSelecionada.nome,
                  autor: receitaOrigemSelecionada.autor,
                }
              : null
          }
          remixes={remixesDaSelecionada}
          onVoltar={abrirCatalogo}
          onAbrirReceita={abrirReceita}
          onAdaptarReceita={() => abrirAdaptacao(receitaSelecionada)}
          onEditarReceita={() => abrirEdicao(receitaSelecionada, 'receita')}
          onExcluirReceita={() => excluirReceita(receitaSelecionada.id)}
          onAdicionarAvaliacao={(avaliacao) =>
            adicionarAvaliacao(receitaSelecionada.id, avaliacao)
          }
          onExcluirAvaliacao={(avaliacaoId) =>
            excluirAvaliacao(receitaSelecionada.id, avaliacaoId)
          }
          onRegistrarPreparo={registrarPreparo}
        />
      ) : criandoReceita ? (
        <NovaReceita
          key={
            receitaParaEditar
              ? `editar-${receitaParaEditar.id}`
              : receitaParaAdaptar
              ? `remix-${receitaParaAdaptar.id}`
              : 'nova'
          }
          receitaBase={receitaParaAdaptar}
          receitaParaEditar={receitaParaEditar}
          autorNome={perfil?.nome}
          onSalvar={receitaParaEditar ? atualizarReceita : salvarNovaReceita}
          onCancelar={() => {
            if (receitaParaEditar) {
              const idEditada = receitaParaEditar.id;
              setCriandoReceita(false);
              setReceitaParaEditar(null);
              if (origemFormulario === 'perfil') {
                setMostrandoPerfil(true);
              } else {
                setReceitaSelecionadaId(idEditada);
              }
            } else if (receitaParaAdaptar) {
              abrirReceita(receitaParaAdaptar.id);
            } else {
              abrirCatalogo();
            }
          }}
        />
      ) : (
        <div>
          {/* ABAS RÁPIDAS + BOTÃO NOVA RECEITA */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              marginBottom: '0.85rem',
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                backgroundColor: 'var(--papel-escuro)',
                border: '1px solid var(--borda)',
                padding: '3px',
                borderRadius: '10px',
                gap: '2px',
              }}
            >
              {(
                [
                  { id: 'todas', rotulo: `Todas (${receitas.length})` },
                  { id: 'minhas', rotulo: `Minhas (${qtdMinhas})` },
                  { id: 'salvas', rotulo: `Salvas (${qtdSalvas})` },
                ] as const
              ).map((item) => {
                const ativa = abaCatalogo === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAbaCatalogo(item.id)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '7px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      fontWeight: ativa ? 600 : 500,
                      backgroundColor: ativa ? 'var(--cartao)' : 'transparent',
                      color: ativa ? 'var(--nanquim)' : 'var(--nanquim-suave)',
                      boxShadow: ativa ? '0 1px 2px rgba(29, 26, 22, 0.08)' : 'none',
                    }}
                  >
                    {item.rotulo}
                  </button>
                );
              })}
            </div>

            <button
              onClick={abrirNovaReceita}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--nanquim)',
                color: 'var(--cartao)',
                fontWeight: 600,
                fontSize: '0.85rem',
                cursor: 'pointer',
              }}
            >
              + Nova receita
            </button>
          </div>

          {/* FILTRO DE MÉTODOS EM LINHA ÚNICA ROLÁVEL */}
          <div className="filtro-metodos-wrap">
            <button
              type="button"
              aria-label="Rolar métodos para a esquerda"
              onClick={() => rolarMetodos(-1)}
              className="filtro-metodos-seta"
            >
              ‹
            </button>

            <div
              ref={filtroMetodosRef}
              className="filtro-metodos-scroll"
              role="tablist"
              aria-label="Filtrar por método"
              onWheel={(e) => {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  e.currentTarget.scrollLeft += e.deltaY;
                }
              }}
            >
              {metodosFiltro.map((metodo) => {
                const ativo = metodoSelecionado === metodo;
                return (
                  <button
                    key={metodo}
                    type="button"
                    onClick={() => setMetodoSelecionado(metodo)}
                    style={{
                      flexShrink: 0,
                      whiteSpace: 'nowrap',
                      padding: '6px 12px',
                      borderRadius: '999px',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      border: ativo
                        ? '1.5px solid var(--terracota)'
                        : '1px solid var(--borda)',
                      backgroundColor: ativo ? 'var(--terracota-fundo)' : 'var(--cartao)',
                      color: ativo ? 'var(--terracota)' : 'var(--nanquim-suave)',
                      fontWeight: ativo ? 600 : 500,
                    }}
                  >
                    {metodo}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-label="Rolar métodos para a direita"
              onClick={() => rolarMetodos(1)}
              className="filtro-metodos-seta"
            >
              ›
            </button>
          </div>

          {/* BUSCA E ORDENAÇÃO */}
          {receitas.length > 0 && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '1rem' }}>
              <div style={{ flex: 1, minWidth: '180px', position: 'relative', display: 'flex' }}>
                <input
                  type="text"
                  value={buscaCatalogo}
                  onChange={(e) => setBuscaCatalogo(e.target.value)}
                  placeholder="Buscar por nome, autor ou grão..."
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    paddingRight: buscaCatalogo ? '32px' : '10px',
                    borderRadius: '8px',
                    border: '1px solid var(--borda-forte)',
                    backgroundColor: 'var(--cartao)',
                    color: 'var(--nanquim)',
                    fontSize: '0.86rem',
                  }}
                />
                {buscaCatalogo && (
                  <button
                    type="button"
                    aria-label="Limpar busca"
                    onClick={() => setBuscaCatalogo('')}
                    style={{
                      position: 'absolute',
                      right: '6px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '0.9rem',
                      color: 'var(--nanquim-sutil)',
                      padding: '2px 6px',
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>

              <select
                value={ordenacaoCatalogo}
                onChange={(e) => setOrdenacaoCatalogo(e.target.value as OrdenacaoCatalogo)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--borda-forte)',
                  backgroundColor: 'var(--cartao)',
                  color: 'var(--nanquim)',
                  fontSize: '0.84rem',
                }}
              >
                <option value="recentes">Mais recentes</option>
                <option value="melhor">Melhor avaliadas</option>
                <option value="mais_avaliadas">Mais avaliadas</option>
              </select>
            </div>
          )}

          {receitas.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '2rem',
                border: '1px dashed var(--borda-forte)',
                borderRadius: '12px',
              }}
            >
              <p style={{ margin: '0 0 1rem 0', color: 'var(--nanquim-suave)' }}>
                Seu catálogo na nuvem ainda está vazio.
              </p>
              <button
                onClick={importarReceitasIniciais}
                disabled={importandoIniciais}
                style={{
                  padding: '10px 18px',
                  borderRadius: '8px',
                  border: '1px solid var(--terracota-borda)',
                  backgroundColor: 'var(--terracota-fundo)',
                  color: 'var(--terracota)',
                  fontWeight: 600,
                  cursor: importandoIniciais ? 'wait' : 'pointer',
                }}
              >
                {importandoIniciais ? 'Importando...' : 'Carregar receitas de exemplo'}
              </button>
            </div>
          ) : receitasFiltradas.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '1.75rem 1rem',
                border: '1px dashed var(--borda-forte)',
                borderRadius: '12px',
              }}
            >
              <p style={{ margin: '0 0 0.75rem 0', color: 'var(--nanquim-suave)', fontSize: '0.9rem' }}>
                Nenhuma receita encontrada
                {abaCatalogo === 'minhas'
                  ? ' em Minhas'
                  : abaCatalogo === 'salvas'
                  ? ' em Salvas'
                  : ''}
                {metodoSelecionado !== 'Todos' ? ` para ${metodoSelecionado}` : ''}
                {buscaCatalogo.trim() ? ` com "${buscaCatalogo.trim()}"` : ''}.
              </p>
              {temFiltroAtivo && (
                <button
                  type="button"
                  onClick={() => {
                    setAbaCatalogo('todas');
                    setMetodoSelecionado('Todos');
                    setBuscaCatalogo('');
                  }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--borda-forte)',
                    backgroundColor: 'var(--cartao)',
                    color: 'var(--nanquim)',
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                  }}
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {receitasFiltradas.map((receita) => {
                const salva = receitasSalvasIds.includes(receita.id);
                const avs = receita.avaliacoes ?? [];
                const media =
                  avs.length > 0
                    ? (avs.reduce((soma, av) => soma + av.nota, 0) / avs.length).toFixed(1)
                    : null;
                const origem = receita.receitaOrigemId
                  ? receitas.find((r) => r.id === receita.receitaOrigemId)
                  : undefined;
                const qtdRemixes = contagemRemixesPorReceita.get(receita.id) ?? 0;

                return (
                  <div
                    key={receita.id}
                    onClick={() => abrirReceita(receita.id)}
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
                      }}
                    >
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

                        {receita.publica === false && (
                          <span
                            style={{
                              fontSize: '0.7rem',
                              backgroundColor: 'var(--papel-escuro)',
                              color: 'var(--nanquim-suave)',
                              padding: '2px 7px',
                              borderRadius: '999px',
                            }}
                          >
                            Privada
                          </span>
                        )}

                        {receita.receitaOrigemId && (
                          <span
                            title={origem ? `Adaptada de ${origem.nome}` : 'Receita adaptada'}
                            style={{
                              fontSize: '0.7rem',
                              backgroundColor: 'transparent',
                              border: '1px solid var(--terracota-borda)',
                              color: 'var(--terracota)',
                              padding: '1px 7px',
                              borderRadius: '999px',
                              fontWeight: 600,
                            }}
                          >
                            ↳ Remix
                          </span>
                        )}

                        {qtdRemixes > 0 && (
                          <span
                            style={{
                              fontSize: '0.7rem',
                              backgroundColor: 'var(--despejo-fundo)',
                              border: '1px solid var(--despejo-borda)',
                              color: 'var(--despejo)',
                              padding: '2px 7px',
                              borderRadius: '999px',
                            }}
                          >
                            {qtdRemixes} {qtdRemixes === 1 ? 'remix' : 'remixes'}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        aria-label={salva ? 'Remover dos salvos' : 'Salvar receita'}
                        title={salva ? 'Salva' : 'Salvar'}
                        onClick={(e) => {
                          e.stopPropagation();
                          alternarReceitaSalva(receita.id);
                        }}
                        style={{
                          flexShrink: 0,
                          background: salva ? 'var(--terracota-fundo)' : 'transparent',
                          border: salva
                            ? '1px solid var(--terracota-borda)'
                            : '1px solid var(--borda)',
                          color: salva ? 'var(--terracota)' : 'var(--nanquim-suave)',
                          borderRadius: '8px',
                          padding: '3px 8px',
                          fontSize: '0.78rem',
                          cursor: 'pointer',
                        }}
                      >
                        {salva ? '★ Salva' : '☆ Salvar'}
                      </button>
                    </div>

                    <h3
                      style={{
                        margin: '0.5rem 0 0.25rem 0',
                        fontFamily: 'var(--fonte-titulo)',
                        fontSize: '1.15rem',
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
                      <strong style={{ color: 'var(--nanquim)' }}>
                        1:{Number((receita.aguaTotalGramas / receita.cafeGramas).toFixed(1))}
                      </strong>
                      {receita.temperaturaC != null && receita.temperaturaC > 0
                        ? ` • ${receita.temperaturaC}°C`
                        : ''}
                      {' '}• {receita.etapas.length} etapas
                    </p>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: '0.5rem',
                        fontSize: '0.78rem',
                        color: 'var(--nanquim-sutil)',
                      }}
                    >
                      <span>por {receita.autor}</span>
                      {media && (
                        <span
                          style={{
                            color: 'var(--terracota)',
                            fontFamily: 'var(--fonte-mono)',
                            fontWeight: 600,
                          }}
                        >
                          ★ {media} ({avs.length})
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default App;