import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Chart from 'chart.js/auto';
import { ArrowUpDown, RefreshCw } from 'lucide-react';
import TopNav from '../components/TopNav';
import TopoBackground from '../components/TopoBackground';
import IncidentIcon from '../components/IncidentIcon';
import AnimatedNumber from '../components/AnimatedNumber';
import StaffLoginGate from '../components/StaffLoginGate';

export default function ManagementAnalytics({ state, staffSession, refresh, syncAll, toast, theme = 'dark', toggleTheme = null }) {
  const [planSort, setPlanSort] = useState('rank');
  const refTypes = useRef(null);
  const refStatus = useRef(null);
  const refHosp = useRef(null);
  const refPrio = useRef(null);
  const charts = useRef([]);

  useEffect(() => {
    if (!state || !state.authenticated_staff) return;
    charts.current.forEach(c => c.destroy());
    charts.current = [];

    const isDark = theme === 'dark';
    const tickCol = isDark ? '#94a3b8' : '#475569';
    const gridCol = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.08)';

    const typeCounts = {};
    (state.reports || []).forEach(r => {
      String(r.incident_type || '').split('+').map(s => s.trim()).filter(Boolean).forEach(sub => {
        typeCounts[sub] = (typeCounts[sub] || 0) + 1;
      });
    });

    if (refTypes.current) {
      charts.current.push(new Chart(refTypes.current.getContext('2d'), {
        type: 'doughnut',
        data: { labels: Object.keys(typeCounts), datasets: [{ data: Object.values(typeCounts), backgroundColor: ['#f43f5e','#38bdf8','#10b981','#fbbf24','#a78bfa','#fb923c','#f472b6'], borderWidth: 0, hoverOffset: 6 }] },
        options: { cutout: '66%', responsive: true, plugins: { legend: { position: 'bottom', labels: { color: tickCol, font: { size: 10 }, padding: 12 } } } },
      }));
    }

    const sc = { approved: 0, resolved: 0, rejected: 0 };
    (state.reports || []).forEach(r => {
      const k = r.status === 'pending' ? 'approved' : r.status;
      sc[k] = (sc[k] || 0) + 1;
    });
    if (refStatus.current) {
      charts.current.push(new Chart(refStatus.current.getContext('2d'), {
        type: 'bar',
        data: { labels: ['Auto-Dispatched','Resolved','Cancelled'], datasets: [{ data: [sc.approved, sc.resolved, sc.rejected], backgroundColor: ['#10b981','#38bdf8','#f43f5e'], borderRadius: 6 }] },
        options: {
          responsive: true,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: tickCol, font: { size: 10 } }, grid: { display: false } },
            y: { beginAtZero: true, ticks: { color: tickCol, stepSize: 1 }, grid: { color: gridCol } },
          },
        },
      }));
    }

    if (refHosp.current) {
      charts.current.push(new Chart(refHosp.current.getContext('2d'), {
        type: 'bar',
        data: {
          labels: (state.hospitals || []).map(h => h.name.replace(' Hospital', '').replace(' Teaching', '')),
          datasets: [
            { label: 'Occupied', data: (state.hospitals || []).map(h => h.occupied_beds), backgroundColor: '#f43f5e', borderRadius: 5 },
            { label: 'Free', data: (state.hospitals || []).map(h => Math.max(0, h.total_beds - h.occupied_beds)), backgroundColor: '#10b981', borderRadius: 5 },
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
      }));
    }

    const high = (state.plan || []).filter(p => p.score >= 75).length;
    const med = (state.plan || []).filter(p => p.score >= 50 && p.score < 75).length;
    const low = (state.plan || []).filter(p => p.score < 50).length;
    if (refPrio.current) {
      charts.current.push(new Chart(refPrio.current.getContext('2d'), {
        type: 'doughnut',
        data: { labels: ['Critical (>=75)','Elevated (50-74)','Standard (<50)'], datasets: [{ data: [high, med, low], backgroundColor: ['#f43f5e','#f59e0b','#10b981'], borderWidth: 0, hoverOffset: 6 }] },
        options: { cutout: '66%', responsive: true, plugins: { legend: { position: 'bottom', labels: { color: tickCol, font: { size: 11 } } } } },
      }));
    }

    return () => { charts.current.forEach(c => c.destroy()); charts.current = []; };
  }, [state, theme]);

  const reports = state?.reports || [];
  const plan = state?.plan || [];
  const teams = state?.teams || [];
  const hospitals = state?.hospitals || [];
  const roads = state?.roads || [];
  const freeBeds = hospitals.reduce((a, h) => a + Math.max(0, h.total_beds - h.occupied_beds), 0);
  const totalBeds = hospitals.reduce((a, h) => a + h.total_beds, 0);

  const sortedPlan = useMemo(() => {
    return [...plan].sort((a, b) => {
      if (planSort === 'eta') return (a.team_route?.eta_min ?? 999) - (b.team_route?.eta_min ?? 999);
      if (planSort === 'people') return b.incident.people - a.incident.people;
      return a.rank - b.rank;
    });
  }, [plan, planSort]);

  return (
    <StaffLoginGate staffSession={staffSession} portalName="Executive Analytics" onAuthenticated={syncAll} toast={toast} theme={theme} toggleTheme={toggleTheme}>
      <div className="min-h-screen flex flex-col grid-bg relative">
        <TopoBackground />
        <TopNav subtitle="Executive Analytics & Operations KPIs" staffSession={staffSession} onStaffLogout={syncAll} theme={theme} toggleTheme={toggleTheme} />

        <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-7 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Executive Management Overview</h1>
              <p className="text-xs text-slate-600 dark:text-slate-400">System-wide incident KPIs, fleet readiness, hospital bed turnover &amp; replan audit log</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={refresh} className="text-xs px-3.5 py-2 bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 rounded-xl font-semibold transition flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
              <Link to="/coordinator" className="text-xs px-3.5 py-2 bg-slate-100 dark:bg-white/[0.05] hover:bg-slate-200 dark:hover:bg-white/[0.1] border border-slate-200 dark:border-white/[0.08] rounded-xl text-slate-800 dark:text-slate-200 font-semibold transition">Open Map</Link>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              [plan.length, 'Active', 'Auto-dispatched', 'bg-rose-500', ''],
              [reports.length, 'Total SOS', 'Instant approval', 'bg-indigo-500', ''],
              [reports.filter(r => r.status === 'resolved').length, 'Resolved', 'Completed', 'bg-emerald-500', ''],
              [teams.filter(t => t.available).length, 'Stations', `of ${teams.length} ready`, 'bg-sky-500', `/${teams.length}`],
              [freeBeds, 'Beds Free', `of ${totalBeds} beds`, 'bg-teal-500', ''],
              [roads.filter(r => r.blocked).length, 'Blocked', `of ${roads.length} roads`, 'bg-orange-500', ''],
            ].map(([val, label, sub, dot, suf], idx) => (
              <div key={label} className={`rm-surface rm-specular rm-surface-hover rm-card-glow rounded-2xl p-4 rm-anim stagger-${idx + 1}`}>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                  <span className="uppercase tracking-wider font-semibold">{label}</span>
                  <span className={`w-2 h-2 rounded-full ${dot}`} />
                </div>
                <div className="text-2xl font-bold mono text-slate-900 dark:text-white"><AnimatedNumber value={val} suffix={suf} /></div>
                <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>
              </div>
            ))}
          </div>

          <div className="grid md:grid-cols-3 gap-5">
            <div className="rm-surface rounded-3xl p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">Incidents by Type</h3>
              <canvas ref={refTypes} height="220" />
            </div>
            <div className="rm-surface rounded-3xl p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">Reports by Status</h3>
              <canvas ref={refStatus} height="220" />
            </div>
            <div className="rm-surface rounded-3xl p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">Major Hospital Capacity ({hospitals.length})</h3>
              <canvas ref={refHosp} height="220" />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            <div className="rm-surface rounded-3xl p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">Fleet Readiness by Skill</h3>
              <div className="space-y-3.5">
                {[['fire','Fire Suppression'],['rescue','Search & Rescue'],['water','Water Rescue'],['medical','Medical Trauma']].map(([sk, label]) => {
                  const total = teams.filter(t => t.skills?.includes(sk)).length;
                  const avail = teams.filter(t => t.skills?.includes(sk) && t.available).length;
                  const pct = total > 0 ? Math.round(avail / total * 100) : 0;
                  return (
                    <div key={sk}>
                      <div className="flex justify-between text-xs mb-1.5">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{label}</span>
                        <span className="mono text-slate-500 dark:text-slate-400">{avail}/{total} ready ({pct}%)</span>
                      </div>
                      <div className="w-full bg-slate-200 dark:bg-white/[0.06] rounded-full h-2 overflow-hidden">
                        <div className={`h-2 rounded-full rm-progress-bar ${pct >= 75 ? 'bg-emerald-500' : pct >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rm-surface rounded-3xl p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">Priority Distribution</h3>
              <canvas ref={refPrio} height="190" />
            </div>
          </div>

          <div className="rm-surface rounded-3xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-white/[0.07] flex flex-wrap justify-between items-center gap-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Active Response Plan</h3>
              <div className="flex items-center gap-2 text-xs">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
                <select value={planSort} onChange={e => setPlanSort(e.target.value)} className="rm-input px-2.5 py-1 text-xs">
                  <option value="rank">Sort: Priority Rank</option>
                  <option value="eta">Fastest ETA</option>
                  <option value="people">Most Casualties</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[11px] mono text-slate-500 uppercase bg-slate-50 dark:bg-white/[0.02] border-b border-slate-200 dark:border-white/[0.07]">
                    <th className="px-4 py-3 text-left">Rank</th>
                    <th className="px-4 py-3 text-left">Tracking</th>
                    <th className="px-4 py-3 text-left">Incident</th>
                    <th className="px-4 py-3 text-left">Location</th>
                    <th className="px-4 py-3 text-left">Score</th>
                    <th className="px-4 py-3 text-left">People</th>
                    <th className="px-4 py-3 text-left">Assigned Unit</th>
                    <th className="px-4 py-3 text-left">ETA</th>
                    <th className="px-4 py-3 text-left">Hospital</th>
                    <th className="px-4 py-3 text-left">Beds</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/[0.05]">
                  {!sortedPlan.length ? (
                    <tr><td colSpan={10} className="px-4 py-8 text-center text-slate-500">No active incidents</td></tr>
                  ) : sortedPlan.map(p => (
                    <tr key={p.incident.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02] transition">
                      <td className="px-4 py-3 mono font-semibold text-slate-500 dark:text-slate-400">#{p.rank}</td>
                      <td className="px-4 py-3 mono text-sky-700 dark:text-sky-300 font-semibold">{p.incident.tracking_id || `#${p.incident.id}`}</td>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-white flex items-center gap-2"><IncidentIcon type={p.incident.incident_type} size="sm" />{p.incident.incident_type}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{p.incident.location}</td>
                      <td className={`px-4 py-3 mono font-bold ${p.score >= 75 ? 'text-rose-600 dark:text-rose-400' : p.score >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{p.score}</td>
                      <td className="px-4 py-3 mono text-slate-700 dark:text-slate-300">{p.incident.people}</td>
                      <td className="px-4 py-3 text-sky-700 dark:text-sky-400 font-medium">{p.team ? p.team.name : '—'}{p.support_team ? ` + ${p.support_team.name}` : ''}</td>
                      <td className="px-4 py-3 mono text-slate-700 dark:text-slate-300">{p.team_route ? `${p.team_route.eta_min}m` : '—'}</td>
                      <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400 font-medium">{p.hospitals?.length > 1 ? `${p.hospitals.length} Hospitals` : p.hospital ? p.hospital.name : '—'}</td>
                      <td className="px-4 py-3 mono text-slate-700 dark:text-slate-300">{p.hospital ? p.hospital.reserved : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rm-surface rounded-3xl p-6">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-4 pb-3 border-b border-slate-200 dark:border-white/[0.07]">System Event, Bed Turnover &amp; Replanning Timeline</h3>
            {state?.log?.length ? (
              <div className="border-l border-slate-200 dark:border-white/[0.1] ml-2 pl-5 space-y-2.5 max-h-64 overflow-y-auto text-xs pr-1">
                {state.log.slice(0, 25).map(l => {
                  const msg = l.message || '';
                  const isTurnover = msg.includes('[Bed Turnover]') || msg.includes('discharged');
                  const isAdmit = msg.includes('admitted') || msg.includes('resolved');
                  const isWarn = msg.includes('blocked') || msg.includes('updated') || msg.includes('rerouted');
                  const dotCol = isTurnover ? 'bg-teal-500' : isAdmit ? 'bg-emerald-500' : isWarn ? 'bg-amber-500' : 'bg-sky-500';
                  const tag = isTurnover ? 'BED FREED' : isAdmit ? 'ADMISSION' : isWarn ? 'DETOUR' : 'AUTO-DISPATCH';
                  const tagCls = isTurnover
                    ? 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/25'
                    : isAdmit
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                    : isWarn
                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
                    : 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25';
                  return (
                    <div key={l.id} className="relative bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/[0.06] rounded-xl px-3.5 py-2.5">
                      <span className={`absolute -left-[25px] top-3.5 w-2 h-2 rounded-full ${dotCol}`} />
                      <div className="flex items-center justify-between gap-2">
                        <span className={`mono text-[9.5px] uppercase px-2 py-0.5 rounded-full border font-semibold ${tagCls}`}>{tag}</span>
                        <span className="mono text-[10.5px] text-slate-500 dark:text-slate-400">{l.created_at}</span>
                      </div>
                      <div className="text-slate-800 dark:text-slate-200 mt-1">{msg}</div>
                    </div>
                  );
                })}
              </div>
            ) : <div className="text-slate-500 text-center py-4 text-xs">No replanning events recorded yet</div>}
          </div>
        </main>
      </div>
    </StaffLoginGate>
  );
}
