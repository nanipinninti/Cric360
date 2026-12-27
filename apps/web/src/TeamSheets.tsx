import { useState } from "react";
import { ChevronDown, Pencil } from "lucide-react";
import { pts } from "../../../packages/contracts/src/auctionDisplay";
import {
  leaderNames,
  leadersOf,
  squadList,
  type Entry,
  type Leaders,
  type SquadPlayer,
  type Tournament,
} from "../../../packages/contracts/src/tournament";
import { FollowButton } from "./Follow";
import { Mark } from "./identity";
import { Avatar } from "./photo";
import { Rename, TeamPlayers, type DeskProps } from "./People";
import { useSubmit } from "./submit";
import { Action, Actions, Button, Dialog, Field, Notice } from "./ui";

type Team = Tournament["teams"][number];
type Task =
  | { kind: "rename"; entry: Pick<Entry, "id" | "kind" | "name"> }
  | { kind: "players"; entry: Entry }
  | { kind: "leaders"; team: Team };

// Who plays for whom. After an auction a team is who it signed. Without one it
// is the list of names the team registered.
export function TeamSheets(props: DeskProps) {
  const { t } = props;
  const [task, open] = useState<Task>();
  // Everyone sees the names while the auction runs, so they wait.
  const editable = t.manager && !t.auctionRuns;
  const people = (list: SquadPlayer[], label: string) => (
    <ul className="sheet-players" aria-label={label}>
      {list.map((p) => (
        <li key={p.key}>
          <Avatar photo={p} />
          <span>
            {p.name}
            {p.roles.length > 0 && <small>{p.roles.join(" · ")}</small>}
          </span>
          {p.price !== null && (
            <span className="sheet-price">{pts(p.price)}</span>
          )}
          {editable && p.id && (
            <Button
              tone="quiet"
              aria-label={"Rename " + p.name}
              title="Rename"
              onClick={() =>
                open({
                  kind: "rename",
                  entry: { id: p.id!, name: p.name, kind: "player" },
                })
              }
            >
              <Pencil size={16} aria-hidden />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
  const free = (t.auction ? t.players.filter((p) => !p.teamId) : t.players).map(
    (p) => ({ ...p, key: p.id, price: null, roles: [] }),
  );
  return (
    <>
      <section>
        <h2 id="teams" tabIndex={-1}>
          Teams
        </h2>
        {t.manager && t.auctionRuns && (
          <p>Names can change here when the auction has ended.</p>
        )}
        {!t.teams.length && <p>No approved teams yet.</p>}
        {t.teams.map((team, index) => {
          const squad = squadList(t, team);
          const count = squad.length;
          const entry = t.entries.find((e) => e.id === team.id);
          return (
            <Sheet
              key={team.id}
              team={team}
              index={index}
              squad={squad}
              unfolded={t.teams.length <= 4}
            >
              {count > 0 && people(squad, team.name + " players")}
              {!count && <p>No players yet.</p>}
              {t.manager && (editable || count > 0) && (
                <div className="sheet-tools">
                  {count > 0 && (
                    <Button
                      tone="quiet"
                      onClick={() => open({ kind: "leaders", team })}
                    >
                      {leadersOf(team).captain
                        ? "Change captain"
                        : "Set captain"}
                      <span className="sr"> of {team.name}</span>
                    </Button>
                  )}
                  {editable && (
                    <Button
                      tone="quiet"
                      onClick={() =>
                        open({
                          kind: "rename",
                          entry: { ...team, kind: "team" },
                        })
                      }
                    >
                      Rename team<span className="sr"> {team.name}</span>
                    </Button>
                  )}
                  {editable && t.auctionFinished ? (
                    <Action to={"people/" + t.id}>
                      Add or move players
                      <span className="sr"> of {team.name}</span>
                    </Action>
                  ) : (
                    editable &&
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
      {task?.kind === "leaders" && (
        <TeamLeaders
          {...props}
          team={task.team}
          close={() => open(undefined)}
        />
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

const roles = Object.keys(leaderNames) as (keyof Leaders)[];
function TeamLeaders({
  t,
  team,
  csrf,
  refresh,
  close,
}: DeskProps & { team: Team; close: () => void }) {
  const { submit, error, busy, fail, clash } = useSubmit(csrf);
  const [seen] = useState(leadersOf(team));
  const [leaders, set] = useState(seen);
  // The page may have loaded newer players since this opened.
  const now = t.teams.find((other) => other.id === team.id);
  const squad = (now ? squadList(t, now) : []).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  return (
    <Dialog
      title="Captain and roles"
      eyebrow={team.name}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(
            "/tournaments/" + t.id + "/entries/" + team.id + "/leaders",
            { ...leaders, seen },
            () => {
              close();
              refresh();
            },
            refresh,
          );
        }}
      >
        <p>Everyone sees these next to the players of the team.</p>
        {roles.map((role) => (
          <Field key={role} label={leaderNames[role]}>
            <select
              value={leaders[role] ?? ""}
              disabled={busy}
              onChange={(e) => {
                fail("");
                set({ ...leaders, [role]: e.target.value || null });
              }}
            >
              <option value="">Not chosen</option>
              {squad.map((p) => (
                <option
                  key={p.key}
                  value={p.key}
                  disabled={
                    (role === "captain" && leaders.viceCaptain === p.key) ||
                    (role === "viceCaptain" && leaders.captain === p.key)
                  }
                >
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        ))}
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button tone="primary" disabled={busy}>
            {busy ? "Saving…" : clash ? "Replace with mine" : "Save"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

function Sheet({
  team,
  index,
  squad,
  unfolded,
  children,
}: {
  team: Team;
  index: number;
  squad: SquadPlayer[];
  unfolded: boolean;
  children: React.ReactNode;
}) {
  const [open, fold] = useState(unfolded);
  const count = squad.length;
  const spent = squad.reduce((sum, p) => sum + (p.price ?? 0), 0);
  const captain = squad.find((p) => p.key === leadersOf(team).captain);
  return (
    <div className="sheet">
      <header>
        <button type="button" aria-expanded={open} onClick={() => fold(!open)}>
          <Mark name={team.name} index={index} logo={team.logoUrl} />
          <span>
            <strong>{team.name}</strong>
            <small>
              {count} {count === 1 ? "player" : "players"}
              {spent > 0 && " · " + pts(spent) + " spent"}
              {!open && captain && " · Captain " + captain.name}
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
