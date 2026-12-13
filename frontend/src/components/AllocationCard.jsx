// Greedy vs optimal (Hungarian) team allocation: comparison + switch.
export default function AllocationCard({ allocation, act }) {
  if (!allocation || !allocation.greedy) return null;
  const { strategy, greedy, optimal, saved_pct, saved_weighted_min, changed_incidents = [] } = allocation;

  const setStrategy = s => {
    if (s === strategy) return;
    act('/api/allocation/strategy', 'POST', { strategy: s },
      s === 'optimal' ? 'Switched to optimal (Hungarian) allocation' : 'Switched to greedy allocation', 'staff');
  };

  const Col = ({ title, d, active }) => (
    <div className={`rounded-xl p-3 border ${active ? 'border-sky-500/50 bg-sky-500/[0.08]' : 'border-slate-200 dark:border-white/[0.08]'}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
        {title}{active && <span className="ml-1.5 text-sky-600 dark:text-sky-300">· in use</span>}
      </div>
      <div className="mono text-lg font-bold text-slate-900 dark:text-white">{d.weighted_cost}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">priority-weighted cost</div>
      <div className="mono text-[11px] text-slate-600 dark:text-slate-300 mt-1.5">
        {d.total_eta_min} min total travel · {d.unskilled} unskilled · {d.unassigned} unassigned
      </div>
    </div>
  );

  return (
    <div className="rm-surface rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="font-semibold text-slate-900 dark:text-white text-sm">Team Allocation</h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Cost = priority weight × (travel minutes + skill penalty). Lower is better.
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-200 dark:border-white/[0.1] overflow-hidden text-xs">
          {[['optimal', 'Optimal (Hungarian)'], ['greedy', 'Greedy']].map(([k, label]) => (
            <button key={k} onClick={() => setStrategy(k)}
              className={`px-3 py-1.5 font-medium ${strategy === k ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Col title="Greedy (by priority)" d={greedy} active={strategy === 'greedy'} />
        <Col title="Optimal (Hungarian)" d={optimal} active={strategy === 'optimal'} />
      </div>
      <div className="text-[11px] mt-3 text-slate-600 dark:text-slate-400">
        {saved_weighted_min > 0
          ? <>Optimal saves <b className="text-emerald-600 dark:text-emerald-400">{saved_pct}%</b> ({saved_weighted_min} weighted min) and assigns a different team to {changed_incidents.length} incident(s).</>
          : <>Greedy already finds the optimal assignment for the current incidents.</>}
      </div>
    </div>
  );
}
