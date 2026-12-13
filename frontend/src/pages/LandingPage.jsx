import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BellRing,
  HeartHandshake,
  Map,
  BarChart3,
  Settings,
  ArrowRight,
  ArrowUpRight,
  Lock,
  ShieldCheck,
  Radio,
  Route,
  Ambulance,
  Building2,
  Clock,
  Activity,
} from 'lucide-react';
import TopNav from '../components/TopNav';
import TopoBackground from '../components/TopoBackground';
import AnimatedNumber from '../components/AnimatedNumber';
import Reveal from '../components/Reveal';

const handleCardGlow = (e) => {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
};

const THEATER_STAGES = [
  {
    id: 0,
    short: '01 · GPS Pin',
    title: 'Exact GPS pin auto-dispatched instantly',
    desc: 'Citizen pins exact GPS location & units auto-dispatch immediately with zero wait.',
    badge: 'AUTO-APPROVED · P93',
    badgeCls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    etaLabel: 'Launching Now',
  },
  {
    id: 1,
    short: '02 · Rescue',
    title: 'Rescue 1122 arrives first on scene',
    desc: 'Fire & rescue crews extract casualties first while single ambulances cover medical calls.',
    badge: '1122 EN ROUTE',
    badgeCls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
    etaLabel: '1122 ETA 4 min',
  },
  {
    id: 2,
    short: '03 · Detour',
    title: 'Blocked corridor bypasses smoothly',
    desc: 'Road closures reroute responding units across Lahore corridors from live GPS.',
    badge: 'DETOUR ACTIVE',
    badgeCls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    etaLabel: 'Alt Route +1.2 km',
  },
  {
    id: 3,
    short: '04 · Hospital',
    title: 'Continuous bed turnover keeps wards ready',
    desc: 'Auto-discharges free trauma beds periodically while ambulances deliver stabilized patients.',
    badge: 'WARD SYNCED',
    badgeCls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    etaLabel: 'Live Bed Sync',
  },
];

