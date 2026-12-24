'use client';
import { useState } from 'react';
import { ToastProvider, call, useBusy } from './ui';

function Form({ mode }: { mode: 'login' | 'setup' }) {
  const [busy, run] = useBusy();
  const [v, setV] = useState({ name: '', login: '', password: '' });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="center">
      <form className="card col" onSubmit={(e) => { e.preventDefault(); void run(async () => { await call('/api/auth', { action: mode, ...v }); location.href = '/admin'; }); }}>
        <img src="/logo.png" alt="訪問看護ステーション 花みずきプラス" style={{ width: 210, margin: '0 auto 6px' }} />
        <h1 style={{ fontSize: 22, textAlign: 'center' }}>{mode === 'setup' ? '最初の管理者を登録' : '管理者の入り口'}</h1>
        {mode === 'setup' && <p className="mut">シフトを作る方のお名前と、ログインに使うIDとパスワードを決めてください。</p>}
        {mode === 'setup' && <label className="f">お名前<input type="text" autoComplete="name" required value={v.name} onChange={set('name')} /></label>}
        <label className="f">ログインID<input type="text" autoComplete="username" autoCapitalize="none" required value={v.login} onChange={set('login')} /></label>
        <label className="f">パスワード{mode === 'setup' ? '（8文字以上）' : ''}<input type="password" autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} minLength={mode === 'setup' ? 8 : undefined} required value={v.password} onChange={set('password')} /></label>
        <button className="btn big" disabled={busy}>{mode === 'setup' ? '登録して始める' : 'ログイン'}</button>
        {mode === 'login' && <p className="mut">従業員の方は、グループLINEのリンクから開いてください。ログインはいりません。</p>}
      </form>
    </div>
  );
}

export const AuthForm = ({ mode }: { mode: 'login' | 'setup' }) => <ToastProvider><Form mode={mode} /></ToastProvider>;
