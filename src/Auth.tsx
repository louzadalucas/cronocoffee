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

  const estiloInput = {
    padding: '10px 12px',
    borderRadius: '8px',
    border: '1px solid var(--borda-forte)',
    backgroundColor: 'var(--cartao)',
    color: 'var(--nanquim)',
    fontFamily: 'var(--fonte-texto)',
    fontSize: '0.96rem',
    colorScheme: 'light' as const,
  };

  return (
    <div
      style={{
        maxWidth: '380px',
        margin: '3.25rem auto',
        padding: '0 1.25rem 2rem',
        fontFamily: 'var(--fonte-texto)',
        color: 'var(--nanquim)',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
        <img
          src={`${import.meta.env.BASE_URL}favicon.jpg`}
          alt=""
          className="logo-crono"
          style={{
            width: 56,
            height: 56,
            objectFit: 'contain',
            display: 'block',
            margin: '0 auto 0.6rem',
          }}
        />
        <h1
          style={{
            margin: '0 0 0.35rem 0',
            fontFamily: 'var(--fonte-titulo)',
            fontSize: '1.95rem',
            fontWeight: 600,
            letterSpacing: '-0.02em',
            color: 'var(--nanquim)',
          }}
        >
          CronoCoffee
        </h1>
        <p style={{ margin: 0, color: 'var(--nanquim-suave)', fontSize: '0.92rem' }}>
          {modo === 'entrar'
            ? 'Entre para acessar suas receitas e preparos'
            : 'Crie sua conta na comunidade'}
        </p>
      </div>

      <div
        style={{
          display: 'flex',
          backgroundColor: 'var(--papel-escuro)',
          border: '1px solid var(--borda)',
          padding: '3px',
          borderRadius: '10px',
          gap: '2px',
          marginBottom: '1.35rem',
        }}
      >
        <button
          type="button"
          onClick={() => trocarModo('entrar')}
          style={{
            flex: 1,
            padding: '8px',
            borderRadius: '7px',
            border: 'none',
            cursor: 'pointer',
            fontSize: '0.88rem',
            fontWeight: modo === 'entrar' ? 600 : 500,
            backgroundColor: modo === 'entrar' ? 'var(--cartao)' : 'transparent',
            color: modo === 'entrar' ? 'var(--nanquim)' : 'var(--nanquim-suave)',
            boxShadow: modo === 'entrar' ? '0 1px 2px rgba(29, 26, 22, 0.08)' : 'none',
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
            borderRadius: '7px',
            border: 'none',
            cursor: 'pointer',
            fontSize: '0.88rem',
            fontWeight: modo === 'cadastrar' ? 600 : 500,
            backgroundColor: modo === 'cadastrar' ? 'var(--cartao)' : 'transparent',
            color: modo === 'cadastrar' ? 'var(--nanquim)' : 'var(--nanquim-suave)',
            boxShadow: modo === 'cadastrar' ? '0 1px 2px rgba(29, 26, 22, 0.08)' : 'none',
          }}
        >
          Criar conta
        </button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {modo === 'cadastrar' && (
          <label
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
              fontSize: '0.86rem',
              fontWeight: 500,
              color: 'var(--nanquim-suave)',
            }}
          >
            Nome
            <input
              type="text"
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Como quer ser chamado?"
              style={estiloInput}
            />
          </label>
        )}

        <label
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            fontSize: '0.86rem',
            fontWeight: 500,
            color: 'var(--nanquim-suave)',
          }}
        >
          E-mail
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@exemplo.com"
            style={estiloInput}
          />
        </label>

        <label
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            fontSize: '0.86rem',
            fontWeight: 500,
            color: 'var(--nanquim-suave)',
          }}
        >
          Senha
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mínimo de 6 caracteres"
            style={estiloInput}
          />
        </label>

        {erro && (
          <p
            style={{
              margin: 0,
              color: 'var(--perigo)',
              backgroundColor: 'var(--perigo-fundo)',
              border: '1px solid var(--perigo-borda)',
              padding: '9px 11px',
              borderRadius: '8px',
              fontSize: '0.85rem',
            }}
          >
            {erro}
          </p>
        )}

        {mensagem && (
          <p
            style={{
              margin: 0,
              color: '#255c3c',
              backgroundColor: '#edf5ef',
              border: '1px solid #a5c7b2',
              padding: '9px 11px',
              borderRadius: '8px',
              fontSize: '0.85rem',
            }}
          >
            {mensagem}
          </p>
        )}

        <button
          type="submit"
          disabled={carregando}
          style={{
            marginTop: '4px',
            padding: '11px',
            borderRadius: '8px',
            border: 'none',
            backgroundColor: 'var(--nanquim)',
            color: 'var(--cartao)',
            fontFamily: 'var(--fonte-texto)',
            fontWeight: 600,
            fontSize: '0.96rem',
            cursor: carregando ? 'wait' : 'pointer',
          }}
        >
          {carregando ? 'Aguarde...' : modo === 'entrar' ? 'Entrar' : 'Criar conta'}
        </button>
      </form>
    </div>
  );
}