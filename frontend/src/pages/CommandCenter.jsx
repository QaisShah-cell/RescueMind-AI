import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Chart from 'chart.js/auto';
import {
  Map,
  ListChecks,
  AlertTriangle,
  Plus,
  Truck,
  GitFork,
  BarChart3,
  RefreshCw,
  ShieldAlert,
  Building2,
  MapPin,
  X,
  Phone,
  LogOut,
  ArrowUpDown,
  Radio,
  Check,
  ShieldPlus,
  Sun,
  Moon,
} from 'lucide-react';
import TacticalMap from '../components/TacticalMap';
import IncidentIcon from '../components/IncidentIcon';
import TriageBar from '../components/TriageBar';
import AllocationCard from '../components/AllocationCard';
import TriageConfirmDialog from '../components/TriageConfirmDialog';
import AnimatedNumber from '../components/AnimatedNumber';
import StaffLoginGate from '../components/StaffLoginGate';
import ConfirmDialog from '../components/ConfirmDialog';
import { SKILLS, api, setToken } from '../utils/api';

const VIEW_META = {
  map: ['Tactical Map', 'Highlighted Incident Focus · Instant Auto-Dispatch & Live GPS Pin Routing'],
  plan: ['Dispatch Plan', 'Priority-ranked incidents with assigned units, Tracking IDs & hospitals'],
  incidents: ['Incident Management', 'Auto-approved live emergencies, history & resolution tracking'],
  hospitals: ['Major Hospitals', 'Real-time bed telemetry & periodic automatic bed turnover'],
  fleet: ['Stations & Fleet', 'Lahore Rescue 1122, Fire Brigade, EMS & Water stations'],
  roads: ['Road Network', 'Extensive Lahore road corridors & resolvable blockage controls'],
  analytics: ['Executive Analytics', 'System-wide KPIs & capacity utilization'],
  log: ['Replan Log', 'Auto-dispatches, bed turnover discharges & route detours'],
};

