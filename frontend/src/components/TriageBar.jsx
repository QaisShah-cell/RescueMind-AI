// Shows where every affected person goes: START triage split + transport status.
// The look depends on how reliable the numbers are:
//   estimate  -> faded + striped bar, "Estimated"
//   caller    -> faded bar, "From caller"
//   confirmed -> solid bar, "Confirmed on scene ✓"
const SOURCE = {
  estimate: { label: 'Estimated', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30', faded: true, striped: true },
  caller: { label: 'From caller', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30', faded: true, striped: false },
  confirmed: { label: 'Confirmed on scene ✓', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30', faded: false, striped: false },
};

const STRIPES = {
  backgroundImage: 'repeating-linear-gradient(135deg, rgba(255,255,255,0.35) 0 4px, transparent 4px 8px)',
};

export default function TriageBar({ plan, compact = false, onConfirm = null }) {
  const t = plan?.triage;
  const total = plan?.incident?.people || 0;
  if (!t || total <= 0) return null;

  const src = SOURCE[t.source] || SOURCE.estimate;
  const admitted = plan.admitted || 0;
  const waiting = plan.waiting_for_bed || 0;
  const inTransport = (plan.hospitals || []).reduce((a, h) => a + (h.reserved || 0), 0);
  const seg = (n, cls) => (n > 0
    ? <div className={cls} style={{ width: `${(n / total) * 100}%`, ...(src.striped ? STRIPES : {}) }} />
    : null);
  const est = t.estimate;

  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-2">
        <span className={`mono text-[10px] font-semibold px-2 py-0.5 rounded-full border ${src.cls}`}>{src.label}</span>
        {onConfirm && (
          <button
            onClick={() => onConfirm(plan)}
            className="text-[10.5px] font-semibold px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition"
          >
            {t.source === 'confirmed' ? 'Edit triage' : 'Confirm triage'}
          </button>
        )}
      </div>
      <div className={`flex h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.06] ${src.faded ? 'opacity-60' : ''}`}>
        {seg(t.critical, 'bg-rose-500')}
        {seg(t.serious, 'bg-amber-400')}
        {seg(t.minor, 'bg-emerald-500')}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
        <span><b className="text-rose-600 dark:text-rose-400">{t.critical}</b> critical</span>
        <span><b className="text-amber-600 dark:text-amber-300">{t.serious}</b> serious</span>
        <span><b className="text-emerald-600 dark:text-emerald-400">{t.minor}</b> minor (treated on scene)</span>
      </div>
      {est && t.source !== 'estimate' && (
        <div className="text-[10.5px] text-slate-500 dark:text-slate-500">
          AI estimate was {est.critical} / {est.serious} / {est.minor}
          {t.trapped ? ` · caller reports ${t.trapped} trapped` : ''}
        </div>
      )}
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
