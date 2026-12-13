import React from 'react';
import { Flame, Waves, Building2, Activity, Mountain, Car, HeartPulse, AlertTriangle } from 'lucide-react';

const ICON_MAP = {
  'Fire': { Icon: Flame, cls: 'text-rose-400 bg-rose-500/15 border-rose-500/30' },
  'Flood': { Icon: Waves, cls: 'text-sky-400 bg-sky-500/15 border-sky-500/30' },
  'Building Collapse': { Icon: Building2, cls: 'text-amber-400 bg-amber-500/15 border-amber-500/30' },
  'Earthquake': { Icon: Activity, cls: 'text-orange-400 bg-orange-500/15 border-orange-500/30' },
  'Landslide': { Icon: Mountain, cls: 'text-yellow-400 bg-yellow-500/15 border-yellow-500/30' },
  'Road Accident': { Icon: Car, cls: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30' },
  'Medical Emergency': { Icon: HeartPulse, cls: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30' },
};

export default function IncidentIcon({ type, size = 'sm' }) {
  const parts = String(type || '').split('+').map(s => s.trim()).filter(Boolean);
  const primary = parts[0] || '';
  const cfg = ICON_MAP[primary] || { Icon: AlertTriangle, cls: 'text-rose-400 bg-rose-500/15 border-rose-500/30' };
  const Icon = cfg.Icon;
  const box = size === 'md' ? 'w-9 h-9 rounded-xl' : size === 'lg' ? 'w-11 h-11 rounded-xl' : 'w-7 h-7 rounded-lg';
  const ic = size === 'md' ? 'w-4 h-4' : size === 'lg' ? 'w-5 h-5' : 'w-3.5 h-3.5';

  return (
    <span className={`relative inline-flex items-center justify-center border flex-shrink-0 ${box} ${cfg.cls}`}>
      <Icon className={ic} />
      {parts.length > 1 && (
        <span className="absolute -bottom-1 -right-1 px-1 rounded-full bg-amber-500 text-slate-950 font-bold mono text-[8.5px] leading-tight border border-[#07090e]">
          +{parts.length - 1}
        </span>
      )}
    </span>
  );
}
