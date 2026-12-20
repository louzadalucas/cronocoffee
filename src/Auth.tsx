import { useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from './supabase';

function traduzirErro(mensagem: string) {
  if (mensagem.includes('Invalid login credentials')) {
    return 'E-mail ou senha incorretos.';
  }
  if (mensagem.includes('Email not confirmed')) {
    return 'Confirme seu e-mail antes de entrar.';
  }
  if (mensagem.includes('User already registered')) {
    return 'Este e-mail já está cadastrado.';
  }
  if (mensagem.includes('Email address not authorized')) {
    return 'O e-mail embutido do Supabase só envia para endereços da equipe. Desative "Confirm Email" nas configurações de Auth para testar.';
  }
  return mensagem;
}

export function Auth() {
  const [modo, setModo] = useState<'entrar' | 'cadastrar'>('entrar');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setMensagem('');
    setCarregando(true);

    if (modo === 'cadastrar') {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            nome: nome.trim(),
          },
        },
      });

      if (error) {
        setErro(traduzirErro(error.message));
      } else if (!data.session) {
        setMensagem('Conta criada! Verifique seu e-mail para confirmar antes de entrar.');
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setErro(traduzirErro(error.message));
      }
    }

    setCarregando(false);
  }

  function trocarModo(novoModo: 'entrar' | 'cadastrar') {
    setModo(novoModo);
    setErro('');
    setMensagem('');
  }

  return (
    <div style={{ maxWidth: '380px', margin: '3rem auto', padding: '2rem', border: '1px solid #e5e7eb', borderRadius: '12px' }}>
      <h1 style={{ margin: '0 0 0.25rem 0', textAlign: 'center' }}>CronoCoffee</h1>
      <p style={{ margin: '0 0 1.5rem 0', textAlign: 'center', color: '#6b7280', fontSize: '0.9rem' }}>
        {modo === 'entrar' ? 'Entre para acessar suas receitas e preparos' : 'Crie sua conta na comunidade'}
      </p>

      <div style={{ display: 'flex', gap: '8px', marginBottom: '1.25rem' }}>
        <button
          type="button"
          onClick={() => trocarModo('entrar')}
          style={{
            flex: 1,
            padding: '8px',
            borderRadius: '6px',
            cursor: 'pointer',
            border: modo === 'entrar' ? '2px solid #d97706' : '1px solid #d1d5db',
            backgroundColor: modo === 'entrar' ? '#fef3c7' : '#fff',
            fontWeight: modo === 'entrar' ? 'bold' : 'normal',
          }}
        >
          Entrar
        </button>

        <button
          type="button"
          onClick={() => trocarModo('cadastrar')}
          style={{
            flex: 1,
            padding: '8px',
            borderRadius: '6px',
            cursor: 'pointer',
            border: modo === 'cadastrar' ? '2px solid #d97706' : '1px solid #d1d5db',
            backgroundColor: modo === 'cadastrar' ? '#fef3c7' : '#fff',
            fontWeight: modo === 'cadastrar' ? 'bold' : 'normal',
          }}
        >
          Criar conta
        </button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {modo === 'cadastrar' && (
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.9rem' }}>
            Nome
            <input
              type="text"
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Como quer ser chamado?"
              style={{ padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }}
            />
          </label>
        )}

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.9rem' }}>
          E-mail
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@exemplo.com"
            style={{ padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.9rem' }}>
          Senha
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mínimo de 6 caracteres"
            style={{ padding: '10px', borderRadius: '6px', border: '1px solid #d1d5db' }}
          />
        </label>

        {erro && (
          <p style={{ margin: 0, color: '#b91c1c', backgroundColor: '#fef2f2', padding: '8px', borderRadius: '6px', fontSize: '0.85rem' }}>
            {erro}
          </p>
        )}

        {mensagem && (
          <p style={{ margin: 0, color: '#15803d', backgroundColor: '#f0fdf4', padding: '8px', borderRadius: '6px', fontSize: '0.85rem' }}>
            {mensagem}
          </p>
        )}

        <button
          type="submit"
          disabled={carregando}
          style={{
            padding: '10px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: '#d97706',
            color: '#fff',
            fontWeight: 'bold',
            fontSize: '1rem',
            cursor: carregando ? 'wait' : 'pointer',
          }}
        >
          {carregando ? 'Aguarde...' : modo === 'entrar' ? 'Entrar' : 'Criar conta'}
        </button>
      </form>
    </div>
  );
}