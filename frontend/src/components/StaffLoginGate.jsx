import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, Lock, LogIn, ArrowLeft, ShieldCheck } from 'lucide-react';
import TopNav from './TopNav';
import TopoBackground from './TopoBackground';
import { api, setToken } from '../utils/api';

export default function StaffLoginGate({
  staffSession,
  portalName = 'Command & Operations',
  onAuthenticated,
  toast,
  theme = 'dark',
  toggleTheme = null,
  children,
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (staffSession?.authenticated && ['admin', 'coordinator'].includes(staffSession.role)) {
    return children;
  }

  const submit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setErr('Enter your staff username and password');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const res = await api('/api/auth/staff/login', 'POST', { username: username.trim(), password }, 'none');
      setToken('staff', res.token);
      toast?.(`Signed in as ${res.user.display_name}`, 'ok');
      await onAuthenticated?.();
    } catch (ex) {
      setErr(ex.message || 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col grid-bg relative">
      <TopoBackground />
      <TopNav subtitle={`${portalName} · Restricted Access`} staffSession={staffSession} theme={theme} toggleTheme={toggleTheme} />
      <main className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rm-surface rm-card-glow rounded-3xl p-7 sm:p-8 space-y-6 rm-modal">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-sky-500/12 border border-sky-500/30 flex items-center justify-center text-sky-600 dark:text-sky-400">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[10.5px] mono uppercase tracking-wider text-sky-600 dark:text-sky-400 font-semibold">Restricted Portal</div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">{portalName}</h1>
              </div>
            </div>
            <ShieldAlert className="w-5 h-5 text-rose-500/80 dark:text-rose-400/75" />
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            This portal is secured for authorized <strong className="text-slate-900 dark:text-slate-200">Rescue 1122 Dispatch Commanders</strong> and <strong className="text-slate-900 dark:text-slate-200">Administrators</strong>. Citizens can report or track incidents in Public SOS.
          </p>

          <form onSubmit={submit} className="space-y-4 text-xs">
            <div>
              <label className="text-slate-700 dark:text-slate-300 font-medium block mb-1.5">Officer / Admin Username</label>
              <input
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="e.g. admin or coordinator"
                autoComplete="username"
                className="w-full rm-input px-3.5 py-2.5"
              />
            </div>

            <div>
              <label className="text-slate-700 dark:text-slate-300 font-medium block mb-1.5">Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Enter staff password"
                autoComplete="current-password"
                className="w-full rm-input px-3.5 py-2.5"
              />
            </div>

            {err && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-rose-700 dark:text-rose-200 text-xs">
                {err}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-sky-50 text-white dark:text-slate-950 font-semibold text-xs transition flex items-center justify-center gap-2 shadow-lg disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              <span>{busy ? 'Verifying Credentials...' : 'Sign In to Operations'}</span>
            </button>
          </form>

          <div className="pt-4 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <Link to="/public" className="text-rose-600 dark:text-rose-300 hover:underline font-medium flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Citizen SOS Portal
            </Link>
            <Link to="/" className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1">
              <ArrowLeft className="w-3 h-3" /> Back Home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
