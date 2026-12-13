import React from 'react';

export default function TopoBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
      <div className="hidden dark:block absolute -top-44 left-[15%] w-[680px] h-[680px] rounded-full bg-sky-500/[0.09] blur-[150px]" />
      <div className="hidden dark:block absolute top-[22%] -right-36 w-[560px] h-[560px] rounded-full bg-emerald-500/[0.07] blur-[150px]" />
      <div className="hidden dark:block absolute -bottom-40 left-[5%] w-[540px] h-[540px] rounded-full bg-rose-500/[0.06] blur-[140px]" />

      <svg
        className="w-full h-full opacity-25 dark:opacity-65 topo-breathe"
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="topoGradA" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.45" />
            <stop offset="50%" stopColor="#10b981" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.24" />
          </linearGradient>
          <linearGradient id="topoGradB" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#0284c7" stopOpacity="0.30" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.20" />
          </linearGradient>
        </defs>

        <path className="topo-line" d="M-80 140 C 200 50, 440 240, 740 135 C 1040 30, 1220 210, 1520 100" stroke="url(#topoGradA)" strokeWidth="1.4" />
        <path className="topo-line-slow" d="M-60 215 C 220 120, 470 310, 770 205 C 1070 100, 1260 280, 1530 180" stroke="url(#topoGradB)" strokeWidth="1.15" />
        <path className="topo-line" d="M-90 320 C 260 220, 500 420, 810 295 C 1100 185, 1290 370, 1520 270" stroke="url(#topoGradA)" strokeWidth="1.25" />
        <path className="topo-line-slow" d="M-60 460 C 230 350, 520 550, 840 430 C 1150 310, 1290 500, 1540 390" stroke="url(#topoGradB)" strokeWidth="1.1" />
        <path className="topo-line" d="M-70 610 C 240 500, 540 690, 870 570 C 1160 460, 1310 640, 1540 530" stroke="url(#topoGradA)" strokeWidth="1.25" />

        <ellipse cx="1080" cy="270" rx="230" ry="135" stroke="rgba(14,165,233,0.22)" strokeWidth="1.05" className="topo-line" />
        <ellipse cx="1080" cy="270" rx="165" ry="95" stroke="rgba(16,185,129,0.24)" strokeWidth="1.05" className="topo-line-slow" />
        <ellipse cx="1080" cy="270" rx="100" ry="58" stroke="rgba(14,165,233,0.30)" strokeWidth="1.05" />
      </svg>
    </div>
  );
}
