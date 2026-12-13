import React, { useEffect, useState } from 'react';
import { ClipboardCheck, X } from 'lucide-react';

// Dispatcher enters the real START triage counts radioed in by the team on scene.
export default function TriageConfirmDialog({ plan, onSubmit, onCancel }) {
  const [vals, setVals] = useState({ critical: 0, serious: 0, minor: 0 });

  useEffect(() => {
    if (plan?.triage) {
      setVals({ critical: plan.triage.critical, serious: plan.triage.serious, minor: plan.triage.minor });
    }
  }, [plan]);

  if (!plan) return null;
  const num = v => Math.max(0, parseInt(v, 10) || 0);
  const total = vals.critical + vals.serious + vals.minor;
  const fields = [
    ['critical', 'Critical (red)', 'Not breathing well, unconscious, severe bleeding', 'text-rose-600 dark:text-rose-400'],
    ['serious', 'Serious (yellow)', 'Cannot walk but stable', 'text-amber-600 dark:text-amber-300'],
    ['minor', 'Minor (green)', 'Walking wounded, treated on scene', 'text-emerald-600 dark:text-emerald-400'],
  ];

  return (
    <div onClick={onCancel} className="fixed inset-0 z-[3000] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div onClick={e => e.stopPropagation()} className="rm-surface rm-specular rounded-2xl w-full max-w-md p-5 sm:p-6 space-y-4 rm-modal">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 flex-shrink-0">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Confirm triage on scene</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {plan.incident.incident_type} at {plan.incident.location} — enter the real counts from the rescue team.
              </p>
            </div>
          </div>
          <button type="button" onClick={onCancel} className="text-slate-400 hover:text-slate-800 dark:hover:text-white p-1 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          {fields.map(([key, label, hint, color]) => (
            <label key={key} className="flex items-center justify-between gap-3">
              <span>
                <span className={`block text-xs font-semibold ${color}`}>{label}</span>
                <span className="block text-[10.5px] text-slate-500">{hint}</span>
              </span>
              <input
                type="number" min="0" value={vals[key]}
                onChange={e => setVals(v => ({ ...v, [key]: num(e.target.value) }))}
                className="w-24 rm-input px-3 py-2 text-sm mono text-right"
              />
            </label>
          ))}
        </div>

        <div className="text-[11px] text-slate-600 dark:text-slate-400 border-t border-slate-200 dark:border-white/[0.08] pt-3">
          Total people: <b className="mono">{total}</b> (was {plan.incident.people}) · Need hospital: <b className="mono">{vals.critical + vals.serious}</b> (was {plan.triage.hospital_needed})
        </div>

        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
            Cancel
          </button>
          <button
            type="button"
            disabled={total === 0}
            onClick={() => onSubmit(plan, vals)}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40"
          >
            Confirm &amp; replan
          </button>
        </div>
      </div>
    </div>
  );
}