export default function CommandCenter({ state, staffSession, act, refresh, syncAll, toast, theme = 'dark', toggleTheme = null }) {
  // reset, deleting and registering hospitals are admin-only on the server too
  const isAdmin = staffSession?.role === 'admin';
  const [view, setView] = useState('map');
  const [selectedId, setSelectedId] = useState(null);
  const [queueSort, setQueueSort] = useState('priority');
  const [hospSort, setHospSort] = useState('free_desc');
  const [fleetSort, setFleetSort] = useState('dispatched');
  const [roadSort, setRoadSort] = useState('blocked');
  const [zoomTrigger, setZoomTrigger] = useState(0);
  const [incFilter, setIncFilter] = useState('');
  const [hospSearch, setHospSearch] = useState('');
  const [fleetSearch, setFleetSearch] = useState('');
  const [roadSearch, setRoadSearch] = useState('');
  const [modal, setModal] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [triagePlan, setTriagePlan] = useState(null);
  const submitTriage = async (p, vals) => {
    setTriagePlan(null);
    await act(`/api/reports/${p.incident.id}/triage`, 'POST', vals, 'Triage confirmed on scene — plan updated', 'staff');
  };

  const [miTypes, setMiTypes] = useState(['Earthquake']);
  const [miNode, setMiNode] = useState('');
  const [miSev, setMiSev] = useState(4);
  const [miPpl, setMiPpl] = useState(10);
  const [miDesc, setMiDesc] = useState('');

  const [mhName, setMhName] = useState('');
  const [mhNode, setMhNode] = useState('');
  const [mhTot, setMhTot] = useState(80);
  const [mhOcc, setMhOcc] = useState(20);
  const [mhPwd, setMhPwd] = useState('');

  const [mtName, setMtName] = useState('');
  const [mtStation, setMtStation] = useState('');
  const [mtLead, setMtLead] = useState('');
  const [mtPhone, setMtPhone] = useState('');
  const [mtNode, setMtNode] = useState('');
  const [mtSkills, setMtSkills] = useState([]);

  const chTypesRef = useRef(null);
  const chHospRef = useRef(null);
  const chartInsts = useRef([]);

  useEffect(() => {
    if (!state) return;
    if (!miNode && state.nodes?.length) {
      const comsats = state.nodes.find(n => n.name.toLowerCase().includes('comsats'));
      const firstId = String((comsats || state.nodes[0]).id);
      setMiNode(firstId);
      setMhNode(firstId);
      setMtNode(firstId);
    }
    if (state.plan?.length && !state.plan.find(p => p.incident.id === selectedId)) {
      setSelectedId(state.plan[0].incident.id);
    } else if (!state.plan?.length) {
      setSelectedId(null);
    }
  }, [state, selectedId]);

  useEffect(() => {
    if (view !== 'analytics' || !state || !state.authenticated_staff) return;
    chartInsts.current.forEach(c => c.destroy());
    chartInsts.current = [];
    const isDark = theme === 'dark';
    const tickCol = isDark ? '#94a3b8' : '#475569';
    const gridCol = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.08)';
    const tc = {};
    (state.reports || []).forEach(r => {
      String(r.incident_type || '').split('+').map(s => s.trim()).filter(Boolean).forEach(sub => {
        tc[sub] = (tc[sub] || 0) + 1;
      });
    });
    if (chTypesRef.current) {
      chartInsts.current.push(new Chart(chTypesRef.current.getContext('2d'), {
        type: 'doughnut',
        data: { labels: Object.keys(tc), datasets: [{ data: Object.values(tc), backgroundColor: ['#f43f5e','#38bdf8','#10b981','#fbbf24','#a78bfa','#fb923c','#f472b6'], borderWidth: 0, hoverOffset: 6 }] },
        options: { cutout: '66%', plugins: { legend: { position: 'bottom', labels: { color: tickCol, font: { size: 11 }, padding: 12 } } } },
      }));
    }
    if (chHospRef.current) {
      chartInsts.current.push(new Chart(chHospRef.current.getContext('2d'), {
        type: 'bar',
        data: {
          labels: (state.hospitals || []).map(h => h.name.replace(' Hospital', '').replace(' Teaching', '')),
          datasets: [
            { label: 'Occupied', data: (state.hospitals || []).map(h => h.occupied_beds), backgroundColor: '#f43f5e', borderRadius: 5 },
            { label: 'Free', data: (state.hospitals || []).map(h => Math.max(0, h.total_beds - h.occupied_beds)), backgroundColor: '#10b981', borderRadius: 5 },
          ],
        },
        options: {
          plugins: { legend: { position: 'bottom', labels: { color: tickCol, font: { size: 11 } } } },
          scales: { x: { stacked: true, ticks: { color: tickCol, font: { size: 9 } }, grid: { display: false } }, y: { stacked: true, ticks: { color: tickCol }, grid: { color: gridCol } } },
        },
      }));
    }
    return () => { chartInsts.current.forEach(c => c.destroy()); chartInsts.current = []; };
  }, [view, state, theme]);

  const toggleMiType = (t) => {
    setMiTypes(prev => {
      if (prev.includes(t)) return prev.length === 1 ? prev : prev.filter(x => x !== t);
      return [...prev, t];
    });
  };

  const logoutStaff = async () => {
    try { await api('/api/auth/logout', 'POST', null, 'staff'); } catch { /* ignore */ }
    setToken('staff', '');
    await syncAll();
    toast('Signed out of Command Center', 'info');
  };

  const selectAndFocus = (id) => {
    setSelectedId(id);
    setView('map');
    setZoomTrigger(z => z + 1);
  };

  const loadDemo = async () => {
    try {
      const res = await api('/api/demo/load', 'POST', null, 'staff');
      toast(res.added ? `Loaded & auto-dispatched ${res.added} demo emergencies` : 'Demo emergencies already active', res.added ? 'ok' : 'info');
      await refresh();
    } catch (e) { toast(e.message, 'err'); }
  };

  const simulateBlockage = async () => {
    const res = await act('/api/roads/block-random', 'POST', { incident_id: selectedId }, '', 'staff');
    if (res?.road) toast(`${res.road} blocked — active unit smoothly detoured from live position`, 'warn');
  };

  const submitNewIncident = async () => {
    try {
      const d = await api('/api/reports', 'POST', {
        incident_type: miTypes.join(' + '),
        incident_types: miTypes,
        node_id: Number(miNode),
        severity: Number(miSev),
        people: Math.max(0, Number(miPpl) || 0),
        description: miDesc,
        reporter_name: staffSession?.display_name || 'Command Center',
        reporter_role: 'Coordinator',
      }, 'staff');
      setModal(null);
      setMiDesc('');
      toast(`Incident ${d.tracking_id} (${d.incident_type}) auto-approved & dispatched!`, 'ok');
      await refresh();
      if (d.id) setSelectedId(d.id);
    } catch (e) { toast(e.message, 'err'); }
  };

  const submitNewHospital = async () => {
    if (!mhName.trim()) return toast('Enter hospital name', 'err');
    setModal(null);
    await act('/api/hospitals', 'POST', {
      name: mhName.trim(),
      node_id: Number(mhNode),
      total_beds: Number(mhTot),
      occupied_beds: Number(mhOcc),
      officer_password: mhPwd.trim() || undefined,
    }, 'Hospital registered', 'staff');
    setMhName(''); setMhPwd('');
  };

  const submitNewTeam = async () => {
    if (!mtName.trim() || !mtSkills.length) return toast('Enter unit name & capabilities', 'err');
    setModal(null);
    await act('/api/teams', 'POST', {
      name: mtName.trim(),
      station_name: mtStation.trim(),
      lead_name: mtLead.trim(),
      lead_phone: mtPhone.trim(),
      skills: mtSkills,
      node_id: Number(mtNode),
    }, 'Unit deployed', 'staff');
    setMtName(''); setMtStation(''); setMtLead(''); setMtPhone(''); setMtSkills([]);
  };

  const stepBed = (h, delta) => {
    const next = Math.max(0, Math.min(h.total_beds, h.occupied_beds + delta));
    if (next === h.occupied_beds) return;
    act(`/api/hospitals/${h.id}`, 'PUT', { name: h.name, node_id: h.node_id, total_beds: h.total_beds, occupied_beds: next }, 'Bed count updated', 'staff');
  };

  const rawPlan = state?.plan || [];
  const sortedPlan = useMemo(() => {
    return [...rawPlan].sort((a, b) => {
      if (queueSort === 'eta') return (a.team_route?.eta_min ?? 999) - (b.team_route?.eta_min ?? 999);
      if (queueSort === 'people') return (b.incident.people || 0) - (a.incident.people || 0);
      return a.rank - b.rank;
    });
  }, [rawPlan, queueSort]);

  const reports = state?.reports || [];
  const hospitals = useMemo(() => {
    const safe = v => String(v || '');
    const q = hospSearch.trim().toLowerCase();
    return [...(state?.hospitals || [])]
      .filter(h => !q || safe(h.name).toLowerCase().includes(q) || safe(h.location).toLowerCase().includes(q))
      .sort((a, b) => {
        if (hospSort === 'occ_desc') return (b.occupied_beds / Math.max(1, b.total_beds)) - (a.occupied_beds / Math.max(1, a.total_beds));
        if (hospSort === 'name') return safe(a.name).localeCompare(safe(b.name));
        return (b.total_beds - b.occupied_beds) - (a.total_beds - a.occupied_beds);
      });
  }, [state, hospSort, hospSearch]);

  const teams = useMemo(() => {
    const safe = v => String(v || '');
    const q = fleetSearch.trim().toLowerCase();
    return [...(state?.teams || [])]
      .filter(t => !q || safe(t.name).toLowerCase().includes(q) || safe(t.station_name).toLowerCase().includes(q) || safe(t.location).toLowerCase().includes(q))
      .sort((a, b) => {
        if (fleetSort === 'dispatched') {
          const s = t => (t.assignment_status === 'dispatched' ? 0 : t.available ? 1 : 2);
          return s(a) - s(b) || safe(a.name || a.station_name).localeCompare(safe(b.name || b.station_name));
        }
        if (fleetSort === 'name') return safe(a.name || a.station_name).localeCompare(safe(b.name || b.station_name));
        return Number(b.available) - Number(a.available);
      });
  }, [state, fleetSort, fleetSearch]);

  const roads = useMemo(() => {
    const safe = v => String(v || '');
    return [...(state?.roads || [])].sort((a, b) => {
      if (roadSort === 'traffic') return b.traffic - a.traffic;
      if (roadSort === 'distance') return b.distance_km - a.distance_km;
      if (roadSort === 'name') return safe(a.name).localeCompare(safe(b.name));
      return Number(b.blocked) - Number(a.blocked) || b.traffic - a.traffic;
    });
  }, [state, roadSort]);

  const nodes = state?.nodes || [];
  const log = state?.log || [];

  const activeReportsCount = reports.filter(r => r.status === 'approved').length;
  const allHospitalsList = state?.hospitals || [];
  const allTeamsList = state?.teams || [];
  const freeBeds = allHospitalsList.reduce((a, h) => a + Math.max(0, h.total_beds - h.occupied_beds), 0);
  const totalBeds = allHospitalsList.reduce((a, h) => a + h.total_beds, 0);
  const blockedCount = roads.filter(r => r.blocked).length;

  const navBtn = (id, label, Icon, badge = null, badgeCls = '') => {
    const active = view === id;
    return (
      <button
        key={id}
        onClick={() => setView(id)}
        className={`relative w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition-all ${
          active
            ? 'bg-slate-100 dark:bg-white/[0.09] text-slate-900 dark:text-white border border-slate-200 dark:border-white/[0.14] shadow-sm'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-white/[0.04] border border-transparent'
        }`}
      >
        {active && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-sky-500 dark:bg-sky-400" />}
        <span className="flex items-center gap-2.5"><Icon className={`w-4 h-4 ${active ? 'text-sky-600 dark:text-sky-400' : ''}`} />{label}</span>
        {badge !== null && <span className={`mono text-[10px] ${badgeCls}`}>{badge}</span>}
      </button>
    );
  };

  return (
    <StaffLoginGate staffSession={staffSession} portalName="Command Center" onAuthenticated={syncAll} toast={toast} theme={theme} toggleTheme={toggleTheme}>
      <div className="h-screen overflow-hidden flex bg-slate-50 dark:bg-[#05070c] text-slate-900 dark:text-slate-100 antialiased">
        {/* Sidebar */}
        <aside className="w-60 bg-white dark:bg-[#080b13] border-r border-slate-200 dark:border-white/[0.08] flex flex-col flex-shrink-0">
          <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-white/[0.07]">
            <Link to="/" className="flex items-center gap-2.5 group">
              <div className="w-8 h-8 rounded-xl bg-rose-500/12 border border-rose-500/30 flex items-center justify-center text-rose-600 dark:text-rose-400 group-hover:scale-105 transition">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div className="font-bold text-sm tracking-tight text-slate-900 dark:text-white">RescueMind <span className="text-sky-600 dark:text-sky-400 font-semibold">AI</span></div>
            </Link>
            <span className="flex items-center gap-1 text-[10px] mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
              <Radio className="w-2.5 h-2.5 animate-pulse" /> LIVE
            </span>
          </div>

          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Operations</div>
            {navBtn('map', 'Tactical Map', Map)}
            {navBtn('plan', 'Dispatch Plan', ListChecks, rawPlan.length, 'px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-400')}
            {navBtn('incidents', 'Incidents', AlertTriangle, activeReportsCount, activeReportsCount > 0 ? 'px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300' : 'text-slate-500')}

            <div className="px-2.5 pt-4 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Resources</div>
            {navBtn('hospitals', 'Major Hospitals', Plus, `${freeBeds}b`, 'text-emerald-400')}
            {navBtn('fleet', 'Stations & Fleet', Truck, `${allTeamsList.filter(t => t.available).length}/${allTeamsList.length}`, 'text-sky-400')}
            {navBtn('roads', 'Road Network', GitFork, blockedCount, blockedCount > 0 ? 'text-rose-400' : 'text-slate-400')}

            <div className="px-2.5 pt-4 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Intelligence</div>
            {navBtn('analytics', 'Analytics', BarChart3)}
            {navBtn('log', 'Replan Log', RefreshCw)}

            <div className="mt-4 mx-1 p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200/80 dark:border-white/[0.06] space-y-2 text-[11px]">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>Fleet Ready</span>
                <span className="mono font-semibold text-sky-600 dark:text-sky-400">
                  {allTeamsList.filter(t => t.available).length}/{allTeamsList.length}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-sky-500 transition-all duration-500"
                  style={{ width: `${allTeamsList.length ? Math.round((allTeamsList.filter(t => t.available).length / allTeamsList.length) * 100) : 0}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 pt-1">
                <span>Trauma Beds</span>
                <span className="mono font-semibold text-emerald-600 dark:text-emerald-400">
                  {freeBeds}/{totalBeds}
                </span>
              </div>
              <div className="pt-1 border-t border-slate-200/70 dark:border-white/[0.06] flex items-center gap-1.5 text-[10px] text-emerald-700 dark:text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Auto-Discharge &amp; Dispatch ON</span>
              </div>
            </div>
          </nav>

          <div className="p-3 border-t border-slate-200 dark:border-white/[0.07]">
            <div className="px-3 py-2.5 rounded-xl bg-slate-100/90 dark:bg-white/[0.035] border border-slate-200 dark:border-white/[0.07] flex items-center justify-between text-xs">
              <div className="min-w-0">
                <div className="text-slate-900 dark:text-white font-semibold truncate">{staffSession?.display_name || 'Officer'}</div>
                <div className="text-[10px] mono uppercase text-sky-600 dark:text-sky-400">{staffSession?.role}</div>
              </div>
              <button onClick={logoutStaff} className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 transition" title="Sign Out">
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <header className="h-14 bg-white/95 dark:bg-[#060911]/95 border-b border-slate-200 dark:border-white/[0.08] px-5 flex items-center justify-between flex-shrink-0 gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <h1 className="font-semibold text-sm text-slate-900 dark:text-white truncate">{VIEW_META[view][0]}</h1>
              <span className="text-xs text-slate-500 hidden lg:inline truncate">{VIEW_META[view][1]}</span>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {toggleTheme && (
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="text-xs px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/[0.09] transition inline-flex items-center gap-1.5"
                  title="Switch Light / Dark theme"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
                  <span className="hidden xl:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
                </button>
              )}
              <button onClick={() => setModal('incident')} className="text-xs px-3.5 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 rounded-xl font-semibold transition shadow-sm">+ Dispatch Incident</button>
              <button onClick={loadDemo} className="text-xs px-3 py-1.5 bg-slate-100 dark:bg-white/[0.04] hover:bg-slate-200 dark:hover:bg-white/[0.09] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-white/[0.1] rounded-xl font-medium transition">Load Demo</button>
              <button onClick={simulateBlockage} className="text-xs px-3 py-1.5 bg-slate-100 dark:bg-white/[0.04] hover:bg-rose-500/15 text-slate-800 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-200 border border-slate-200 dark:border-white/[0.1] hover:border-rose-500/35 rounded-xl font-medium transition inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" /> Simulate Blockage
              </button>
              {isAdmin && (
                <button
                  onClick={() => setConfirmState({
                    title: 'Reset Platform Data?',
                    message: `This restores all ${allTeamsList.length} stations, ${allHospitalsList.length} hospitals, ${roads.length} road corridors, and demo emergencies.`,
                    confirmText: 'Reset System',
                    onConfirm: () => act('/api/reset', 'POST', null, 'System reset', 'staff'),
                  })}
                  className="text-xs px-2.5 py-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white transition"
                >
                  Reset
                </button>
              )}
            </div>
          </header>

          <main className="flex-1 overflow-hidden relative">
            {view === 'map' && (
              <div className="h-full flex">
                <div className="flex-1 relative">
                  <TacticalMap
                    state={state}
                    selectedId={selectedId}
                    zoomTrigger={zoomTrigger}
                    onSelectIncident={id => setSelectedId(id)}
                    onResolveIncident={id => act(`/api/reports/${id}/resolve`, 'POST', null, `Incident #${id} resolved`, 'staff')}
                    onConfirmTriage={setTriagePlan}
                    onToggleTeam={id => act(`/api/teams/${id}/toggle`, 'POST', null, '', 'staff')}
                    onToggleRoad={id => act(`/api/roads/${id}/toggle`, 'POST', null, '', 'staff')}
                    onUpdateRoadTraffic={(id, traffic) => act(`/api/roads/${id}/traffic`, 'PATCH', { traffic }, `Road traffic set to ×${traffic}`, 'staff')}
                    onOpenHospitals={() => setView('hospitals')}
                  />
                </div>

                {/* Right Dispatch Queue with Sorting */}
                <div className="w-[340px] bg-white dark:bg-[#080b13] border-l border-slate-200 dark:border-white/[0.08] flex flex-col overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.07] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">Active Dispatch</span>
                      <span className="mono text-[11px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25">{rawPlan.length}</span>
                    </div>
                    <div className="flex items-center gap-1 text-[10.5px] text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.09] rounded-lg px-2 py-0.5">
                      <ArrowUpDown className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                      <select
                        value={queueSort}
                        onChange={e => setQueueSort(e.target.value)}
                        className="bg-transparent text-slate-800 dark:text-slate-200 outline-none cursor-pointer"
                      >
                        <option value="priority" className="bg-white dark:bg-[#080b13]">Priority</option>
                        <option value="eta" className="bg-white dark:bg-[#080b13]">Fastest ETA</option>
                        <option value="people" className="bg-white dark:bg-[#080b13]">Casualties</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                    {!sortedPlan.length ? (
                      <div className="text-xs text-slate-500 dark:text-slate-400 text-center py-12 px-4">
                        No active dispatches.<br /><br />Incoming SOS requests auto-dispatch here immediately, or click <b className="text-slate-700 dark:text-slate-200">Load Demo</b>.
                      </div>
                    ) : sortedPlan.map(p => {
                      const i = p.incident;
                      const isSel = selectedId === i.id;
                      const barColor = p.score >= 75 ? 'bg-rose-500' : p.score >= 50 ? 'bg-amber-400' : 'bg-emerald-400';
                      const sc = p.score >= 75 ? 'text-rose-700 dark:text-rose-300 bg-rose-500/15 border-rose-500/30' : p.score >= 50 ? 'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-amber-500/30' : 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/30';
                      return (
                        <div
                          key={i.id}
                          onClick={() => selectAndFocus(i.id)}
                          className={`relative overflow-hidden cursor-pointer rounded-2xl p-3.5 border transition-all ${
                            isSel
                              ? 'bg-sky-50 dark:bg-[#0e1b2e] border-sky-400 dark:border-sky-400/60 shadow-md shadow-sky-500/10'
                              : 'bg-slate-50 dark:bg-[#0c1220] border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.18]'
                          }`}
                        >
                          <div className={`absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r ${barColor}`} />
                          <div className="pl-2 space-y-1.5">
                            <div className="flex justify-between items-center gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <IncidentIcon type={i.incident_type} size="sm" />
                                <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">#{p.rank} · {i.incident_type}</div>
                              </div>
                              <span className={`mono text-[10px] font-bold px-2 py-0.5 rounded-full border flex-shrink-0 ${sc}`}>P{p.score}</span>
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between gap-1">
                              <span className="flex items-center gap-1 truncate"><MapPin className="w-3 h-3 text-slate-400 flex-shrink-0" /> {i.location}</span>
                              {i.tracking_id && <span className="mono text-[9.5px] text-sky-700 dark:text-sky-300 bg-sky-500/12 border border-sky-500/25 px-1.5 py-0.5 rounded">{i.tracking_id}</span>}
                            </div>
                            <div className="flex justify-between items-center text-[11px] pt-2 border-t border-slate-200 dark:border-white/[0.07]">
                              <span className={`font-medium truncate max-w-[185px] ${p.medical_only ? 'text-emerald-700 dark:text-emerald-300' : 'text-sky-700 dark:text-sky-300'}`}>
                                {p.team ? (p.medical_only ? `AMB · ${p.team.name}` : p.team.name) : 'No unit'}{p.support_team ? ` + ${p.support_team.name}` : ''}
                              </span>
                              <span className="mono text-[10px] text-slate-600 dark:text-slate-300">{p.team_route ? `${p.team_route.eta_min}m` : '—'}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {view === 'plan' && (
              <div className="h-full overflow-y-auto p-6 grid-bg">
                <div className="max-w-5xl mx-auto space-y-4">
                  {sortedPlan.length > 0 && <AllocationCard allocation={state?.allocation} act={act} />}
                  {!sortedPlan.length ? (
                    <div className="rm-surface rounded-2xl p-12 text-center text-xs text-slate-500">No active incidents in the dispatch plan. Load demo or submit an SOS to see auto-dispatch.</div>
                  ) : sortedPlan.map((p, idx) => (
                    <div key={p.incident.id} className={`rm-surface rm-surface-hover rm-card-glow rounded-2xl p-5 rm-anim stagger-${Math.min(6, idx + 1)}`}>
                      <div className="flex flex-wrap justify-between items-start gap-4 mb-4">
                        <div className="flex items-center gap-3">
                          <IncidentIcon type={p.incident.incident_type} size="md" />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/[0.08]">RANK #{p.rank}</span>
                              {p.incident.tracking_id && <span className="mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">{p.incident.tracking_id}</span>}
                              {p.medical_only && <span className="mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">1-AMBULANCE EMS</span>}
                              <h3 className="font-semibold text-slate-900 dark:text-white">{p.incident.incident_type}</h3>
                              <span className="text-xs text-slate-500 dark:text-slate-400">at {p.incident.location}</span>
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              Priority {p.score} · Severity {p.incident.severity}/5 · {p.incident.people} affected · Caller: <strong className="text-slate-800 dark:text-slate-200">{p.incident.reporter_name}</strong>
                            </div>
                            <div className="mt-2 max-w-md"><TriageBar plan={p} onConfirm={setTriagePlan} /></div>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => selectAndFocus(p.incident.id)} className="text-xs px-3 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 rounded-lg font-semibold">Track on Map</button>
                          <button onClick={() => act(`/api/reports/${p.incident.id}/resolve`, 'POST', null, `Incident #${p.incident.id} resolved`, 'staff')} className="text-xs px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-200 hover:text-white rounded-lg font-medium border border-emerald-500/30">Resolve &amp; Admit</button>
                        </div>
                      </div>
                      <div className="grid md:grid-cols-2 gap-4 text-xs">
                        <div className="bg-sky-500/[0.06] border border-sky-500/25 rounded-xl p-4 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-sky-700 dark:text-sky-400 font-semibold mb-1"><Truck className="w-3.5 h-3.5" /> {p.medical_only ? 'Dispatched Medical Ambulance' : 'Dispatched Unit & Station'}</div>
                          {p.team ? (
                            <>
                              <div className="text-slate-900 dark:text-white font-medium">{p.team.name} <span className="text-slate-500 dark:text-slate-400">({p.team.station_name})</span></div>
                              <div className="text-slate-700 dark:text-slate-300">Lead: {p.team.lead_name} · <span className="mono text-sky-700 dark:text-sky-300">{p.team.lead_phone}</span></div>
                              <div className="mono text-sky-700 dark:text-sky-300 text-[11px]">{p.team_route.eta_min} min · {p.team_route.distance_km} km</div>
                              <div className="text-slate-600 dark:text-slate-400">{p.team_route.names.join(' → ')}</div>
                              {p.support_team && (
                                <div className="pt-1.5 mt-1.5 border-t border-sky-500/20 text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                                  <ShieldPlus className="w-3.5 h-3.5 flex-shrink-0" />
                                  <span>Support Unit: <b>{p.support_team.name}</b> ({p.support_team_route?.eta_min}m)</span>
                                </div>
                              )}
                            </>
                          ) : <div className="text-rose-600 dark:text-rose-400">{p.team_note}</div>}
                        </div>
                        <div className="bg-emerald-500/[0.06] border border-emerald-500/25 rounded-xl p-4 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold mb-1"><Building2 className="w-3.5 h-3.5" /> Assigned Hospital(s)</div>
                          {p.hospitals?.length ? (
                            <div className="space-y-1.5">
                              {p.hospitals.map(h => (
                                <div key={h.id}>
                                  <div className="text-slate-900 dark:text-white font-medium">{h.name} <span className="mono text-emerald-700 dark:text-emerald-300">({h.reserved} beds · {h.to_hospital_route.eta_min}m)</span></div>
                                  <div className="mono text-[11px] text-sky-700 dark:text-sky-300">{h.ambulances} ambulance(s) × {h.trips} trip(s) · all delivered in ~{h.total_min} min</div>
                                  <div className="text-slate-600 dark:text-slate-400 text-[11px]">{h.to_hospital_route.names.join(' → ')}</div>
                                </div>
                              ))}
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 italic pt-1">{p.hospital_note}</div>
                            </div>
                          ) : <div className="text-slate-500">{p.hospital_note}</div>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {view === 'incidents' && (
              <div className="h-full overflow-y-auto p-6 grid-bg">
                <div className="max-w-6xl mx-auto space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex gap-1 bg-slate-100 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.07] rounded-full p-1">
                      {[['', 'All'], ['approved', 'Active'], ['resolved', 'Resolved']].map(([f, lbl]) => (
                        <button key={lbl} onClick={() => setIncFilter(f)} className={`px-3 py-1 rounded-full text-xs font-medium transition ${incFilter === f ? 'bg-white dark:bg-white/12 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}>{lbl}</button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="mono text-[10px] uppercase px-2.5 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300">
                        Auto-Approval Active
                      </span>
                      <button onClick={() => setModal('incident')} className="text-xs px-3.5 py-2 bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 rounded-xl font-semibold">+ Dispatch Incident</button>
                    </div>
                  </div>
                  <div className="rm-surface rounded-2xl overflow-hidden overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-[11px] mono uppercase text-slate-500 border-b border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.02]">
                          <th className="px-4 py-3 text-left">Tracking ID</th>
                          <th className="px-4 py-3 text-left">Incident</th>
                          <th className="px-4 py-3 text-left">Location</th>
                          <th className="px-4 py-3 text-left">Sev</th>
                          <th className="px-4 py-3 text-left">People</th>
                          <th className="px-4 py-3 text-left">Caller</th>
                          <th className="px-4 py-3 text-left">Status</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-white/[0.05]">
                        {(incFilter ? reports.filter(r => r.status === incFilter) : reports).map(r => {
                          const pill = {
                            pending: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                            approved: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                            resolved: 'bg-slate-200/80 dark:bg-white/[0.06] text-slate-600 dark:text-slate-400',
                            rejected: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
                          }[r.status];
                          return (
                            <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                              <td className="px-4 py-3 mono text-sky-700 dark:text-sky-300 font-semibold">{r.tracking_id || `#${r.id}`}</td>
                              <td className="px-4 py-3 font-medium text-slate-900 dark:text-white flex items-center gap-2"><IncidentIcon type={r.incident_type} size="sm" />{r.incident_type}</td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{r.location}</td>
                              <td className="px-4 py-3 mono">{r.severity}/5</td>
                              <td className="px-4 py-3 mono">{r.people}</td>
                              <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{r.reporter_name}</td>
                              <td className="px-4 py-3"><span className={`mono text-[10px] uppercase px-2 py-0.5 rounded-full ${pill}`}>{r.status === 'approved' ? 'Dispatched' : r.status}</span></td>
                              <td className="px-4 py-3 text-right space-x-1.5">
                                {r.status === 'approved' && (
                                  <>
                                    <button onClick={() => selectAndFocus(r.id)} className="px-2.5 py-1 bg-slate-900 dark:bg-white text-white dark:text-slate-950 rounded-md font-medium">Map</button>
                                    <button onClick={() => act(`/api/reports/${r.id}/resolve`, 'POST', null, `Incident #${r.id} resolved`, 'staff')} className="px-2.5 py-1 bg-slate-200 dark:bg-white/[0.06] hover:bg-slate-300 dark:hover:bg-white/[0.12] text-slate-800 dark:text-slate-200 rounded-md">Resolve</button>
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {view === 'hospitals' && (
              <div className="h-full overflow-y-auto p-6 grid-bg">
                <div className="max-w-6xl mx-auto space-y-5">
                  <div className="rm-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border-emerald-500/25">
                    <div className="flex items-center gap-3 text-xs">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse flex-shrink-0" />
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">Automatic Bed Turnover Active</span>
                        <span className="text-slate-600 dark:text-slate-400 ml-2">
                          Recovered &amp; non-critical patients are periodically discharged every ~22s so trauma beds continuously reopen.
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => act('/api/hospitals/bed-turnover', 'POST', null, 'Discharged recovered patients & synced beds', 'staff')}
                      className="text-xs px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-200 font-semibold transition"
                    >
                      Run Bed Discharge Cycle
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-600 dark:text-slate-400">
                      Showing {hospitals.length} of {allHospitalsList.length} Lahore tertiary hospitals · <strong className="text-emerald-600 dark:text-emerald-400">{freeBeds} beds free</strong>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input value={hospSearch} onChange={e => setHospSearch(e.target.value)} placeholder="Search hospital or area..." className="rm-input px-3 py-1.5 text-xs w-48" />
                      <select value={hospSort} onChange={e => setHospSort(e.target.value)} className="rm-input px-3 py-1.5 text-xs">
                        <option value="free_desc">Sort: Most Free Beds</option>
                        <option value="occ_desc">Highest Occupancy %</option>
                        <option value="name">Name (A-Z)</option>
                      </select>
                      {isAdmin && (
                        <button onClick={() => setModal('hospital')} className="text-xs px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-medium">+ Register Hospital</button>
                      )}
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {hospitals.map((h, idx) => {
                      const free = h.total_beds - h.occupied_beds;
                      const pct = h.total_beds ? Math.round(h.occupied_beds / h.total_beds * 100) : 0;
                      return (
                        <div key={h.id} className={`rm-surface rm-surface-hover rm-card-glow rounded-2xl p-5 flex flex-col justify-between rm-anim stagger-${Math.min(6, idx + 1)}`}>
                          <div>
                            <div className="flex justify-between items-start mb-1">
                              <h3 className="font-semibold text-slate-900 dark:text-white text-sm flex items-center gap-2"><Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />{h.name}</h3>
                              <span className={`mono text-xs font-semibold flex-shrink-0 ${free > 10 ? 'text-emerald-600 dark:text-emerald-400' : free > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>{free} free</span>
                            </div>
                            <div className="text-xs text-slate-600 dark:text-slate-400 mb-4 flex items-center gap-1"><MapPin className="w-3 h-3 text-slate-400" />{h.location}</div>
                            <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1.5">
                              <span>Occupancy</span>
                              <span className="mono text-slate-900 dark:text-white">{h.occupied_beds} / {h.total_beds} ({pct}%)</span>
                            </div>
                            <div className="w-full bg-slate-200 dark:bg-white/[0.06] rounded-full h-1.5 mb-5 overflow-hidden">
                              <div className={`h-1.5 rounded-full transition-all duration-500 ${pct > 80 ? 'bg-rose-500' : pct > 60 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-white/[0.06] text-xs">
                            <div className="flex items-center gap-1.5">
                              <button onClick={() => stepBed(h, -1)} className="w-7 h-7 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold" title="Free 1 bed">−</button>
                              <span className="mono px-2 text-slate-700 dark:text-slate-300">{h.occupied_beds} occ</span>
                              <button onClick={() => stepBed(h, 1)} className="w-7 h-7 rounded-lg bg-slate-200 dark:bg-white/[0.05] hover:bg-slate-300 dark:hover:bg-white/[0.12] text-slate-900 dark:text-white font-bold" title="Admit 1">+</button>
                            </div>
                            {isAdmin && (
                              <button
                                onClick={() => setConfirmState({
                                  title: `Remove ${h.name}?`,
                                  message: 'This removes the hospital from network routing and capacity calculations.',
                                  confirmText: 'Remove Hospital',
                                  onConfirm: () => act(`/api/hospitals/${h.id}`, 'DELETE', null, 'Removed', 'staff'),
                                })}
                                className="text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {view === 'fleet' && (
              <div className="h-full overflow-y-auto p-6 grid-bg">
                <div className="max-w-6xl mx-auto space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-600 dark:text-slate-400">
                      Showing {teams.length} of {allTeamsList.length} Lahore Rescue 1122, Fire Brigade, EMS &amp; Water stations
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input value={fleetSearch} onChange={e => setFleetSearch(e.target.value)} placeholder="Search station or area..." className="rm-input px-3 py-1.5 text-xs w-48" />
                      <select value={fleetSort} onChange={e => setFleetSort(e.target.value)} className="rm-input px-3 py-1.5 text-xs">
                        <option value="dispatched">Sort: Dispatched First</option>
                        <option value="ready">Ready First</option>
                        <option value="name">Name (A-Z)</option>
                      </select>
                      <button onClick={() => setModal('team')} className="text-xs px-3.5 py-2 bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 rounded-xl font-semibold">+ Deploy Unit</button>
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {teams.map((t, idx) => (
                      <div key={t.id} className={`rm-surface rm-surface-hover rm-card-glow rounded-2xl p-5 flex flex-col justify-between rm-anim stagger-${Math.min(6, idx + 1)}`}>
                        <div>
                          <div className="flex justify-between items-start mb-1">
                            <h3 className="font-semibold text-slate-900 dark:text-white text-sm">{t.name}</h3>
                            <span className={`mono text-[10px] uppercase px-2 py-0.5 rounded-full ${
                              t.assignment_status === 'dispatched' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : t.available ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-slate-200 dark:bg-white/[0.06] text-slate-600 dark:text-slate-400'
                            }`}>
                              {t.assignment_status === 'dispatched' ? `Dispatched (${t.assigned_location})` : t.available ? 'Ready' : 'Offline'}
                            </span>
                          </div>
                          <div className="text-xs text-sky-700 dark:text-sky-400 mb-0.5">{t.station_name}</div>
                          <div className="text-xs text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1"><MapPin className="w-3 h-3 text-slate-400" />{t.location}</div>
                          <div className="text-xs text-slate-700 dark:text-slate-300 mb-3 flex items-center gap-1.5"><Phone className="w-3 h-3 text-slate-400" />{t.lead_name} · <span className="mono text-slate-500 dark:text-slate-400">{t.lead_phone}</span></div>
                          <div className="flex flex-wrap gap-1.5 mb-4">
                            {(t.skills || '').split(',').filter(Boolean).map(s => (
                              <span key={s} className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 capitalize">{s.trim()}</span>
                            ))}
                          </div>
                        </div>
                        <div className="flex justify-between items-center pt-3 border-t border-slate-200 dark:border-white/[0.06] text-xs">
                          <button onClick={() => act(`/api/teams/${t.id}/toggle`, 'POST', null, '', 'staff')} className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.05] hover:bg-slate-200 dark:hover:bg-white/[0.1] text-slate-800 dark:text-slate-200 font-medium">
                            {t.available ? 'Mark Offline' : 'Mark Ready'}
                          </button>
                          {isAdmin && (
                            <button
                              onClick={() => setConfirmState({
                                title: `Remove ${t.name}?`,
                                message: 'This removes the response unit from active fleet dispatch.',
                                confirmText: 'Remove Unit',
                                onConfirm: () => act(`/api/teams/${t.id}`, 'DELETE', null, 'Removed', 'staff'),
                              })}
                              className="text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {view === 'roads' && (
              <div className="h-full overflow-y-auto p-6 grid-bg">
                <div className="max-w-5xl mx-auto space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <input value={roadSearch} onChange={e => setRoadSearch(e.target.value)} placeholder="Search road or intersection..." className="rm-input px-3.5 py-2 text-xs w-60" />
                      <select value={roadSort} onChange={e => setRoadSort(e.target.value)} className="rm-input px-3 py-2 text-xs">
                        <option value="blocked">Sort: Blocked First</option>
                        <option value="traffic">Traffic Level</option>
                        <option value="distance">Distance (km)</option>
                        <option value="name">Name (A-Z)</option>
                      </select>
                    </div>
                    <button onClick={simulateBlockage} className="text-xs px-3.5 py-2 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-xl font-medium">Simulate Safe Blockage</button>
                  </div>
                  <div className="rm-surface rounded-2xl overflow-hidden overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-[11px] mono uppercase text-slate-500 border-b border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.02]">
                          <th className="px-4 py-3 text-left">Road</th>
                          <th className="px-4 py-3 text-left">Corridor</th>
                          <th className="px-4 py-3 text-left">Distance</th>
                          <th className="px-4 py-3 text-left">Traffic</th>
                          <th className="px-4 py-3 text-left">Status</th>
                          <th className="px-4 py-3 text-right">Control</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-white/[0.05]">
                        {roads.filter(r => !roadSearch || (r.name || '').toLowerCase().includes(roadSearch.toLowerCase()) || (r.a_name || '').toLowerCase().includes(roadSearch.toLowerCase()) || (r.b_name || '').toLowerCase().includes(roadSearch.toLowerCase())).map(r => (
                          <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                            <td className={`px-4 py-3 font-medium ${r.blocked ? 'text-rose-600 dark:text-rose-400 line-through' : 'text-slate-900 dark:text-white'}`}>{r.name}</td>
                            <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{r.a_name} ↔ {r.b_name}</td>
                            <td className="px-4 py-3 mono text-slate-700 dark:text-slate-300">{r.distance_km} km</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${r.traffic >= 1.5 ? 'bg-rose-500' : r.traffic >= 1.2 ? 'bg-amber-400' : 'bg-emerald-500'}`}
                                    style={{ width: `${Math.min(100, Math.round((r.traffic / 2.5) * 100))}%` }}
                                  />
                                </div>
                                <span className="mono text-[11px] text-slate-600 dark:text-slate-400">×{r.traffic}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3"><span className={`mono text-[10px] uppercase px-2 py-0.5 rounded-full ${r.blocked ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'}`}>{r.blocked ? 'Blocked' : 'Open'}</span></td>
                            <td className="px-4 py-3 text-right"><button onClick={() => act(`/api/roads/${r.id}/toggle`, 'POST', null, '', 'staff')} className={`px-3 py-1 rounded-lg text-xs font-medium ${r.blocked ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-white/[0.05] hover:bg-rose-600 hover:text-white text-slate-800 dark:text-slate-200'}`}>{r.blocked ? 'Reopen' : 'Block'}</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {view === 'analytics' && (
              <div className="h-full overflow-y-auto p-6 grid-bg">
                <div className="max-w-6xl mx-auto space-y-5">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {[
                      [rawPlan.length, 'Active Incidents', 'text-rose-600 dark:text-rose-400'],
                      [rawPlan.length ? Math.round(rawPlan.filter(p => p.team_route).reduce((a, p) => a + p.team_route.eta_min, 0) / Math.max(1, rawPlan.filter(p => p.team_route).length)) : 0, 'Avg Unit ETA (min)', 'text-sky-600 dark:text-sky-400'],
                      [freeBeds, `Free Beds / ${totalBeds}`, 'text-emerald-600 dark:text-emerald-400'],
                      [log.length, 'System Events', 'text-amber-600 dark:text-amber-400'],
                    ].map(([v, l, cls], idx) => (
                      <div key={l} className={`rm-surface rm-surface-hover rounded-2xl p-5 rm-anim stagger-${idx + 1}`}>
                        <div className={`text-2xl font-bold mono ${cls}`}><AnimatedNumber value={v} /></div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{l}</div>
                      </div>
                    ))}
                  </div>
                  <div className="grid md:grid-cols-2 gap-5">
                    <div className="rm-surface rounded-2xl p-5">
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-4">Incidents by Type</div>
                      <canvas ref={chTypesRef} height="200" />
                    </div>
                    <div className="rm-surface rounded-2xl p-5">
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-4">Major Hospital Bed Utilization</div>
                      <canvas ref={chHospRef} height="200" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {view === 'log' && (
              <div className="h-full overflow-y-auto p-6 grid-bg">
                <div className="max-w-4xl mx-auto">
                  {log.length ? (
                    <div className="rm-surface rounded-3xl p-6 space-y-4">
                      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 pb-3 border-b border-slate-200 dark:border-white/[0.07]">
                        System Event, Auto-Discharge &amp; Replanning Audit Trail
                      </div>
                      <div className="border-l border-slate-200 dark:border-white/[0.1] ml-2 pl-5 space-y-3">
                        {log.map((l, idx) => {
                          const msg = l.message || '';
                          const isTurnover = msg.includes('[Bed Turnover]') || msg.includes('discharged');
                          const isAdmit = msg.includes('admitted') || msg.includes('resolved');
                          const isWarn = msg.includes('blocked') || msg.includes('updated') || msg.includes('rerouted');
                          const dotCol = isTurnover
                            ? 'bg-teal-500 shadow-[0_0_8px_#14b8a6]'
                            : isAdmit
                            ? 'bg-emerald-500 shadow-[0_0_8px_#10b981]'
                            : isWarn
                            ? 'bg-amber-500 shadow-[0_0_8px_#f59e0b]'
                            : 'bg-sky-500 shadow-[0_0_8px_#38bdf8]';
                          const tag = isTurnover ? 'BED FREED' : isAdmit ? 'ADMISSION' : isWarn ? 'NETWORK DETOUR' : 'AUTO-DISPATCH';
                          const tagCls = isTurnover
                            ? 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/25'
                            : isAdmit
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                            : isWarn
                            ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
                            : 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25';
                          return (
                            <div key={l.id} className={`relative bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/[0.07] rounded-xl px-4 py-3 text-xs rm-anim stagger-${Math.min(6, idx + 1)}`}>
                              <span className={`absolute -left-[25px] top-4 w-2 h-2 rounded-full ${dotCol}`} />
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className={`mono text-[9.5px] uppercase px-2 py-0.5 rounded-full border font-semibold ${tagCls}`}>{tag}</span>
                                <span className="mono text-[10.5px] text-slate-500 dark:text-slate-400">{l.created_at}</span>
                              </div>
                              <div className="text-slate-800 dark:text-slate-200 leading-relaxed">{msg}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="rm-surface rounded-2xl p-10 text-center text-xs text-slate-500">No replanning events yet.</div>
                  )}
                </div>
              </div>
            )}
          </main>
        </div>

        {/* Modals */}
        {modal === 'incident' && (
          <div onClick={() => setModal(null)} className="fixed inset-0 z-[2000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div onClick={e => e.stopPropagation()} className="rm-surface rounded-3xl w-full max-w-lg p-6 rm-modal space-y-3.5 text-xs">
              <div className="flex justify-between items-center mb-1">
                <h3 className="font-semibold text-base text-slate-900 dark:text-white">Dispatch Emergency Incident (Auto-Approved)</h3>
                <button onClick={() => setModal(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="w-4 h-4" /></button>
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1.5">Emergency Type(s) · Multi-Select</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(state?.incident_types || []).map(t => {
                    const active = miTypes.includes(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => toggleMiType(t)}
                        className={`px-2.5 py-2 rounded-xl border text-left flex items-center justify-between transition ${
                          active ? 'border-rose-500/65 bg-rose-500/15 text-slate-900 dark:text-white' : 'border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.02] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/[0.16]'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate"><IncidentIcon type={t} size="sm" /> {t}</span>
                        {active && <Check className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">Selected: <strong className="text-slate-900 dark:text-white">{miTypes.join(' + ')}</strong></div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Location</label><select value={miNode} onChange={e => setMiNode(e.target.value)} className="w-full rm-input p-2.5">{nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></div>
                <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Severity (1-5)</label><input type="number" min="1" max="5" value={miSev} onChange={e => setMiSev(e.target.value)} className="w-full rm-input p-2.5 mono" /></div>
                <div><label className="text-slate-600 dark:text-slate-400 block mb-1">People Affected</label><input type="number" min="0" value={miPpl} onChange={e => setMiPpl(e.target.value)} className="w-full rm-input p-2.5 mono" /></div>
              </div>
              <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Description</label><textarea rows={2} value={miDesc} onChange={e => setMiDesc(e.target.value)} className="w-full rm-input p-2.5" placeholder="Details..." /></div>
              <button onClick={submitNewIncident} className="w-full py-2.5 bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 rounded-xl font-semibold transition">Auto-Approve &amp; Dispatch Now</button>
            </div>
          </div>
        )}

        {modal === 'hospital' && (
          <div onClick={() => setModal(null)} className="fixed inset-0 z-[2000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div onClick={e => e.stopPropagation()} className="rm-surface rounded-2xl w-full max-w-md p-6 rm-modal space-y-3 text-xs">
              <div className="flex justify-between items-center mb-2">
                <h3 className="font-semibold text-base text-slate-900 dark:text-white">Register Major Hospital</h3>
                <button onClick={() => setModal(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="w-4 h-4" /></button>
              </div>
              <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Hospital Name</label><input value={mhName} onChange={e => setMhName(e.target.value)} className="w-full rm-input p-2.5" placeholder="e.g. Bahria International Hospital" /></div>
              <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Nearest Road Node</label><select value={mhNode} onChange={e => setMhNode(e.target.value)} className="w-full rm-input p-2.5">{nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Total Beds</label><input type="number" min="0" value={mhTot} onChange={e => setMhTot(e.target.value)} className="w-full rm-input p-2.5 mono" /></div>
                <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Occupied Beds</label><input type="number" min="0" value={mhOcc} onChange={e => setMhOcc(e.target.value)} className="w-full rm-input p-2.5 mono" /></div>
              </div>
              <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Hospital Officer Password</label><input type="password" autoComplete="new-password" value={mhPwd} onChange={e => setMhPwd(e.target.value)} className="w-full rm-input p-2.5" placeholder="at least 6 characters" /></div>
              <button onClick={submitNewHospital} className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-semibold transition">Register Hospital</button>
            </div>
          </div>
        )}

        {modal === 'team' && (
          <div onClick={() => setModal(null)} className="fixed inset-0 z-[2000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div onClick={e => e.stopPropagation()} className="rm-surface rounded-2xl w-full max-w-md p-6 rm-modal space-y-3 text-xs">
              <div className="flex justify-between items-center mb-2">
                <h3 className="font-semibold text-base text-slate-900 dark:text-white">Deploy New Rescue Unit</h3>
                <button onClick={() => setModal(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="w-4 h-4" /></button>
              </div>
              <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Unit Name</label><input value={mtName} onChange={e => setMtName(e.target.value)} className="w-full rm-input p-2.5" placeholder="e.g. Fire Engine 3" /></div>
              <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Rescue Station Name</label><input value={mtStation} onChange={e => setMtStation(e.target.value)} className="w-full rm-input p-2.5" placeholder="e.g. Gulberg Rescue Station" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Team Lead Name</label><input value={mtLead} onChange={e => setMtLead(e.target.value)} className="w-full rm-input p-2.5" placeholder="e.g. Capt. Ali" /></div>
                <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Lead Phone</label><input value={mtPhone} onChange={e => setMtPhone(e.target.value)} className="w-full rm-input p-2.5 mono" placeholder="+92 300 ..." /></div>
              </div>
              <div><label className="text-slate-600 dark:text-slate-400 block mb-1">Base Location</label><select value={mtNode} onChange={e => setMtNode(e.target.value)} className="w-full rm-input p-2.5">{nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">Capabilities</label>
                <div className="grid grid-cols-2 gap-2">
                  {SKILLS.map(s => (
                    <label key={s} className="flex items-center gap-2 bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] rounded-xl p-2 cursor-pointer text-slate-800 dark:text-slate-200">
                      <input type="checkbox" checked={mtSkills.includes(s)} onChange={() => setMtSkills(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s])} className="accent-sky-500" /> {s}
                    </label>
                  ))}
                </div>
              </div>
              <button onClick={submitNewTeam} className="w-full py-2.5 bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 rounded-xl font-semibold transition">Deploy Unit</button>
            </div>
          </div>
        )}

        <TriageConfirmDialog plan={triagePlan} onSubmit={submitTriage} onCancel={() => setTriagePlan(null)} />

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
