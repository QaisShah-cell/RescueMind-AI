import React, { useCallback, useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import {
  Building2,
  MapPin,
  AlertTriangle,
  LogIn,
  LogOut,
  RefreshCw,
  Plus,
  Minus,
  ShieldCheck,
  Activity,
  Ambulance,
} from 'lucide-react';
import TopNav from '../components/TopNav';
import TopoBackground from '../components/TopoBackground';
import AnimatedNumber from '../components/AnimatedNumber';
import { api, getToken, setToken } from '../utils/api';

export default function HospitalCommand({ state, staffSession, refresh, toast, theme = 'dark', toggleTheme = null }) {
  const [directory, setDirectory] = useState([]);
  const [selectedHospName, setSelectedHospName] = useState('');
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [dashboard, setDashboard] = useState(null);
  const [occInput, setOccInput] = useState(0);
  const [totInput, setTotInput] = useState(0);
  const [saving, setSaving] = useState(false);

  const chartElRef = useRef(null);
  const chartRef = useRef(null);

  const loadDirectory = useCallback(async () => {
    try {
      const res = await api('/api/hospitals/directory', 'GET', null, 'none');
      const list = res.hospitals || [];
      setDirectory(list);
      if (list.length && !selectedHospName) setSelectedHospName(list[0].name);
    } catch { /* ignore */ }
  }, [selectedHospName]);

  const loadMyDashboard = useCallback(async () => {
    const tok = getToken('hospital');
    if (!tok) {
      setDashboard(null);
      return;
    }
    try {
      const res = await api('/api/hospital/my-dashboard', 'GET', null, 'hospital');
      setDashboard(res);
      setOccInput(res.hospital.occupied_beds);
      setTotInput(res.hospital.total_beds);
    } catch {
      setToken('hospital', '');
      setDashboard(null);
    }
  }, []);

  useEffect(() => {
    loadDirectory();
    loadMyDashboard();
    const id = setInterval(() => {
      if (getToken('hospital')) loadMyDashboard();
    }, 3000);
    return () => clearInterval(id);
  }, [loadDirectory, loadMyDashboard]);

  useEffect(() => {
    const summary = dashboard?.hospitals_summary;
    if (!chartElRef.current || !summary?.length) return;
    if (chartRef.current) chartRef.current.destroy();
    const isDark = theme === 'dark';
    const tickCol = isDark ? '#94a3b8' : '#475569';
    const gridCol = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.08)';
    chartRef.current = new Chart(chartElRef.current.getContext('2d'), {
      type: 'bar',
      data: {
        labels: summary.map(h => h.name.replace(' Hospital', '').replace(' Teaching', '')),
        datasets: [
          { label: 'Occupied', data: summary.map(h => h.occupied_beds), backgroundColor: '#f43f5e', borderRadius: 5 },
          { label: 'Free', data: summary.map(h => Math.max(0, h.total_beds - h.occupied_beds)), backgroundColor: '#10b981', borderRadius: 5 },
        ],
      },
      options: {
        responsive: true,
        plugins: { legend: { position: 'bottom', labels: { color: tickCol, font: { size: 10 } } } },
        scales: {
          x: { stacked: true, ticks: { color: tickCol, font: { size: 9 } }, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, ticks: { color: tickCol }, grid: { color: gridCol } },
        },
      },
    });
    return () => { if (chartRef.current) chartRef.current.destroy(); };
  }, [dashboard, theme]);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!selectedHospName || !password) return toast('Select hospital and enter officer password', 'err');
    setLoginBusy(true);
    try {
      const res = await api('/api/hospital/login', 'POST', {
        hospital_name: selectedHospName,
        password,
      }, 'none');
      setToken('hospital', res.token);
      setPassword('');
      toast(`Signed in as ${res.hospital.name} Officer`, 'ok');
      await loadMyDashboard();
    } catch (ex) {
      toast(ex.message, 'err');
    } finally {
      setLoginBusy(false);
    }
  };

  const logoutHospital = async () => {
    try { await api('/api/auth/logout', 'POST', null, 'hospital'); } catch { /* ignore */ }
    setToken('hospital', '');
    setDashboard(null);
    toast('Signed out of Hospital Officer Portal', 'info');
  };

  const updateCapacity = async (newOcc, newTotal = null) => {
    if (!dashboard?.hospital) return;
    const h = dashboard.hospital;
    const tot = newTotal !== null ? Math.max(0, Number(newTotal)) : h.total_beds;
    const occ = Math.max(0, Math.min(tot, Number(newOcc)));
    setSaving(true);
    try {
      const res = await api(`/api/hospitals/${h.id}`, 'PUT', {
        name: h.name,
        node_id: h.node_id,
        total_beds: tot,
        occupied_beds: occ,
      }, 'hospital');
      toast(`${h.name}: ${res.free_beds} beds now available — system capacity synced`, 'ok');
      (res.changes || []).forEach(c => toast(c, 'warn'));
      await loadMyDashboard();
      await refresh();
    } catch (ex) {
      toast(ex.message, 'err');
    } finally {
      setSaving(false);
    }
  };

  const hosp = dashboard?.hospital || null;
  const incoming = dashboard?.incoming || [];

  return (
    <div className="min-h-screen flex flex-col grid-bg relative">
      <TopoBackground />
      <TopNav subtitle="Hospital Capacity & Continuous Intake Sync" staffSession={staffSession} onStaffLogout={refresh} theme={theme} toggleTheme={toggleTheme} />

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {!hosp ? (
          <div className="max-w-5xl mx-auto grid lg:grid-cols-12 gap-8 items-center mt-2 lg:mt-8">
            <div className="lg:col-span-6 space-y-6 rm-anim">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
                <Activity className="w-3.5 h-3.5 animate-pulse" />
                <span>Continuous Hospital Capacity Network</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
                Real-time trauma bed sync across <span className="text-emerald-600 dark:text-emerald-400">{directory.length || 24} Lahore hospitals.</span>
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Dedicated portal for hospital admissions officers. Periodic recovered-patient discharge and manual bed updates synchronize ambulance routing across Lahore automatically.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="rm-surface rounded-2xl p-4">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Network Hospitals</div>
                  <div className="text-2xl font-bold mono text-slate-900 dark:text-white mt-1">{directory.length}</div>
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">Active sync terminals</div>
                </div>
                <div className="rm-surface rounded-2xl p-4">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Bed Turnover</div>
                  <div className="text-2xl font-bold mono text-emerald-600 dark:text-emerald-400 mt-1">Auto</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Continuous discharge sync</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 rm-surface rm-specular rm-card-glow rounded-3xl p-7 sm:p-8 space-y-6 rm-modal relative overflow-hidden">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-[10.5px] mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-semibold">Hospital Data Update Portal</div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">Hospital Officer Sign In</h2>
                </div>
              </div>

              <form onSubmit={handleLogin} className="space-y-4 text-xs">
                <div>
                  <label className="text-slate-700 dark:text-slate-300 font-medium block mb-1.5">Hospital Name</label>
                  <select
                    value={selectedHospName}
                    onChange={e => setSelectedHospName(e.target.value)}
                    className="w-full rm-input px-3.5 py-2.5"
                  >
                    {directory.map(h => (
                      <option key={h.id} value={h.name}>
                        {h.name} ({h.location})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-slate-700 dark:text-slate-300 font-medium block mb-1.5">Officer Password</label>
                  <input
                    type="password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="Enter hospital officer password"
                    className="w-full rm-input px-3.5 py-2.5"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loginBusy}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-semibold transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loginBusy ? 'Signing In...' : 'Sign In to My Hospital'}</span>
                </button>
              </form>

              <div className="pt-3 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between text-[11px] text-slate-500">
                <span>{directory.length} major Lahore hospitals online</span>
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400"><ShieldCheck className="w-3.5 h-3.5" /> Per-hospital access lock</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="rm-surface rm-card-glow rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4 border-emerald-500/30 rm-anim">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white">{hosp.name}</h1>
                    <span className="mono text-[10px] uppercase px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Auto-Discharge Turnover ON
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> {hosp.location} · Recovered patients periodically free trauma beds
                  </div>
                </div>
              </div>

              <button
                onClick={logoutHospital}
                className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/[0.05] hover:bg-rose-500/15 border border-slate-200 dark:border-white/[0.09] text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-200 transition flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Switch Hospital / Logout
              </button>
            </div>

            {(() => {
              const free = Math.max(0, hosp.total_beds - hosp.occupied_beds);
              const pct = hosp.total_beds > 0 ? Math.round((hosp.occupied_beds / hosp.total_beds) * 100) : 0;
              const reservedIn = incoming.reduce((a, x) => a + x.reserved, 0);
              return (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="rm-surface rm-surface-hover rounded-2xl p-5 rm-glow-emerald">
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">Beds Available Now</div>
                    <div className="text-3xl font-bold mono text-emerald-600 dark:text-emerald-400 mt-1.5"><AnimatedNumber value={free} /></div>
                    <div className="text-[11px] text-slate-500 mt-1">Ready for trauma intake</div>
                  </div>
                  <div className="rm-surface rm-surface-hover rounded-2xl p-5">
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">Occupied Beds</div>
                    <div className="text-3xl font-bold mono text-slate-900 dark:text-white mt-1.5"><AnimatedNumber value={hosp.occupied_beds} /><span className="text-sm text-slate-400 dark:text-slate-500">/{hosp.total_beds}</span></div>
                    <div className="text-[11px] text-slate-500 mt-1">{pct}% capacity utilized</div>
                  </div>
                  <div className="rm-surface rm-surface-hover rounded-2xl p-5">
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">Incoming Reserved</div>
                    <div className="text-3xl font-bold mono text-amber-600 dark:text-amber-400 mt-1.5"><AnimatedNumber value={reservedIn} /></div>
                    <div className="text-[11px] text-slate-500 mt-1">{incoming.length} active incident(s)</div>
                  </div>
                  <div className="rm-surface rm-surface-hover rounded-2xl p-5">
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">Bed Turnover</div>
                    <div className="text-lg font-bold text-teal-600 dark:text-teal-400 mt-2 flex items-center gap-1.5">
                      <Activity className="w-4 h-4 animate-pulse" /> Every {dashboard?.auto_turnover?.interval_sec || 22}s
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">Auto-discharging mild cases</div>
                  </div>
                </div>
              );
            })()}

            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-5">
                <div className="rm-surface rm-specular rm-card-glow rounded-3xl p-6 space-y-5 rm-anim">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white">Live Bed Capacity Control</h2>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        Recovered patients free beds automatically, and manual updates synchronize across Lahore immediately.
                      </p>
                    </div>
                    {(() => {
                      const pct = hosp.total_beds > 0 ? Math.min(100, Math.round((hosp.occupied_beds / hosp.total_beds) * 100)) : 0;
                      const ringCol = pct > 80 ? '#f43f5e' : pct > 60 ? '#f59e0b' : '#10b981';
                      const r = 24;
                      const c = 2 * Math.PI * r;
                      return (
                        <div className="relative w-16 h-16 flex-shrink-0 flex items-center justify-center">
                          <svg className="w-16 h-16 -rotate-90" viewBox="0 0 60 60">
                            <circle cx="30" cy="30" r={r} fill="none" stroke="currentColor" className="text-slate-200 dark:text-white/[0.08]" strokeWidth="5" />
                            <circle
                              cx="30"
                              cy="30"
                              r={r}
                              fill="none"
                              stroke={ringCol}
                              strokeWidth="5"
                              strokeLinecap="round"
                              strokeDasharray={c}
                              strokeDashoffset={c - (c * pct) / 100}
                              className="transition-all duration-700"
                            />
                          </svg>
                          <div className="absolute inset-0 flex flex-col items-center justify-center">
                            <span className="mono text-[11px] font-bold text-slate-900 dark:text-white leading-none">{pct}%</span>
                            <span className="text-[8px] text-slate-500 uppercase mt-0.5">occ</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Interactive Occupancy Slider */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/[0.06] p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-700 dark:text-slate-300">Quick Occupancy Adjuster</span>
                      <span className="mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {Math.max(0, totInput - occInput)} free of {totInput}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max={Math.max(1, totInput)}
                      value={occInput}
                      onChange={e => setOccInput(Number(e.target.value))}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>

                  <div className="grid sm:grid-cols-3 gap-3">
                    <button
                      disabled={saving || hosp.occupied_beds <= 0}
                      onClick={() => updateCapacity(hosp.occupied_beds - 1)}
                      className="p-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs font-semibold transition flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                      <Plus className="w-4 h-4" /> Free 1 Bed (Discharge)
                    </button>
                    <button
                      disabled={saving || hosp.occupied_beds <= 0}
                      onClick={() => updateCapacity(hosp.occupied_beds - 5)}
                      className="p-3.5 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/35 text-teal-800 dark:text-teal-200 text-xs font-semibold transition flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                      <Plus className="w-4 h-4" /> Free 5 Beds (Batch)
                    </button>
                    <button
                      disabled={saving || hosp.occupied_beds >= hosp.total_beds}
                      onClick={() => updateCapacity(hosp.occupied_beds + 1)}
                      className="p-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-800 dark:text-rose-200 text-xs font-semibold transition flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                      <Minus className="w-4 h-4" /> Admit 1 Walk-in
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-3 gap-3 pt-3 border-t border-slate-200 dark:border-white/[0.07] items-end text-xs">
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Occupied Beds</label>
                      <input
                        type="number"
                        min="0"
                        max={totInput}
                        value={occInput}
                        onChange={e => setOccInput(Number(e.target.value))}
                        className="w-full rm-input px-3 py-2 mono"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Total Licensed Beds</label>
                      <input
                        type="number"
                        min="1"
                        value={totInput}
                        onChange={e => setTotInput(Number(e.target.value))}
                        className="w-full rm-input px-3 py-2 mono"
                      />
                    </div>
                    <button
                      disabled={saving}
                      onClick={() => updateCapacity(occInput, totInput)}
                      className="py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-white hover:opacity-90 text-white dark:text-slate-950 font-semibold transition"
                    >
                      Save &amp; Sync Now
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-3 pt-2">
                    {['Emergency Trauma', 'ICU / Critical', 'General Ward'].map((ward, i) => {
                      const wTotal = Math.round(hosp.total_beds * [0.15, 0.2, 0.65][i]);
                      const wOcc = Math.min(wTotal, Math.round(hosp.occupied_beds * [0.18, 0.22, 0.6][i]));
                      const wPct = wTotal > 0 ? Math.round((wOcc / wTotal) * 100) : 0;
                      return (
                        <div key={ward} className="bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/[0.06] rounded-xl p-3 text-xs">
                          <div className="text-slate-500 dark:text-slate-400 text-[11px]">{ward}</div>
                          <div className="text-slate-900 dark:text-white font-semibold mono mt-1">{Math.max(0, wTotal - wOcc)}/{wTotal} free</div>
                          <div className="w-full bg-slate-200 dark:bg-white/[0.06] rounded-full h-1.5 mt-2 overflow-hidden">
                            <div className={`h-1.5 rounded-full rm-progress-bar ${wPct > 80 ? 'bg-rose-500' : wPct > 60 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${wPct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rm-surface rounded-3xl p-6 space-y-3 rm-anim">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <Ambulance className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Incoming Casualties to {hosp.name}
                    </h3>
                    <span className="mono text-xs text-slate-500 dark:text-slate-400">{incoming.length} dispatch(es)</span>
                  </div>

                  {!incoming.length ? (
                    <div className="text-xs text-slate-500 py-5 text-center bg-slate-50 dark:bg-white/[0.02] rounded-xl border border-slate-200 dark:border-white/[0.05]">
                      No ambulances currently routed to {hosp.name}.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {incoming.map(item => (
                        <div key={item.incident.id} className="bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.09] relative overflow-hidden rounded-2xl p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
                          <div className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r bg-amber-400" />
                          <div className="pl-2">
                            <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                              <span>{item.incident.incident_type} at {item.incident.location}</span>
                              {item.incident.tracking_id && <span className="mono text-[10px] px-2 py-0.5 rounded bg-slate-200/80 dark:bg-white/[0.07] border border-slate-300 dark:border-white/[0.08] text-slate-800 dark:text-slate-200">{item.incident.tracking_id}</span>}
                            </div>
                            <div className="text-slate-600 dark:text-slate-400 mt-1">Route: {item.route_names.join(' → ')}</div>
                          </div>
                          <div className="text-right">
                            <div className="mono font-bold text-emerald-700 dark:text-emerald-300">{item.reserved} beds reserved</div>
                            <div className="mono text-[11px] text-amber-700 dark:text-amber-300">Transport ETA: {item.to_hospital_eta} min</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 space-y-5">
                <div className="rm-surface rounded-3xl p-5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
                    Lahore Major Hospitals Capacity ({dashboard?.hospitals_summary?.length || 24})
                  </h3>
                  <canvas ref={chartElRef} height="220" />
                </div>

                <div className="rm-surface rounded-3xl p-5 space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Live Turnover &amp; Sync Feed</h3>
                  <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
                    {dashboard?.recent_logs?.length ? dashboard.recent_logs.map(l => {
                      const isBedFreed = (l.message || '').includes('[Bed Turnover]') || (l.message || '').includes('discharged');
                      return (
                        <div key={l.id} className={`border rounded-xl px-3 py-2 ${isBedFreed ? 'bg-teal-500/[0.07] border-teal-500/25' : 'bg-slate-50 dark:bg-white/[0.025] border-slate-200 dark:border-white/[0.05]'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className={`mono text-[10px] ${isBedFreed ? 'text-teal-600 dark:text-teal-300 font-semibold' : 'text-sky-700 dark:text-sky-400'}`}>
                              {isBedFreed ? 'BED FREED' : 'NETWORK SYNC'}
                            </span>
                            <span className="mono text-[10px] text-slate-500">{l.created_at}</span>
                          </div>
                          <div className="text-slate-700 dark:text-slate-300 mt-0.5">{l.message}</div>
                        </div>
                      );
                    }) : <div className="text-slate-500 text-center py-4">No recent capacity shifts logged</div>}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
