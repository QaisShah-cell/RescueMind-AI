import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShieldAlert, Lock, LogOut, UserCheck, Sun, Moon } from 'lucide-react';
import { api, setToken } from '../utils/api';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', restricted: false },
  { to: '/public', label: 'Public SOS', restricted: false },
  { to: '/hospital', label: 'Hospitals', restricted: false },
  { to: '/coordinator', label: 'Command', restricted: true },
  { to: '/management', label: 'Analytics', restricted: true },
  { to: '/admin', label: 'Admin', restricted: true },
];

export default function TopNav({ subtitle = '', staffSession = null, onStaffLogout = null, theme = 'dark', toggleTheme = null }) {
  const { pathname } = useLocation();
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString('en-PK', { hour12: false }));

  useEffect(() => {
    const id = setInterval(() => setClock(new Date().toLocaleTimeString('en-PK', { hour12: false })), 1000);
    return () => clearInterval(id);
  }, []);

  const isStaff = Boolean(staffSession?.authenticated && ['admin', 'coordinator'].includes(staffSession.role));

  const logoutStaff = async () => {
    try { await api('/api/auth/logout', 'POST', null, 'staff'); } catch { /* ignore */ }
    setToken('staff', '');
    onStaffLogout?.();
  };

  return (
    <header className="border-b border-slate-200/80 dark:border-white/[0.07] bg-white/85 dark:bg-[#05070c]/80 backdrop-blur-xl sticky top-0 z-50 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <Link to="/" className="flex items-center gap-2.5 flex-shrink-0 group">
          <div className="relative w-8 h-8 rounded-xl bg-rose-500/12 dark:bg-gradient-to-br dark:from-rose-500/25 dark:to-sky-500/15 border border-rose-500/30 flex items-center justify-center text-rose-600 dark:text-rose-400 group-hover:scale-105 transition-transform">
            <ShieldAlert className="w-4 h-4" />
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#05070c]" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-tight text-slate-900 dark:text-white">
              RescueMind <span className="text-sky-600 dark:text-sky-400 font-semibold">AI</span>
            </div>
            {subtitle && <div className="text-[10px] text-slate-500 dark:text-slate-400 hidden sm:block leading-none mt-0.5">{subtitle}</div>}
          </div>
        </Link>

        <nav className="hidden md:flex items-center gap-0.5 bg-slate-100/90 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.07] rounded-full p-1">
          {NAV_ITEMS.map(item => {
            const active = pathname === item.to;
            const locked = item.restricted && !isStaff;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`px-3.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-all flex items-center gap-1.5 ${
                  active
                    ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-sm border border-slate-200 dark:border-white/[0.14]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white/60 dark:hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <span>{item.label}</span>
                {locked && <Lock className="w-2.5 h-2.5 text-slate-400 dark:text-slate-500" />}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 flex-shrink-0">
          {isStaff && (
            <div className="hidden lg:flex items-center gap-1.5 bg-sky-500/10 border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] px-2.5 py-1 rounded-full">
              <UserCheck className="w-3 h-3" />
              <span className="font-medium truncate max-w-[110px]">{staffSession.display_name}</span>
              <button onClick={logoutStaff} className="ml-1 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 transition" title="Sign Out Staff">
                <LogOut className="w-3 h-3" />
              </button>
            </div>
          )}

          {toggleTheme && (
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-200 dark:border-white/[0.09] bg-slate-100/80 dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/[0.09] text-xs font-medium transition"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-700" />}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          )}

          <div className="hidden sm:flex items-center gap-2 text-xs mono text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.08] px-3 py-1 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>{clock}</span>
          </div>
        </div>
      </div>

      <div className="md:hidden border-t border-slate-200/70 dark:border-white/[0.05] px-4 py-1.5 flex items-center gap-1 overflow-x-auto">
        {NAV_ITEMS.map(item => {
          const active = pathname === item.to;
          const locked = item.restricted && !isStaff;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition flex items-center gap-1 ${
                active
                  ? 'bg-slate-900 dark:bg-white/12 text-white border border-slate-900 dark:border-white/15'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{item.label}</span>
              {locked && <Lock className="w-2.5 h-2.5 opacity-60" />}
            </Link>
          );
        })}
      </div>
    </header>
  );
}
