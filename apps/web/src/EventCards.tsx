import { useEffect, useRef, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import type { Summary } from "../../../packages/contracts/src/tournament";
import { Mark } from "./identity";
import { moveChoice } from "./ui";

export type EventFilter = {
  label: string;
  test: (t: Summary) => boolean;
};
// "eclair" finds "Éclair", however the accent was typed.
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
// Kept on the history entry so Back returns to the same results.
type View = { query: string; active: string; limit: number; opened?: string };
function remember(view: Partial<View>) {
  history.replaceState(
    { ...history.state, events: { ...history.state?.events, ...view } },
    "",
  );
}
export function EventCards({
  items,
  filters,
  describe,
  state,
  to,
  noun,
}: {
  items: Summary[];
  filters: EventFilter[];
  describe: (t: Summary) => string;
  state: (t: Summary) => { text: string; tone: "on" | "off" | "action" };
  to: string;
  noun: string;
}) {
  const [saved] = useState<Partial<View>>(() => history.state?.events ?? {});
  const [query, search] = useState(saved.query ?? ""),
    [active, choose] = useState(saved.active ?? ""),
    [limit, more] = useState(saved.limit ?? 12);
  const grid = useRef<HTMLDivElement>(null);
  const reveal = useRef(-1);
  useEffect(() => remember({ query, active, limit }), [query, active, limit]);
  useEffect(() => {
    if (saved.opened)
      grid.current
        ?.querySelector<HTMLElement>(`[data-event="${saved.opened}"]`)
        ?.focus();
  }, [saved]);
  useEffect(() => {
    if (reveal.current >= 0)
      (grid.current?.children[reveal.current] as HTMLElement)?.focus();
    reveal.current = -1;
  }, [limit]);
  const text = plain(query.trim());
  const useful = filters.filter(
    (f, i) =>
      !i || f.label === active || (items.some(f.test) && !items.every(f.test)),
  );
  const chosen = useful.find((f) => f.label === active) ?? useful[0];
  const found = items.filter(
    (t) => chosen.test(t) && plain(t.name).includes(text),
  );
  return (
    <div className="events">
      <div className="eventTools">
        <label className="eventSearch">
          <Search size={18} aria-hidden />
          <input
            type="search"
            aria-label={"Search " + noun}
            placeholder={"Search " + noun}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              more(12);
            }}
          />
        </label>
        {useful.length > 1 && (
          <div
            className="chips"
            role="group"
            aria-label={"Filter " + noun}
            onKeyDown={moveChoice}
          >
            {useful.map((f) => (
              <button
                key={f.label}
                type="button"
                aria-pressed={f === chosen}
                onClick={() => {
                  choose(f.label);
                  more(12);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <span className="sr" role="status">
        {found.length} {found.length === 1 ? noun.slice(0, -1) : noun} found
        {found.length > limit && ", showing " + limit}
      </span>
      {found.length ? (
        <div className="eventGrid" ref={grid}>
          {found.slice(0, limit).map((t) => {
            const { text, tone } = state(t);
            return (
              <a
                className="eventCard"
                key={t.id}
                data-event={t.id}
                href={to + t.id}
                onClickCapture={() => remember({ opened: t.id })}
              >
                <Mark
                  name={t.name}
                  logo={t.logoUrl}
                  index={[...t.id].reduce((n, c) => n + c.charCodeAt(0), 0)}
                />
                <span>
                  <strong>{t.name}</strong>
                  <small>{describe(t)}</small>
                </span>
                <ChevronRight size={17} aria-hidden />
                <span className="eventState" data-tone={tone}>
                  {text}
                </span>
              </a>
            );
          })}
        </div>
      ) : (
        <div className="blank">
          <h2>No matching {noun}</h2>
          <p>Try another name or filter.</p>
        </div>
      )}
      {found.length > limit && (
        <button
          type="button"
          className="btn secondary eventMore"
          onClick={() => {
            reveal.current = limit;
            more(limit + 24);
          }}
        >
          Show more · {found.length - limit}
        </button>
      )}
    </div>
  );
}
