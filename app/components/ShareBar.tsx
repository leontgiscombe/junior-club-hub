// How much of the game a child has had, as a bar with a mark at half: green
// from half up, amber under it. The number is always written beside it.
export default function ShareBar({ pct, className = "" }: { pct: number; className?: string }) {
  const low = pct < 50;
  return (
    <span aria-hidden="true" className={`relative block h-2.5 ${className}`}>
      <span className={`absolute inset-0 overflow-hidden rounded-full ${low ? "bg-amber-100 dark:bg-amber-400/15" : "bg-green-100 dark:bg-green-400/15"}`}>
        <span className={`block h-full rounded-r ${low ? "bg-amber-500" : "bg-green-600"}`} style={{ width: `${Math.min(Math.max(pct, 0), 100)}%` }} />
      </span>
      <span className="absolute -bottom-0.5 -top-0.5 left-1/2 w-0.5 -translate-x-1/2 bg-white dark:bg-[#1c1c1e]" />
    </span>
  );
}
