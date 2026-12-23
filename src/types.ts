export interface Etapa {
  id: number;
  titulo: string;
  instrucao: string;
  duracaoSegundos: number;
  aguaGramas?: number;
  tempoDespejoSegundos?: number;
  ehBypass?: boolean;
}

export type PerfilExtracao = 'acido' | 'equilibrado' | 'amargo';

// Mantido compatível com o Avaliacoes.tsx atual e com o Supabase
export interface Avaliacao {
  id: string | number;
  autor: string;
  usuarioId?: string;
  nota: number; // 1 a 5 estrelas
  perfilExtracao?: PerfilExtracao;
  grao?: string;
  torra?: string;
  moedorUsado?: string;
  comentario: string;
  data: string; // Ex: "18/12/2026"
}

export const METODOS_CAFE = [
  'V60',
  'Melitta',
  'UFO Dripper',
  'Kalita Wave',
  'Chemex',
  'Hario Switch',
  'Origami',
  'Clever Dripper',
  'AeroPress',
  'Prensa Francesa',
  'Moka (Italiana)',
] as const;

export type MetodoCafe = (typeof METODOS_CAFE)[number];

export interface Receita {
  id: string;
  autorId?: string;
  receitaOrigemId?: string | null;
  nome: string;
  autor: string;
  metodo: MetodoCafe;
  cafeGramas: number;
  aguaTotalGramas: number;
  temperaturaC: number | null;
  moagem: string;
  etapas: Etapa[];
  publica?: boolean;
  criadaEm?: string;
  avaliacoes?: Avaliacao[];
}

export interface PerfilUsuario {
  id: string;
  nome: string;
  username: string | null;
  metodoFavorito: string | null;
  moedorPadrao: string | null;
}

export interface EstatisticasUsuario {
  totalPreparos: number;
  totalAvaliacoes: number;
}

export interface RegistroPreparo {
  id: string;
  receitaId: string | null;
  cafeGramas: number;
  aguaTotalGramas: number;
  usouBypass: boolean;
  aguaBypassGramas: number;
  grao: string | null;
  moedorUsado: string | null;
  concluidoComTimer: boolean;
  realizadoEm: string;
}

export interface DadosPreparo {
  receitaId: string;
  cafeGramas: number;
  aguaTotalGramas: number;
  usouBypass: boolean;
  aguaBypassGramas: number;
}