import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, MapPin, Phone, KeyRound, ArrowUpDown } from 'lucide-react';
import TopNav from '../components/TopNav';
import TopoBackground from '../components/TopoBackground';
import StaffLoginGate from '../components/StaffLoginGate';
import ConfirmDialog from '../components/ConfirmDialog';
import { SKILLS, api } from '../utils/api';

const safeStr = v => String(v || '');

export default function InfraAdmin({ state, staffSession, act, refresh, syncAll, toast, theme = 'dark', toggleTheme = null }) {
  // reset, deleting, registering hospitals and hospital passwords are admin-only on the server too
  const isAdmin = staffSession?.role === 'admin';
  const [tab, setTab] = useState('teams');
  const [teamSort, setTeamSort] = useState('dispatched');
  const [hospSort, setHospSort] = useState('free_desc');
  const [roadSort, setRoadSort] = useState('blocked');

  const [tName, setTName] = useState('');
  const [tStation, setTStation] = useState('');
  const [tLead, setTLead] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [tNode, setTNode] = useState('');
  const [tSkills, setTSkills] = useState([]);

  const [hName, setHName] = useState('');
  const [hNode, setHNode] = useState('');
  const [hTotal, setHTotal] = useState(80);
  const [hOcc, setHOcc] = useState(20);
  const [hPwd, setHPwd] = useState('');
  const [occDraft, setOccDraft] = useState({});
  const [pwdDraft, setPwdDraft] = useState({});
  const [hospCreds, setHospCreds] = useState([]);
  const [confirmState, setConfirmState] = useState(null);

  const loadCreds = useCallback(async () => {
    if (!staffSession?.authenticated || staffSession?.role !== 'admin') return;
    try {
      // passwords are stored hashed: the admin can set a new one, but never read the old one
      const res = await api('/api/admin/hospital-credentials', 'GET', null, 'staff');
      setHospCreds(res.hospitals || []);
    } catch { /* ignore */ }
  }, [staffSession]);

  useEffect(() => {
    loadCreds();
  }, [loadCreds, state]);

  useEffect(() => {
    if (!state) return;
    if (!tNode && state.nodes?.length) setTNode(String(state.nodes[0].id));
    if (!hNode && state.nodes?.length) setHNode(String(state.nodes[0].id));
    const next = {};
    (state.hospitals || []).forEach(h => { next[h.id] = h.occupied_beds; });
    setOccDraft(next);
  }, [state, tNode, hNode]);

  const toggleSkill = (s) => {
    setTSkills(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
  };

  const addTeam = async () => {
    if (!tName.trim()) return toast('Enter a unit name', 'err');
    if (!tSkills.length) return toast('Select at least one capability', 'err');
    await act('/api/teams', 'POST', { name: tName.trim(), station_name: tStation.trim(), lead_name: tLead.trim(), lead_phone: tPhone.trim(), skills: tSkills, node_id: Number(tNode) }, 'Unit added', 'staff');
    setTName(''); setTStation(''); setTLead(''); setTPhone(''); setTSkills([]);
  };

  const addHospital = async () => {
    if (!hName.trim()) return toast('Enter a hospital name', 'err');
    await act('/api/hospitals', 'POST', {
      name: hName.trim(),
      node_id: Number(hNode),
      total_beds: Number(hTotal),
      occupied_beds: Number(hOcc),
      officer_password: hPwd.trim() || undefined,
    }, 'Hospital registered', 'staff');
    setHName(''); setHPwd('');
    await loadCreds();
  };

  const loadDemo = async () => {
    try {
      const res = await api('/api/demo/load', 'POST', null, 'staff');
      toast(res.added ? `Loaded ${res.added} demo reports` : 'Demo incidents are already active', res.added ? 'ok' : 'info');
      await refresh();
    } catch (e) { toast(e.message, 'err'); }
  };

  const teams = useMemo(() => {
    return [...(state?.teams || [])].sort((a, b) => {
      if (teamSort === 'dispatched') {
        const s = t => (t.assignment_status === 'dispatched' ? 0 : t.available ? 1 : 2);
        return s(a) - s(b) || safeStr(a.name || a.station_name).localeCompare(safeStr(b.name || b.station_name));
      }
      if (teamSort === 'ready') return Number(b.available) - Number(a.available) || safeStr(a.name || a.station_name).localeCompare(safeStr(b.name || b.station_name));
      return safeStr(a.name || a.station_name).localeCompare(safeStr(b.name || b.station_name));
    });
  }, [state, teamSort]);

  const hospitals = useMemo(() => {
    const raw = hospCreds.length ? hospCreds : (state?.hospitals || []);
    return [...raw].sort((a, b) => {
      if (hospSort === 'occ_desc') return (b.occupied_beds / Math.max(1, b.total_beds)) - (a.occupied_beds / Math.max(1, a.total_beds));
      if (hospSort === 'name') return safeStr(a.name).localeCompare(safeStr(b.name));
      return (b.total_beds - b.occupied_beds) - (a.total_beds - a.occupied_beds);
    });
  }, [hospCreds, state, hospSort]);

  const roads = useMemo(() => {
    return [...(state?.roads || [])].sort((a, b) => {
      if (roadSort === 'traffic') return b.traffic - a.traffic;
      if (roadSort === 'name') return safeStr(a.name).localeCompare(safeStr(b.name));
      return Number(b.blocked) - Number(a.blocked) || b.traffic - a.traffic;
    });
  }, [state, roadSort]);

  const nodes = state?.nodes || [];
  const reports = state?.reports || [];

  return (
    <StaffLoginGate staffSession={staffSession} portalName="Infrastructure Admin" onAuthenticated={syncAll} toast={toast} theme={theme} toggleTheme={toggleTheme}>
      <div className="min-h-screen flex flex-col grid-bg relative">
        <TopoBackground />
        <TopNav subtitle="Infrastructure Administration & Officer Credentials" staffSession={staffSession} onStaffLogout={syncAll} theme={theme} toggleTheme={toggleTheme} />

        <div className="relative z-10 border-b border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#080b13]/90 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1 bg-slate-100 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.07] rounded-full p-1">
              {[['teams', 'Stations & Fleet'], ['hospitals', 'Major Hospitals & Passwords'], ['roads', 'Road Network'], ['system', 'System & Nodes']].map(([k, lbl]) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={`text-xs px-3.5 py-1.5 rounded-full font-medium transition ${
                    tab === k ? 'bg-white dark:bg-white/12 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={loadDemo} className="text-xs px-3 py-1.5 bg-slate-100 dark:bg-white/[0.05] hover:bg-slate-200 dark:hover:bg-white/[0.1] border border-slate-200 dark:border-white/[0.08] text-slate-800 dark:text-slate-200 rounded-lg font-medium transition">Load Demo</button>
              {isAdmin && (
                <button
                  onClick={() => setConfirmState({
                    title: 'Factory Reset System?',
                    message: `This deletes submitted reports and restores default ${teams.length} stations, ${hospitals.length} hospitals, and ${roads.length} corridors.`,
                    confirmText: 'Factory Reset',
                    onConfirm: () => act('/api/reset', 'POST', null, 'System reset', 'staff'),
                  })}
                  className="text-xs px-3 py-1.5 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-lg font-medium transition"
                >
                  Factory Reset
                </button>
              )}
            </div>
          </div>
        </div>

        <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-7">
          {tab === 'teams' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Real Lahore Rescue 1122 Stations &amp; Fleet</h2>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                    <ArrowUpDown className="w-3.5 h-3.5" />
                    <select value={teamSort} onChange={e => setTeamSort(e.target.value)} className="rm-input px-2.5 py-1 text-xs">
                      <option value="dispatched">Sort: Dispatched First</option>
                      <option value="ready">Ready First</option>
                      <option value="name">Name (A-Z)</option>
                    </select>
                  </div>
                  <span className="bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 px-3 py-1 rounded-full font-medium">
                    {teams.filter(t => t.available).length} Ready
                  </span>
                  <span className="bg-slate-200/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-400 px-3 py-1 rounded-full font-medium">
                    {teams.filter(t => !t.available).length} Offline
                  </span>
                </div>
              </div>
              <div className="grid lg:grid-cols-3 gap-6 items-start">
                <div className="lg:col-span-2 grid sm:grid-cols-2 gap-4">
                  {teams.map((t, idx) => (
                    <div key={t.id} className={`rm-surface rm-surface-hover rm-card-glow rounded-2xl p-5 flex flex-col justify-between gap-3 rm-anim stagger-${Math.min(6, idx + 1)}`}>
                      <div>
                        <div className="flex justify-between items-start gap-2">
                          <h3 className="font-semibold text-sm text-slate-900 dark:text-white">{t.name}</h3>
                          <span className={`mono text-[10px] uppercase px-2 py-0.5 rounded-full ${
                            t.assignment_status === 'dispatched' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : t.available ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          }`}>
                            {t.assignment_status === 'dispatched' ? `Dispatched (#${t.assigned_incident_id})` : t.available ? 'Ready' : 'Busy'}
                          </span>
                        </div>
                        <div className="text-xs text-sky-700 dark:text-sky-400 mt-1">{t.station_name}</div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 flex items-center gap-1"><MapPin className="w-3 h-3" /> {t.location}</div>
                        <div className="text-xs text-slate-700 dark:text-slate-300 mt-1 flex items-center gap-1"><Phone className="w-3 h-3 text-slate-400" /> {t.lead_name} · <span className="mono">{t.lead_phone}</span></div>
                        <div className="flex gap-1.5 flex-wrap mt-3">
                          {(t.skills || '').split(',').filter(Boolean).map(s => (
                            <span key={s} className="text-[11px] bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded-md capitalize">{s.trim()}</span>
                          ))}
                        </div>
                      </div>
                      <div className="flex gap-2 items-center pt-3 border-t border-slate-200 dark:border-white/[0.06]">
                        <button onClick={() => act(`/api/teams/${t.id}/toggle`, 'POST', null, '', 'staff')} className="text-xs px-3 py-1.5 bg-slate-100 dark:bg-white/[0.05] hover:bg-slate-200 dark:hover:bg-white/[0.1] text-slate-800 dark:text-slate-200 rounded-lg font-medium">
                          {t.available ? 'Mark Busy' : 'Mark Ready'}
                        </button>
                        {isAdmin && (
                          <button
                            onClick={() => setConfirmState({
                              title: `Remove ${t.name}?`,
                              message: 'This permanently removes this rescue unit from active fleet dispatch.',
                              confirmText: 'Remove Unit',
                              onConfirm: () => act(`/api/teams/${t.id}`, 'DELETE', null, 'Removed', 'staff'),
                            })}
                            className="ml-auto text-xs px-3 py-1.5 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rm-surface rounded-3xl p-5 space-y-3.5">
                  <h3 className="font-semibold text-sm text-slate-900 dark:text-white">Deploy New Unit &amp; Station</h3>
                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Unit Name</label>
                      <input value={tName} onChange={e => setTName(e.target.value)} className="w-full rm-input px-3 py-2" placeholder="e.g. Fire Brigade Unit 3" />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Station Name</label>
                      <input value={tStation} onChange={e => setTStation(e.target.value)} className="w-full rm-input px-3 py-2" placeholder="e.g. Gulberg Rescue Station" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-slate-600 dark:text-slate-400 block mb-1">Lead Name</label>
                        <input value={tLead} onChange={e => setTLead(e.target.value)} className="w-full rm-input px-3 py-2" placeholder="Capt. Ali" />
                      </div>
                      <div>
                        <label className="text-slate-600 dark:text-slate-400 block mb-1">Lead Phone</label>
                        <input value={tPhone} onChange={e => setTPhone(e.target.value)} className="w-full rm-input px-3 py-2 mono" placeholder="+92 300..." />
                      </div>
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Base Location</label>
                      <select value={tNode} onChange={e => setTNode(e.target.value)} className="w-full rm-input px-3 py-2">
                        {nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Capabilities</label>
                      <div className="grid grid-cols-2 gap-2">
                        {SKILLS.map(s => (
                          <label key={s} className="flex items-center gap-2 bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] rounded-xl p-2 cursor-pointer text-slate-800 dark:text-slate-200 capitalize">
                            <input type="checkbox" checked={tSkills.includes(s)} onChange={() => toggleSkill(s)} className="accent-sky-500" /> {s}
                          </label>
                        ))}
                      </div>
                    </div>
                    <button onClick={addTeam} className="w-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 py-2.5 rounded-xl font-semibold transition">Add Rescue Unit</button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'hospitals' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">Major Lahore Hospitals &amp; Officer Access</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Manage bed counts and simple passwords given to each hospital officer for the Hospital Portal.</p>
                </div>
                <div className="flex items-center gap-3 text-xs mono text-slate-600 dark:text-slate-400">
                  <select value={hospSort} onChange={e => setHospSort(e.target.value)} className="rm-input px-2.5 py-1 text-xs font-sans">
                    <option value="free_desc">Sort: Most Free Beds</option>
                    <option value="occ_desc">Highest Occupancy %</option>
                    <option value="name">Name (A-Z)</option>
                  </select>
                  <span>{hospitals.length} hospitals · {hospitals.reduce((a, h) => a + Math.max(0, h.total_beds - h.occupied_beds), 0)} beds free</span>
                </div>
              </div>
              <div className="grid lg:grid-cols-3 gap-6 items-start">
                <div className="lg:col-span-2 space-y-3">
                  {hospitals.map((h, idx) => {
                    const pct = Math.round(h.occupied_beds / h.total_beds * 100) || 0;
                    const freeB = h.total_beds - h.occupied_beds;
                    return (
                      <div key={h.id} className={`rm-surface rm-surface-hover rounded-2xl p-5 rm-anim stagger-${Math.min(6, idx + 1)}`}>
                        <div className="flex justify-between items-start mb-3">
                          <div className="flex items-center gap-2.5">
                            <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <div>
                              <h3 className="font-semibold text-sm text-slate-900 dark:text-white">{h.name}</h3>
                              <div className="text-xs text-slate-600 dark:text-slate-400">{h.location}</div>
                            </div>
                          </div>
                          <span className={`mono text-xs px-2.5 py-0.5 rounded-full font-semibold ${freeB > 10 ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : freeB > 0 ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'}`}>
                            {freeB > 0 ? `${freeB} free` : 'FULL'}
                          </span>
                        </div>
                        <div className="mb-3">
                          <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1"><span>{h.occupied_beds} occupied / {h.total_beds} total</span><span className="mono">{pct}%</span></div>
                          <div className="w-full bg-slate-200 dark:bg-white/[0.06] rounded-full h-1.5 overflow-hidden"><div className={`h-1.5 rounded-full transition-all duration-500 ${pct > 80 ? 'bg-rose-500' : pct > 60 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                        </div>
                        <div className="flex gap-2.5 items-center text-xs flex-wrap pt-2.5 border-t border-slate-200 dark:border-white/[0.06]">
                          <label className="text-slate-600 dark:text-slate-400">Occupied:</label>
                          <input type="number" min="0" max={h.total_beds} value={occDraft[h.id] ?? h.occupied_beds} onChange={e => setOccDraft({ ...occDraft, [h.id]: Number(e.target.value) })} className="rm-input px-2.5 py-1 w-20 mono" />
                          <span className="text-slate-500 mono">/ {h.total_beds}</span>

                          {isAdmin && (
                            <>
                              <label className="text-slate-600 dark:text-slate-400 flex items-center gap-1 ml-2"><KeyRound className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> New Officer Pwd:</label>
                              <input
                                type="password"
                                autoComplete="new-password"
                                value={pwdDraft[h.id] ?? ''}
                                placeholder="unchanged"
                                onChange={e => setPwdDraft({ ...pwdDraft, [h.id]: e.target.value })}
                                className="rm-input px-2.5 py-1 w-28 mono text-emerald-700 dark:text-emerald-300"
                              />
                            </>
                          )}

                          <button
                            onClick={async () => {
                              await act(`/api/hospitals/${h.id}`, 'PUT', {
                                name: h.name,
                                node_id: h.node_id,
                                total_beds: h.total_beds,
                                occupied_beds: Number(occDraft[h.id] ?? h.occupied_beds),
                                officer_password: (pwdDraft[h.id] || '').trim() || undefined,
                              }, 'Hospital updated', 'staff');
                              setPwdDraft(d => ({ ...d, [h.id]: '' }));
                              await loadCreds();
                            }}
                            className="ml-auto px-3 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 rounded-lg font-semibold"
                          >
                            Save
                          </button>
                          {isAdmin && (
                            <button
                              onClick={() => setConfirmState({
                                title: `Remove ${h.name}?`,
                                message: 'This removes the hospital from city-wide bed tracking and routing.',
                                confirmText: 'Remove Hospital',
                                onConfirm: () => act(`/api/hospitals/${h.id}`, 'DELETE', null, 'Removed', 'staff'),
                              })}
                              className="px-3 py-1.5 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="rm-surface rounded-3xl p-5 space-y-3.5">
                  <h3 className="font-semibold text-sm text-slate-900 dark:text-white">Register Major Hospital</h3>
                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Hospital Name</label>
                      <input value={hName} onChange={e => setHName(e.target.value)} className="w-full rm-input px-3 py-2" placeholder="e.g. Bahria International Hospital" />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Location</label>
                      <select value={hNode} onChange={e => setHNode(e.target.value)} className="w-full rm-input px-3 py-2">
                        {nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-slate-600 dark:text-slate-400 block mb-1">Total Beds</label>
                        <input type="number" min="0" value={hTotal} onChange={e => setHTotal(e.target.value)} className="w-full rm-input px-3 py-2 mono" />
                      </div>
                      <div>
                        <label className="text-slate-600 dark:text-slate-400 block mb-1">Occupied Beds</label>
                        <input type="number" min="0" value={hOcc} onChange={e => setHOcc(e.target.value)} className="w-full rm-input px-3 py-2 mono" />
                      </div>
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1">Officer Password</label>
                      <input type="password" autoComplete="new-password" value={hPwd} onChange={e => setHPwd(e.target.value)} className="w-full rm-input px-3 py-2 mono" placeholder="at least 6 characters" />
                    </div>
                    {isAdmin ? (
                      <button onClick={addHospital} className="w-full bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 rounded-xl font-semibold transition">Register Hospital</button>
                    ) : (
                      <p className="text-center text-slate-500 dark:text-slate-400 py-2">Only the administrator can register hospitals.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'roads' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Road Network &amp; Traffic Control</h2>
                <div className="flex items-center gap-2">
                  <select value={roadSort} onChange={e => setRoadSort(e.target.value)} className="rm-input px-3 py-1.5 text-xs">
                    <option value="blocked">Sort: Blocked First</option>
                    <option value="traffic">Traffic Level</option>
                    <option value="name">Name (A-Z)</option>
                  </select>
                  <button onClick={() => act('/api/roads/block-random', 'POST', {}, '', 'staff')} className="text-xs px-4 py-2 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-xl font-semibold transition">Simulate Safe Blockage</button>
                </div>
              </div>
              <div className="grid lg:grid-cols-3 gap-6 items-start">
                <div className="lg:col-span-2 space-y-4">
                  <div className="rm-surface rounded-3xl overflow-hidden overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-[11px] mono text-slate-500 uppercase bg-slate-50 dark:bg-white/[0.02] border-b border-slate-200 dark:border-white/[0.07]">
                          <th className="px-4 py-3 text-left">Road</th>
                          <th className="px-4 py-3 text-left">Corridor</th>
                          <th className="px-4 py-3 text-left">Dist</th>
                          <th className="px-4 py-3 text-left">Traffic</th>
                          <th className="px-4 py-3 text-left">Status</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-white/[0.05]">
                        {roads.map(r => (
                          <tr key={r.id} className={`hover:bg-slate-50 dark:hover:bg-white/[0.02] ${r.blocked ? 'bg-rose-500/5' : ''}`}>
                            <td className={`px-4 py-3 font-medium ${r.blocked ? 'text-rose-600 dark:text-rose-400 line-through' : 'text-slate-900 dark:text-white'}`}>{r.name}</td>
                            <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{r.a_name} ↔ {r.b_name}</td>
                            <td className="px-4 py-3 mono text-slate-700 dark:text-slate-300">{r.distance_km} km</td>
                            <td className="px-4 py-3">
                              <select value={r.traffic.toFixed(1)} onChange={e => act(`/api/roads/${r.id}/traffic`, 'PATCH', { traffic: parseFloat(e.target.value) }, 'Traffic updated', 'staff')} className="rm-input px-2 py-1 text-[11px] mono">
                                {[1.0, 1.1, 1.2, 1.3, 1.5, 2.0, 3.0].map(v => <option key={v} value={v.toFixed(1)}>×{v.toFixed(1)}</option>)}
                              </select>
                            </td>
                            <td className="px-4 py-3">
                              <span className={`mono text-[10px] px-2 py-0.5 rounded-full ${r.blocked ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}>
                                {r.blocked ? 'BLOCKED' : 'OPEN'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button onClick={() => act(`/api/roads/${r.id}/toggle`, 'POST', null, '', 'staff')} className={`px-3 py-1 rounded-lg font-medium ${r.blocked ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-slate-100 dark:bg-white/[0.05] hover:bg-rose-600 hover:text-white text-slate-800 dark:text-slate-200'}`}>
                                {r.blocked ? 'Reopen' : 'Block'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rm-surface rounded-3xl p-5 space-y-2.5 text-xs">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">Road Network Summary</h3>
                  <div className="flex justify-between p-3 bg-slate-100 dark:bg-white/[0.03] rounded-xl"><span className="text-slate-700 dark:text-slate-300">Total Roads</span><span className="mono font-bold text-slate-900 dark:text-white">{roads.length}</span></div>
                  <div className="flex justify-between p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl"><span>Blocked Segments</span><span className="mono font-bold text-rose-600 dark:text-rose-400">{roads.filter(r => r.blocked).length}</span></div>
                  <div className="flex justify-between p-3 bg-emerald-500/10 rounded-xl"><span className="text-slate-700 dark:text-slate-300">Open Corridors</span><span className="mono font-bold text-emerald-700 dark:text-emerald-400">{roads.filter(r => !r.blocked).length}</span></div>
                </div>
              </div>
            </div>
          )}

          {tab === 'system' && (
            <div className="space-y-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">System Configuration &amp; Node Directory</h2>
              <div className="grid md:grid-cols-2 gap-6">
                <div className="rm-surface rounded-3xl p-6 space-y-2.5 text-xs">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">System Overview</h3>
                  {[
                    ['Database Engine', (state?.db_engine || 'sqlite').toUpperCase(), 'text-sky-600 dark:text-sky-400'],
                    ['Dispatch Policy', 'Instant Auto-Approval', 'text-emerald-600 dark:text-emerald-400'],
                    ['Bed Turnover', 'Auto-Discharge Every 22s', 'text-teal-600 dark:text-teal-400'],
                    ['Total Reports', reports.length, 'text-slate-900 dark:text-white'],
                    ['Active Dispatches', state?.plan?.length || 0, 'text-rose-600 dark:text-rose-400'],
                    ['Resolved', reports.filter(r => r.status === 'resolved').length, 'text-emerald-600 dark:text-emerald-400'],
                    ['System Events', state?.log?.length || 0, 'text-sky-600 dark:text-sky-400'],
                  ].map(([k, v, cls]) => (
                    <div key={k} className="flex justify-between p-3 bg-slate-100 dark:bg-white/[0.03] rounded-xl">
                      <span className="text-slate-600 dark:text-slate-400">{k}</span>
                      <span className={`mono font-bold ${cls}`}>{v}</span>
                    </div>
                  ))}
                </div>

                <div className="rm-surface rounded-3xl p-6 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Lahore Road Nodes ({nodes.length})</h3>
                  <div className="space-y-1.5 text-xs max-h-72 overflow-y-auto">
                    {nodes.map(n => (
                      <div key={n.id} className="flex justify-between items-center border-b border-slate-200 dark:border-white/[0.05] py-1.5">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{n.name}</span>
                        <span className="mono text-slate-500 dark:text-slate-400">{n.lat.toFixed(4)}, {n.lon.toFixed(4)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>

        <ConfirmDialog
          open={Boolean(confirmState)}
          title={confirmState?.title}
          message={confirmState?.message}
          confirmText={confirmState?.confirmText}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => {
            const fn = confirmState?.onConfirm;
            setConfirmState(null);
            fn?.();
          }}
        />
      </div>
    </StaffLoginGate>
  );
}
