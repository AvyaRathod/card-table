/** What cards are worth, shown with the cards themselves: `[['K', 'Q', 'J'], '10']` = K, Q and J fanned out, then "10". */
export function PointsKey({ label, items }: { /** The same in words, for screen readers. */ label: string; items: readonly (readonly [ranks: readonly string[], worth: string])[] }) {
  return (
    <ul className="card-worth" role="img" aria-label={label}>
      {items.map(([ranks, worth]) => (
        <li key={ranks.join()}>
          <span className="worth-fan">
            {ranks.map((r, i) => (
              <i key={i} className={i % 2 ? 'red' : undefined}>
                {r}
              </i>
            ))}
          </span>
          <b>{worth}</b>
        </li>
      ))}
    </ul>
  );
}