export default function LandingPage({ state, staffSession, refresh, theme, toggleTheme }) {
  const [stage, setStage] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => setStage(s => (s + 1) % THEATER_STAGES.length), 4400);
    return () => clearInterval(id);
  }, [paused]);

  const isStaff = Boolean(staffSession?.authenticated && ['admin', 'coordinator'].includes(staffSession.role));
  const stats = state?.stats || {};

  const activeCount = stats.active_dispatches ?? 0;
  const readyCount = stats.ready_units ?? 0;
  const totalTeams = stats.total_units ?? 0;
  const freeBeds = stats.free_beds ?? 0;
  const totalBeds = stats.total_beds ?? 0;
  const hospitalsCount = stats.hospitals_count ?? state?.hospitals?.length ?? 0;
  const blockedRoads = stats.roads_blocked ?? 0;
  const totalRoads = stats.roads_total ?? 0;
  const clearRoads = Math.max(0, totalRoads - blockedRoads);

  const fleetPct = totalTeams ? Math.round((readyCount / totalTeams) * 100) : 0;
  const bedPct = totalBeds ? Math.round((freeBeds / totalBeds) * 100) : 0;
  const curStage = THEATER_STAGES[stage];

  const previewHospitals = (state?.hospitals || [])
    .slice()
    .sort((a, b) => (b.total_beds - b.occupied_beds) - (a.total_beds - a.occupied_beds))
    .slice(0, 4);

  const directory = [
    {
      to: '/public',
      title: 'Public Emergency SOS & GPS Tracker',
      desc: 'Pin exact GPS location anywhere in Lahore, auto-dispatch instantly, and track arrival live.',
      restricted: false,
      icon: BellRing,
      badge: 'Open Access',
      badgeTone: 'text-rose-600 dark:text-rose-400',
    },
    {
      to: '/hospital',
      title: 'Hospital Bed & Trauma Console',
      desc: 'Live ER & trauma bed sync with automatic recovered-patient bed turnover.',
      restricted: false,
      icon: HeartHandshake,
      badge: 'Hospital Login',
      badgeTone: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      to: '/coordinator',
      title: 'Command Center',
      desc: 'Focused tactical map with layer filters, fullscreen mode, auto-dispatched queue & road controls.',
      restricted: true,
      icon: Map,
      badge: isStaff ? 'Authorized' : 'Staff Only',
      badgeTone: 'text-sky-600 dark:text-sky-400',
    },
    {
      to: '/management',
      title: 'Executive Analytics',
      desc: 'City-wide readiness metrics, response utilization, and incident trends.',
      restricted: true,
      icon: BarChart3,
      badge: isStaff ? 'Authorized' : 'Staff Only',
      badgeTone: 'text-indigo-600 dark:text-indigo-400',
    },
    {
      to: '/admin',
      title: 'Infrastructure Setup',
      desc: 'Configure Rescue 1122 & Fire stations, hospital directory, corridors, and credentials.',
      restricted: true,
      icon: Settings,
      badge: isStaff ? 'Authorized' : 'Staff Only',
      badgeTone: 'text-amber-600 dark:text-amber-400',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col grid-bg relative">
      <TopoBackground />
      <TopNav
        subtitle="Lahore Emergency Dispatch & Care Coordination"
        staffSession={staffSession}
        onStaffLogout={refresh}
        theme={theme}
        toggleTheme={toggleTheme}
      />

      <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-5 sm:px-8 space-y-16 pb-20">
        {/* Hero Section */}
        <section className="pt-10 lg:pt-14 grid lg:grid-cols-12 gap-10 lg:gap-10 items-center rm-anim">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2.5 px-3 py-1 rounded-full bg-slate-900/[0.04] dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.1] text-xs font-medium text-slate-700 dark:text-slate-300">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span>Lahore Emergency Network · Auto-Dispatch Active</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[3.2rem] font-extrabold tracking-[-0.035em] leading-[1.06] text-slate-900 dark:text-white">
              Coordinated emergency dispatch,{' '}
              <span className="text-sky-600 dark:text-sky-400">built for every second.</span>
            </h1>

            <p className="text-slate-600 dark:text-slate-300/85 text-base sm:text-[16.5px] leading-relaxed max-w-xl">
              Connecting citizens, {totalTeams || 22} Rescue 1122 &amp; Fire stations, and {hospitalsCount || 24} major hospitals across {totalRoads || 104} Lahore corridors with instant GPS dispatch.
            </p>

            {/* Single-row crisp CTA buttons */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 pt-1">
              <Link
                to="/public"
                className="group whitespace-nowrap px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[13px] font-semibold transition-all flex items-center gap-2 shadow-lg shadow-rose-600/25 active:scale-[0.98]"
              >
                <BellRing className="w-4 h-4" />
                <span>Report Emergency</span>
                <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              </Link>
              <Link
                to="/coordinator"
                className="whitespace-nowrap px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 text-[13px] font-semibold transition-all flex items-center gap-1.5 active:scale-[0.98]"
              >
                {!isStaff && <Lock className="w-3.5 h-3.5 opacity-80" />}
                <span>Command Center</span>
              </Link>
              <Link
                to="/hospital"
                className="whitespace-nowrap px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.15] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] text-[13px] font-semibold transition-all active:scale-[0.98]"
              >
                Hospital Portal
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11.5px] text-slate-500 dark:text-slate-400 pt-1">
              <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-rose-500" /> GPS Pin Auto-Dispatch</span>
              <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-sky-500" /> Smart 1-Ambulance EMS</span>
              <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Periodic Bed Turnover</span>
            </div>
          </div>

          {/* Cinematic Interactive Lahore Dispatch Preview Frame */}
          <div className="lg:col-span-6">
            <div
              onPointerMove={handleCardGlow}
              onMouseEnter={() => setPaused(true)}
              onMouseLeave={() => setPaused(false)}
              className="rm-surface rm-specular rm-card-glow rounded-3xl p-4 sm:p-5 space-y-3.5 rm-float"
            >
              {/* Window Top Chrome */}
              <div className="flex items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex items-center gap-1.5 px-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500/75" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400/75" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/75" />
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{curStage.title}</div>
                </div>
                <span className={`mono text-[10px] font-semibold px-2.5 py-0.5 rounded-full border flex-shrink-0 ${curStage.badgeCls}`}>
                  {curStage.badge}
                </span>
              </div>

              {/* Stylized Lahore Urban Tactical Map Canvas */}
              <div className="rounded-2xl bg-slate-900 dark:bg-[#040710] border border-slate-300/60 dark:border-white/[0.09] relative overflow-hidden shadow-inner">
                <svg className="w-full h-60 block" viewBox="0 0 500 230" fill="none">
                  <defs>
                    <pattern id="cityGrid" width="25" height="25" patternUnits="userSpaceOnUse">
                      <path d="M 25 0 L 0 0 0 25" fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
                    </pattern>
                    <radialGradient id="incGlow" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
                    </radialGradient>
                    <radialGradient id="hospGlow" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="#10b981" stopOpacity="0.32" />
                      <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
                    </radialGradient>
                  </defs>

                  <rect width="500" height="230" fill="url(#cityGrid)" />

                  {/* Stylized River Ravi & Canal Waterway */}
                  <path d="M -20 45 Q 110 15, 230 38 T 520 20" stroke="rgba(56,189,248,0.14)" strokeWidth="14" strokeLinecap="round" />
                  <path d="M 10 215 Q 180 185, 320 140 T 515 110" stroke="rgba(56,189,248,0.1)" strokeWidth="8" strokeLinecap="round" />

                  {/* Urban Arterial Roads */}
                  <path d="M 35 185 L 155 150 L 255 110 L 385 70 L 465 55" stroke="rgba(148,163,184,0.22)" strokeWidth="3.5" strokeLinecap="round" />
                  <path d="M 155 150 Q 210 198, 255 110" stroke="rgba(148,163,184,0.18)" strokeWidth="3" strokeLinecap="round" />
                  <path d="M 90 60 L 255 110 L 350 185" stroke="rgba(148,163,184,0.14)" strokeWidth="2.2" strokeLinecap="round" />

                  {/* Ambient Zone Halos */}
                  <circle cx="255" cy="110" r="56" fill="url(#incGlow)" />
                  <circle cx="420" cy="64" r="48" fill="url(#hospGlow)" />

                  {/* Active Rescue 1122 Route */}
                  <path
                    d={stage === 2 ? 'M 65 176 L 155 150 Q 210 198, 255 110' : 'M 65 176 L 155 150 L 255 110'}
                    stroke={stage === 2 ? '#f59e0b' : '#38bdf8'}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    className="rm-route-flow"
                  />

                  {/* Blocked Segment Warning (Stage 2) */}
                  {stage === 2 && (
                    <g>
                      <line x1="162" y1="147" x2="246" y2="114" stroke="#f43f5e" strokeWidth="3.2" strokeDasharray="6 6" />
                      <circle cx="204" cy="130" r="10" fill="#e11d48" stroke="#fecdd3" strokeWidth="1.8" />
                      <line x1="199" y1="130" x2="209" y2="130" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" />
                    </g>
                  )}

                  {/* Active Trauma Hospital Corridor */}
                  <path
                    d="M 420 64 L 330 88 L 255 110"
                    stroke="#10b981"
                    strokeWidth={stage === 3 ? '4' : '2.4'}
                    strokeOpacity={stage >= 1 ? '0.95' : '0.35'}
                    strokeLinecap="round"
                    className={stage >= 1 ? 'rm-route-flow' : ''}
                  />

                  {/* Animated 3D Rescue 1122 Fire Unit Silhouette */}
                  {stage >= 1 && (
                    <g>
                      <animateMotion
                        dur="3s"
                        repeatCount="indefinite"
                        rotate="auto"
                        path={stage === 2 ? 'M 65 176 L 155 150 Q 210 198, 255 110' : 'M 65 176 L 155 150 L 255 110'}
                      />
                      <rect x="-11" y="-6" width="22" height="12" rx="3.5" fill="#ef4444" stroke="#ffffff" strokeWidth="1.4" />
                      <rect x="4" y="-4" width="4" height="8" rx="1" fill="#7dd3fc" />
                      <circle cx="0" cy="-2.5" r="2" fill="#f87171" />
                      <circle cx="0" cy="2.5" r="2" fill="#38bdf8" />
                    </g>
                  )}

                  {/* Animated EMS Ambulance Silhouette */}
                  {stage === 3 && (
                    <g>
                      <animateMotion
                        dur="2.8s"
                        repeatCount="indefinite"
                        rotate="auto"
                        path="M 255 110 L 330 88 L 420 64"
                      />
                      <rect x="-10" y="-5.5" width="20" height="11" rx="3.5" fill="#ffffff" stroke="#10b981" strokeWidth="1.5" />
                      <path d="M-2 -2V2M-4 0H0" stroke="#e11d48" strokeWidth="1.8" strokeLinecap="round" />
                      <rect x="3" y="-3.5" width="4" height="7" rx="1" fill="#38bdf8" />
                    </g>
                  )}

                  {/* 1122 Station Marker */}
                  <rect x="49" y="160" width="32" height="32" rx="9" fill="#081120" stroke="#38bdf8" strokeWidth="2" />
                  <path d="M65 168V184M57 176H73" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" />
                  <text x="24" y="208" fill="#7dd3fc" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono">RESCUE 1122</text>

                  {/* Incident Radar Marker */}
                  <circle cx="255" cy="110" r="18" fill="rgba(244,63,94,0.22)">
                    <animate attributeName="r" values="10;24;10" dur="2s" repeatCount="indefinite" />
                    <animate attributeName="opacity" values="0.8;0.1;0.8" dur="2s" repeatCount="indefinite" />
                  </circle>
                  <circle cx="255" cy="110" r="8" fill="#f43f5e" stroke="#ffffff" strokeWidth="2.2" />
                  <rect x="211" y="75" width="88" height="17" rx="6" fill="rgba(6,9,16,0.9)" stroke="#f43f5e" strokeWidth="1" />
                  <text x="255" y="87" textAnchor="middle" fill="#fecdd3" fontSize="9" fontWeight="700" fontFamily="JetBrains Mono">INCIDENT ZONE</text>

                  {/* Trauma Hospital Marker */}
                  <rect x="404" y="48" width="32" height="32" rx="9" fill="#06221a" stroke="#10b981" strokeWidth="2" />
                  <path d="M420 56V72M412 64H428" stroke="#34d399" strokeWidth="2.4" strokeLinecap="round" />
                  <text x="366" y="96" fill="#6ee7b7" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono">TRAUMA WARD</text>
                </svg>

                {/* Live Floating Telemetry Pill Inside Map */}
                <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/85 backdrop-blur-md border border-white/10 text-[11px] text-slate-200">
                  <span className="flex items-center gap-2 truncate">
                    <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse flex-shrink-0" />
                    <span className="truncate">{curStage.desc}</span>
                  </span>
                  <span className="mono text-[10px] font-bold text-sky-300 flex-shrink-0">{curStage.etaLabel}</span>
                </div>
              </div>

              {/* Un-truncated 4-Tab Interactive Phase Selector */}
              <div className="grid grid-cols-4 gap-1.5">
                {THEATER_STAGES.map((st) => {
                  const active = st.id === stage;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStage(st.id)}
                      className={`px-2 py-2 rounded-xl border text-[11px] font-semibold transition-all text-center ${
                        active
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white shadow-sm'
                          : 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {st.short}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Live Readiness Strip */}
        <Reveal>
          <section className="py-7 border-y border-slate-200/90 dark:border-white/[0.08] grid grid-cols-2 md:grid-cols-4 gap-6">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Hospitals Online</div>
              <div className="text-2xl font-bold mono text-slate-900 dark:text-white mt-1">
                <AnimatedNumber value={hospitalsCount} /> <span className="text-xs font-normal text-slate-400">Lahore centers</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Trauma Beds Available</div>
              <div className="text-2xl font-bold mono text-emerald-600 dark:text-emerald-400 mt-1">
                <AnimatedNumber value={freeBeds} /> <span className="text-xs font-normal text-slate-400">/ {totalBeds}</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">1122 Units Ready</div>
              <div className="text-2xl font-bold mono text-sky-600 dark:text-sky-400 mt-1">
                <AnimatedNumber value={readyCount} /> <span className="text-xs font-normal text-slate-400">/ {totalTeams}</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Clear Corridors</div>
              <div className="text-2xl font-bold mono text-slate-900 dark:text-white mt-1">
                <AnimatedNumber value={clearRoads} /> <span className="text-xs font-normal text-slate-400">/ {totalRoads} roads</span>
              </div>
            </div>
          </section>
        </Reveal>

        {/* Flagship Operational Bento Showcase */}
        <Reveal delay={60}>
          <section className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">Operational Design</div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-1">
                  Built for coordinated urban emergency response
                </h2>
              </div>
            </div>

            <div className="grid lg:grid-cols-12 gap-5">
              {/* Showcase 1: Rescue-First Sequencing */}
              <div
                onPointerMove={handleCardGlow}
                className="lg:col-span-6 rm-surface rm-specular rm-surface-hover rm-card-glow rounded-3xl p-6 sm:p-7 space-y-5 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-sky-500/12 border border-sky-500/30 flex items-center justify-center text-sky-600 dark:text-sky-400">
                      <Ambulance className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">Rescue-First Ambulance Staging</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Synchronized arrival sequence across every incident</div>
                    </div>
                  </div>
                  <span className="mono text-[10.5px] px-2.5 py-0.5 rounded-full bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25">
                    {activeCount} Live
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    ['01', '1122 En Route', 'bg-sky-500', 'Immediate launch'],
                    ['02', 'Extraction', 'bg-amber-500', 'Hazards cleared'],
                    ['03', 'Amb Loading', 'bg-emerald-500', 'Safe handoff'],
                    ['04', 'Trauma Sync', 'bg-indigo-500', 'Bed reserved'],
                  ].map(([num, label, dot, sub]) => (
                    <div key={num} className="rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="mono text-[10px] font-bold text-slate-500 dark:text-slate-400">{num}</span>
                        <span className={`w-2 h-2 rounded-full ${dot}`} />
                      </div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">{label}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">{sub}</div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 pt-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-sky-500" /> City Fleet Readiness
                    </span>
                    <span className="mono font-semibold text-sky-600 dark:text-sky-400">{fleetPct}% ({readyCount}/{totalTeams})</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-white/[0.07] overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 rm-progress-bar transition-all duration-700" style={{ width: `${fleetPct}%` }} />
                  </div>
                </div>
              </div>

              {/* Showcase 2: Live Lahore Trauma Capacity Feed */}
              <div
                onPointerMove={handleCardGlow}
                className="lg:col-span-6 rm-surface rm-specular rm-surface-hover rm-card-glow rounded-3xl p-6 sm:p-7 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">Live Trauma Hospital Readiness</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Continuous intake telemetry across {hospitalsCount} Lahore hospitals</div>
                    </div>
                  </div>
                  <span className="mono text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border border-emerald-500/25 px-2.5 py-0.5 rounded-full">
                    {bedPct}% Free
                  </span>
                </div>

                <div className="space-y-2.5">
                  {previewHospitals.length > 0 ? previewHospitals.map(h => {
                    const free = Math.max(0, h.total_beds - h.occupied_beds);
                    const freeShare = h.total_beds ? Math.round((free / h.total_beds) * 100) : 0;
                    return (
                      <div key={h.id} className="rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200/80 dark:border-white/[0.07] px-3.5 py-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white truncate">{h.name}</span>
                          <span className="mono font-bold text-emerald-600 dark:text-emerald-400 flex-shrink-0">{free} free</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.07] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all duration-700"
                            style={{ width: `${freeShare}%` }}
                          />
                        </div>
                      </div>
                    );
                  }) : (
                    <div className="text-xs text-slate-500 py-8 text-center">Synchronizing hospital capacity...</div>
                  )}
                </div>

                <div className="pt-1 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span className="flex items-center gap-1.5"><Route className="w-3.5 h-3.5 text-amber-500" /> Active Corridors Clear</span>
                  <span className="mono font-bold text-slate-900 dark:text-white">{clearRoads}/{totalRoads}</span>
                </div>
              </div>
            </div>
          </section>
        </Reveal>

        {/* Architectural Workspace Directory */}
        <Reveal delay={100}>
          <section className="space-y-6">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Workspaces</div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white mt-1">Select your portal</h2>
              </div>
              <span className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-emerald-500" /> Role-protected operations
              </span>
            </div>

            <div className="rm-surface rm-specular rounded-3xl divide-y divide-slate-200 dark:divide-white/[0.08] overflow-hidden">
              {directory.map(row => {
                const Icon = row.icon;
                return (
                  <Link
                    key={row.to}
                    to={row.to}
                    className="group px-5 sm:px-7 py-5 hover:bg-slate-50 dark:hover:bg-white/[0.03] transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start sm:items-center gap-4 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.09] flex items-center justify-center text-slate-700 dark:text-slate-200 flex-shrink-0 group-hover:scale-105 transition-transform">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">{row.title}</span>
                          <span className={`text-[11px] font-semibold ${row.badgeTone}`}>{row.badge}</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{row.desc}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white transition flex-shrink-0 pl-14 sm:pl-0">
                      {row.restricted && !isStaff && <Lock className="w-3.5 h-3.5" />}
                      <span>Open Portal</span>
                      <ArrowUpRight className="w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        </Reveal>
      </main>

      <footer className="relative z-10 border-t border-slate-200/80 dark:border-white/[0.07] py-6 px-6 bg-white/70 dark:bg-[#05070c]/80 backdrop-blur-md">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>RescueMind AI · Lahore Emergency Response &amp; Care Coordination</span>
          <span>Noor Abdullah · Muhammad Qais Shah · Abdul Rehman Hashmi · Abdullah Mubeen</span>
        </div>
      </footer>
    </div>
  );
}
