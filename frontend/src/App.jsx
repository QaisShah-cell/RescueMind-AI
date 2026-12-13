import React, { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary';
import ToastContainer from './components/ToastContainer';
import LandingPage from './pages/LandingPage';
import CommandCenter from './pages/CommandCenter';
import HospitalCommand from './pages/HospitalCommand';
import ManagementAnalytics from './pages/ManagementAnalytics';
import PublicSOS from './pages/PublicSOS';
import InfraAdmin from './pages/InfraAdmin';
import { api, getToken, setToken } from './utils/api';

function getInitialTheme() {
  try {
    const q = new URLSearchParams(window.location.search).get('theme');
    if (q === 'light' || q === 'dark') return q;
    const saved = localStorage.getItem('rm_theme_v1');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* ignore */ }
  return 'dark';
}

export default function App() {
  const [state, setState] = useState(null);
  const [staffSession, setStaffSession] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    try { localStorage.setItem('rm_theme_v1', theme); } catch { /* ignore */ }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const toast = useCallback((msg, kind = 'ok', opts = {}) => {
    const id = Date.now() + Math.random();
    const entry = {
      id,
      msg,
      kind,
      title: opts?.title || '',
      details: opts?.details || [],
    };
    setToasts(prev => [...prev.slice(-4), entry]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5200);
  }, []);

  const refreshAuth = useCallback(async () => {
    const tok = getToken('staff');
    if (!tok) {
      setStaffSession({ authenticated: false });
      return;
    }
    try {
      const me = await api('/api/auth/me', 'GET', null, 'staff');
      if (me?.authenticated && ['admin', 'coordinator'].includes(me.role)) {
        setStaffSession(me);
      } else {
        setToken('staff', '');
        setStaffSession({ authenticated: false });
      }
    } catch {
      setStaffSession({ authenticated: false });
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api('/api/state', 'GET', null, 'staff');
      setState(data);
    } catch {
      /* ignore polling error */
    }
  }, []);

  const syncAll = useCallback(async () => {
    await refreshAuth();
    await refresh();
  }, [refreshAuth, refresh]);

  const act = useCallback(async (url, method = 'POST', body = null, okMsg = '', authMode = 'auto') => {
    try {
      const d = await api(url, method, body, authMode);
      const combinedDetails = [...(d.admissions || []), ...(d.changes || [])];
      if (okMsg) {
        toast(okMsg, 'ok', { details: combinedDetails });
      } else if (combinedDetails.length > 0) {
        toast(combinedDetails[0], d.admissions?.length ? 'info' : 'warn', {
          details: combinedDetails.slice(1),
        });
      }
      await refresh();
      return d;
    } catch (e) {
      toast(e.message, 'err');
      return null;
    }
  }, [refresh, toast]);

  useEffect(() => {
    syncAll();
    const id = setInterval(refresh, 3500);
    const onAuthChanged = () => syncAll();
    window.addEventListener('rm-auth-changed', onAuthChanged);
    return () => {
      clearInterval(id);
      window.removeEventListener('rm-auth-changed', onAuthChanged);
    };
  }, [syncAll, refresh]);

  const sharedProps = { state, staffSession, act, refresh, syncAll, toast, theme, toggleTheme };

  return (
    <BrowserRouter>
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<LandingPage {...sharedProps} />} />
          <Route path="/index.html" element={<Navigate to="/" replace />} />
          <Route path="/coordinator" element={<CommandCenter {...sharedProps} />} />
          <Route path="/coordinator.html" element={<Navigate to="/coordinator" replace />} />
          <Route path="/hospital" element={<HospitalCommand {...sharedProps} />} />
          <Route path="/hospital.html" element={<Navigate to="/hospital" replace />} />
          <Route path="/management" element={<ManagementAnalytics {...sharedProps} />} />
          <Route path="/management.html" element={<Navigate to="/management" replace />} />
          <Route path="/public" element={<PublicSOS {...sharedProps} />} />
          <Route path="/public.html" element={<Navigate to="/public" replace />} />
          <Route path="/admin" element={<InfraAdmin {...sharedProps} />} />
          <Route path="/admin.html" element={<Navigate to="/admin" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ErrorBoundary>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </BrowserRouter>
  );
}
