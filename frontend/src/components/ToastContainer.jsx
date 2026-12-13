import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

const KIND_META = {
  ok: {
    Icon: CheckCircle2,
    iconBox: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    badgeCls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    accentBar: 'bg-emerald-500 dark:bg-emerald-400',
    title: 'Confirmed',
  },
  warn: {
    Icon: AlertTriangle,
    iconBox: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    badgeCls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
    accentBar: 'bg-amber-500 dark:bg-amber-400',
    title: 'Route Update',
  },
  err: {
    Icon: XCircle,
    iconBox: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    badgeCls: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
    accentBar: 'bg-rose-500 dark:bg-rose-400',
    title: 'Alert',
  },
  info: {
    Icon: Info,
    iconBox: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    badgeCls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
    accentBar: 'bg-sky-500 dark:bg-sky-400',
    title: 'Network Sync',
  },
};

export default function ToastContainer({ toasts, onDismiss }) {
  const visible = toasts.slice(-3);

  return (
    <div className="fixed top-16 right-4 z-[9999] space-y-2.5 w-[360px] max-w-[calc(100vw-2rem)] pointer-events-none">
      {visible.map(t => {
        const meta = KIND_META[t.kind] || KIND_META.ok;
        const Icon = meta.Icon;
        return (
          <div
            key={t.id}
            className="relative overflow-hidden rm-glass rm-specular rounded-2xl p-3.5 text-slate-900 dark:text-slate-100 rm-toast pointer-events-auto"
          >
            <div className="flex items-start gap-3">
              <div className={`w-8 h-8 rounded-xl border flex items-center justify-center flex-shrink-0 mt-0.5 ${meta.iconBox}`}>
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[9.5px] mono uppercase tracking-wider px-2 py-0.5 rounded-full border font-semibold ${meta.badgeCls}`}>
                    {t.title || meta.title}
                  </span>
                  {onDismiss && (
                    <button
                      onClick={() => onDismiss(t.id)}
                      className="text-slate-400 hover:text-slate-900 dark:hover:text-white transition p-0.5 rounded"
                      aria-label="Dismiss notification"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white leading-snug mt-1.5">
                  {t.msg}
                </div>
                {Array.isArray(t.details) && t.details.length > 0 && (
                  <ul className="mt-2 pt-2 border-t border-slate-200 dark:border-white/[0.08] space-y-1 text-[11px] text-slate-600 dark:text-slate-300 max-h-24 overflow-y-auto">
                    {t.details.slice(0, 4).map((line, i) => (
                      <li key={i} className="flex items-start gap-1.5 leading-snug">
                        <span className={`w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0 ${meta.accentBar}`} />
                        <span className="truncate whitespace-normal">{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <div className={`absolute bottom-0 left-0 right-0 h-[2px] ${meta.accentBar} opacity-75 rm-toast-bar`} />
          </div>
        );
      })}
    </div>
  );
}
