/** Shown the moment a link is tapped, while the next page's data loads. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse">
      <div className="mb-5 h-8 w-40 rounded-xl bg-line/70" />
      <div className="mb-4 h-32 rounded-2xl bg-line/60" />
      <div className="mb-4 h-24 rounded-2xl bg-line/50" />
      <div className="h-24 rounded-2xl bg-line/40" />
    </div>
  );
}
