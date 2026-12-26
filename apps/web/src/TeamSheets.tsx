import { useState } from "react";
import { ChevronDown, Pencil } from "lucide-react";
import type {
  Entry,
  Tournament,
} from "../../../packages/contracts/src/tournament";
import { FollowButton } from "./Follow";
import { Mark } from "./identity";
import { Avatar } from "./photo";
import { Rename, TeamPlayers, type DeskProps } from "./People";
import { Action, Button } from "./ui";

type Player = Tournament["players"][number];
type Task =
  | { kind: "rename"; entry: Pick<Entry, "id" | "kind" | "name"> }
  | { kind: "players"; entry: Entry };

// Who plays for whom. After an auction a team is who it signed. Without one it
// is the list of names the team registered.
export function TeamSheets(props: DeskProps) {
  const { t } = props;
  const [task, open] = useState<Task>();
  // Everyone sees the names while the auction runs, so they wait.
  const editable = t.manager && !t.auctionRuns;
  const people = (list: Player[], label: string) => (
    <ul className="sheet-players" aria-label={label}>
      {list.map((p) => (
        <li key={p.id}>
          <Avatar photo={p} />
          <span>{p.name}</span>
          {editable && (
            <Button
              tone="quiet"
              aria-label={"Rename " + p.name}
              title="Rename"
              onClick={() =>
                open({ kind: "rename", entry: { ...p, kind: "player" } })
              }
            >
              <Pencil size={16} aria-hidden />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
  const free = t.auction ? t.players.filter((p) => !p.teamId) : t.players;
  return (
    <>
      <section>
        <h2>Teams</h2>
        {t.manager && t.auctionRuns && (
          <p>Names can change here when the auction has ended.</p>
        )}
        {!t.teams.length && <p>No approved teams yet.</p>}
        {t.teams.map((team, index) => {
          const signed = t.players.filter((p) => p.teamId === team.id);
          const count = signed.length || team.players.length;
          const entry = t.entries.find((e) => e.id === team.id);
          return (
            <Sheet
              key={team.id}
              team={team}
              index={index}
              count={count}
              unfolded={t.teams.length <= 4}
            >
              {signed.length > 0
                ? people(signed, team.name + " players")
                : team.players.length > 0 && (
                    <ul
                      className="sheet-players"
                      aria-label={team.name + " players"}
                    >
                      {team.players.map((name) => (
                        <li key={name}>
                          <Avatar photo={{ name, photoUrl: null }} />
                          <span>{name}</span>
                        </li>
                      ))}
                    </ul>
                  )}
              {!count && <p>No players yet.</p>}
              {editable && (
                <div className="sheet-tools">
                  <Button
                    tone="quiet"
                    onClick={() =>
                      open({ kind: "rename", entry: { ...team, kind: "team" } })
                    }
                  >
                    Rename team<span className="sr"> {team.name}</span>
                  </Button>
                  {t.auctionFinished ? (
                    <Action to={"people/" + t.id}>
                      Add or move players
                      <span className="sr"> of {team.name}</span>
                    </Action>
                  ) : (
                    !t.auction &&
                    entry && (
                      <Button
                        tone="quiet"
                        onClick={() => open({ kind: "players", entry })}
                      >
                        {count ? "Edit players" : "Add players"}
                        <span className="sr"> of {team.name}</span>
                      </Button>
                    )
                  )}
                </div>
              )}
            </Sheet>
          );
        })}
      </section>
      {(!t.auction || free.length > 0) && (
        <section>
          <h2>{t.auction ? "Players without a team" : "Players"}</h2>
          {free.length ? (
            people(free, t.auction ? "Players without a team" : "Players")
          ) : (
            <p>No individual players approved yet.</p>
          )}
        </section>
      )}
      {task?.kind === "rename" && (
        <Rename {...props} entry={task.entry} close={() => open(undefined)} />
      )}
      {task?.kind === "players" && (
        <TeamPlayers
          {...props}
          entry={task.entry}
          close={() => open(undefined)}
        />
      )}
    </>
  );
}

function Sheet({
  team,
  index,
  count,
  unfolded,
  children,
}: {
  team: Tournament["teams"][number];
  index: number;
  count: number;
  unfolded: boolean;
  children: React.ReactNode;
}) {
  const [open, fold] = useState(unfolded);
  return (
    <div className="sheet">
      <header>
        <button type="button" aria-expanded={open} onClick={() => fold(!open)}>
          <Mark name={team.name} index={index} logo={team.logoUrl} />
          <span>
            <strong>{team.name}</strong>
            <small>
              {count} {count === 1 ? "player" : "players"}
            </small>
          </span>
          <ChevronDown size={18} aria-hidden />
        </button>
        <FollowButton compact kind="team" id={team.id} name={team.name} />
      </header>
      <div hidden={!open}>{children}</div>
    </div>
  );
}
