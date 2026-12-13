// Shows where every affected person goes: START triage split + transport status.
export default function TriageBar({ plan, compact = false }) {
  const t = plan?.triage;
  const total = plan?.incident?.people || 0;
  if (!t || total <= 0) return null;

  const admitted = plan.admitted || 0;
  const waiting = plan.waiting_for_bed || 0;
  const inTransport = (plan.hospitals || []).reduce((a, h) => a + (h.reserved || 0), 0);
  const seg = (n, cls) => (n > 0 ? <div className={cls} style={{ width: `${(n / total) * 100}%` }} /> : null);

  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.06]">
        {seg(t.critical, 'bg-rose-500')}
        {seg(t.serious, 'bg-amber-400')}
        {seg(t.minor, 'bg-emerald-500')}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
        <span><b className="text-rose-600 dark:text-rose-400">{t.critical}</b> critical</span>
        <span><b className="text-amber-600 dark:text-amber-300">{t.serious}</b> serious</span>
        <span><b className="text-emerald-600 dark:text-emerald-400">{t.minor}</b> minor (treated on scene)</span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] mono text-slate-600 dark:text-slate-400">
        {admitted > 0 && <span className="text-emerald-700 dark:text-emerald-300">{admitted} admitted</span>}
        {inTransport > 0 && (
          <span className="text-sky-700 dark:text-sky-300">
            {inTransport} to hospital · {plan.ambulances} amb · ~{plan.transport_min} min
          </span>
        )}
        {waiting > 0 && <span className="text-rose-600 dark:text-rose-400 font-semibold">{waiting} waiting for a bed</span>}
      </div>
    </div>
  );
}
