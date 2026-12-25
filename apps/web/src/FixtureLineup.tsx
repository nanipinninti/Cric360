import { useState } from "react";
import { ArrowUp, ArrowDown, Check, Plus } from "lucide-react";
import type { Acquisition } from "../../../packages/contracts/src/tournament";

export function FixtureLineup({
  name,
  squad,
  order,
  change,
}: {
  name: string;
  squad: Acquisition[];
  order: string[];
  change: (ids: string[]) => void;
}) {
  const [announcement, announce] = useState("");
  const players = [
    ...order.map((id) => squad.find((p) => p.id === id)!),
    ...squad.filter((p) => !order.includes(p.id)),
  ];
  if (squad.length < 2)
    return (
      <p className="fixture-short">
        {name} has {squad.length} auction{" "}
        {squad.length === 1 ? "player" : "players"}. Choose a team with at least
        two sold or retained players.
      </p>
    );
  const duplicates =
    new Set(
      players
        .slice(0, order.length)
        .map((p) => p.name.normalize().toLowerCase()),
    ).size < order.length;
  return (
    <section className="fixture-order" aria-label={name + " batting order"}>
      <div className="fixture-count">
        <strong>{name}</strong>
        <small>
          {order.length} of {squad.length} playing
        </small>
      </div>
      <ol>
        {players.map((p, i) => {
          const active = i < order.length;
          function move(delta: number) {
            const next = order.slice();
            next.splice(i, 1);
            next.splice(i + delta, 0, p.id);
            change(next);
            announce(p.name + " moved to position " + (i + delta + 1));
          }
          const toggle = () => {
            change(
              active ? order.filter((id) => id !== p.id) : [...order, p.id],
            );
            announce(
              p.name +
                (active
                  ? " moved to bench"
                  : " added at " + (order.length + 1)),
            );
          };
          return (
            <li key={p.id} data-playing={active}>
              <span className="fixture-index">{active ? i + 1 : "–"}</span>
              <span className="fixture-player">
                {p.name}
                <small>
                  {active ? (p.retained ? "Retained" : "Sold") : "Bench"}
                </small>
              </span>
              {active &&
                [-1, 1].map((d) => {
                  const blocked = i + d < 0 || i + d >= order.length;
                  const Icon = d < 0 ? ArrowUp : ArrowDown;
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-label={"Move " + p.name + (d < 0 ? " up" : " down")}
                      aria-disabled={blocked}
                      onClick={() => !blocked && move(d)}
                    >
                      <Icon size={18} />
                    </button>
                  );
                })}
              <button
                key="toggle"
                type="button"
                aria-pressed={active}
                aria-label={"Play " + p.name}
                disabled={!active && order.length >= 15}
                onClick={toggle}
              >
                {active ? <Check size={18} /> : <Plus size={18} />}
              </button>
            </li>
          );
        })}
      </ol>
      {order.length < 2 && (
        <p className="fixture-short">Select at least two players for {name}.</p>
      )}
      {duplicates && (
        <p className="fixture-short">
          Choose players with different display names for the scorecard.
        </p>
      )}
      <span role="status" className="fixture-sr">
        {announcement}
      </span>
    </section>
  );
}
