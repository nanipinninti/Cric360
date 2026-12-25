import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  ChevronRight,
  Menu,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  Brand,
  Button,
  Actions,
  Field,
  Switch,
  Notice,
  Notifications,
  Dialog,
  DataTable,
  Loading,
  Status,
  TipButton,
  Skeleton,
  moveChoice,
  LinkRow,
} from "./ui";
import { Jersey } from "./players";
import { PhotoPicker } from "./photo";
import { ThemePicker, type Appearance } from "./Theme";
import "./showroom.css";

function Photograph() {
  const [url, set] = useState<string | null>(null);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return (
    <PhotoPicker
      path=""
      photo={{ name: "Ravi Das", photoUrl: url }}
      save={async (_, data, method) => {
        if (method === "DELETE") set(null);
        else if (data instanceof FormData)
          set(URL.createObjectURL(data.get("photo") as File));
        return true;
      }}
    />
  );
}
export default function Showroom({ appearance }: { appearance: Appearance }) {
  const [overlay, show] = useState("");
  const [tab, select] = useState("Live");
  const [runs, score] = useState(84);
  const [toast, setToast] = useState<{ text: string }>();
  const notify = (text: string) => setToast(text ? { text } : undefined);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 4800);
    return () => clearTimeout(timer);
  }, [toast]);
  const [condensed, compact] = useState(true);
  const [state, change] = useState("Ready");
  const [query, search] = useState("");
  const [error, fail] = useState("");
  const [alert, toggle] = useState(true);
  const [name, edit] = useState("Ravi Das");
  const [saved, save] = useState("");
  const results = ["Harbor XI", "Ridge CC", "Marina Stars"].filter((v) =>
    v.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="studio">
      <header className="mast">
        <div className="bar">
          <a href="/">
            <Brand />
          </a>
          <span className="studioTag">Studio</span>
          <div className="tools">
            <Notifications icon={<Bell size={19} />}>
              <Notice title={alert ? "Match alerts on" : "Alerts paused"}>
                Change your preference in Match alerts.
              </Notice>
            </Notifications>
            <ThemePicker {...appearance} />
            <TipButton label="Explore" onClick={() => show("Explore")}>
              <Menu size={20} />
            </TipButton>
          </div>
        </div>
      </header>
      <main>
        <div className="studioHeading">
          <div>
            <span className="kicker">Local playground</span>
            <h1>Component studio</h1>
            <p>
              Try the controls with sample data. Only appearance is remembered.
            </p>
          </div>
          <a className="btn secondary" href="/">
            <ArrowLeft size={16} /> Matchday
          </a>
        </div>
        <div className="showGrid">
          <section className="scoreLab">
            <div className="between">
              <span>Marina Cup · T20</span>
              <Status tone={tab === "Live" ? "live" : "normal"}>{tab}</Status>
            </div>
            <h2>
              Harbor XI <span>vs</span> Ridge CC
            </h2>
            <div className="scoreLine" aria-live="polite">
              <strong className="scoreUpdate" key={runs + tab}>
                {tab === "Live"
                  ? runs + "/3"
                  : tab === "Results"
                    ? "156/6"
                    : "18:30"}
              </strong>
              <span>
                {tab === "Live"
                  ? "12.4 overs"
                  : tab === "Results"
                    ? "Won by 8 runs"
                    : "Today · IST"}
              </span>
            </div>
            <Actions>
              <Button
                disabled={tab !== "Live"}
                onClick={() => score((r) => r + 4)}
              >
                <Plus size={16} /> Four
              </Button>
              <Button
                tone="quiet"
                disabled={tab !== "Live"}
                aria-label="Reset score"
                onClick={() => score(84)}
              >
                <RotateCcw size={16} /> Reset
              </Button>
            </Actions>
          </section>
          <section>
            <div className="between">
              <h2>Match centre</h2>
              <Status>Demo</Status>
            </div>
            <div
              className="segments"
              role="group"
              aria-label="Match state"
              onKeyDown={moveChoice}
            >
              {["Live", "Upcoming", "Results"].map((k) => (
                <button
                  key={k}
                  aria-pressed={tab === k}
                  onClick={() => select(k)}
                >
                  {k}
                </button>
              ))}
            </div>
            <DataTable
              caption="Sample match details"
              columns={
                tab === "Upcoming"
                  ? ["Team", "Start", "Ground"]
                  : ["Batter", "R", "B", "SR"]
              }
              rows={
                tab === "Upcoming"
                  ? [
                      ["Harbor XI", "18:30", "Oval"],
                      ["Marina Stars", "20:00", "Bay"],
                    ]
                  : tab === "Live"
                    ? [
                        [
                          "R. Das",
                          runs - 46,
                          28,
                          (((runs - 46) * 100) / 28).toFixed(1),
                        ],
                        ["A. Sen", "21", "18", "116.7"],
                      ]
                    : [
                        ["R. Das", "64", "43", "148.8"],
                        ["A. Sen", "37", "28", "132.1"],
                      ]
              }
            />
          </section>
          <section>
            <h2>Player details</h2>
            <form
              noValidate
              onChange={() => save("")}
              onSubmit={(e) => {
                e.preventDefault();
                const bad = !name.trim();
                fail(bad ? "Enter a player name." : "");
                if (bad) {
                  e.currentTarget.querySelector("input")?.focus();
                  return;
                }
                if (!e.currentTarget.reportValidity()) return;
                save(name.trim());
              }}
            >
              <Field label="Player name">
                <input
                  required
                  aria-invalid={!!error}
                  aria-describedby={error ? "problem" : undefined}
                  value={name}
                  onChange={(e) => {
                    edit(e.target.value);
                    fail("");
                    save("");
                  }}
                />
              </Field>
              {error && (
                <span id="problem" role="alert">
                  {error}
                </span>
              )}
              <div className="samplePair">
                <Jersey initial="17" />
                <Field label="Playing role">
                  <select>
                    <option>Batter</option>
                    <option>Bowler</option>
                    <option>All-rounder</option>
                    <option>Wicketkeeper</option>
                  </select>
                </Field>
              </div>
              <Field label="Date of birth">
                <input type="date" />
              </Field>
              <Actions>
                <Button tone="primary">
                  <Check size={17} />
                  Save preview
                </Button>
                <Button
                  type="button"
                  onClick={() => show("Clear player name?")}
                  tone="danger"
                >
                  Clear name
                </Button>
              </Actions>
              {saved && (
                <Notice tone="success">
                  {saved} · Saved locally for this preview
                </Notice>
              )}
            </form>
          </section>
          <section>
            <h2>Player photograph</h2>
            <Photograph />
            <small>Preview, replace or remove. Files stay in this tab.</small>
          </section>
          <section>
            <h2>Match alerts</h2>
            <Switch checked={alert} onChange={(e) => toggle(e.target.checked)}>
              Notify me during play
            </Switch>
            <fieldset className="choices" disabled={!alert}>
              <legend>Frequency</legend>
              {["All events", "Key moments"].map((v, i) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="frequency"
                    defaultChecked={i === 1}
                  />
                  {v}
                </label>
              ))}
              <label>
                <input type="checkbox" defaultChecked />
                Include results
              </label>
            </fieldset>
            <Actions>
              <Button
                disabled={!alert}
                tone="primary"
                onClick={() => notify("Harbor XI · Four runs through cover")}
              >
                Send test alert
              </Button>
              <Button onClick={() => show("Notifications")}>
                View alerts
                <ChevronRight size={16} />
              </Button>
            </Actions>
          </section>
          <section>
            <h2>Team search</h2>
            <label className="field">
              <span className="searchBox">
                <Search size={18} />
                <input
                  aria-label="Find a team"
                  type="search"
                  placeholder="Find a team"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </span>
            </label>
            <span className="sr" role="status">
              {results.length} results
            </span>
            {results.map((team) => (
              <button className="lineBtn" key={team} onClick={() => show(team)}>
                <span>{team}</span>
                <ChevronRight size={17} />
              </button>
            ))}
            {!results.length && (
              <Notice title="No teams found">Try a shorter name.</Notice>
            )}
          </section>
          <section>
            <h2>Feedback states</h2>
            <div
              className="segments responseStates"
              role="group"
              aria-label="Simulate response"
              onKeyDown={moveChoice}
            >
              {["Ready", "Loading", "Error", "Success"].map((k) => (
                <button
                  key={k}
                  aria-pressed={k === state}
                  onClick={() => change(k)}
                >
                  {k}
                </button>
              ))}
            </div>
            <div className="stateExample">
              {state === "Loading" ? (
                <>
                  <Skeleton label="Loading preview" />
                  <Loading>Loading players…</Loading>
                </>
              ) : state === "Error" ? (
                <Notice tone="error">
                  Connection interrupted.{" "}
                  <button className="text" onClick={() => change("Success")}>
                    Retry
                  </button>
                </Notice>
              ) : state === "Success" ? (
                <Notice tone="success">Players are up to date.</Notice>
              ) : (
                <Notice>Select a response to preview its state.</Notice>
              )}
            </div>
          </section>
          <section>
            <h2>Numbers in play</h2>
            <div
              className="segments"
              role="group"
              aria-label="Number typography"
              onKeyDown={moveChoice}
            >
              <button aria-pressed={condensed} onClick={() => compact(true)}>
                Condensed
              </button>
              <button aria-pressed={!condensed} onClick={() => compact(false)}>
                Regular
              </button>
            </div>
            <div className={"between specimen" + (condensed ? "" : " plain")}>
              <span>
                Price sample<strong>₹1,28,000</strong>
              </span>
              <span>
                Clock sample<strong>00:24</strong>
              </span>
            </div>
          </section>
        </div>
      </main>
      {toast && (
        <div className="feedback">
          <Notice tone="success">
            {toast.text}
            <button
              aria-label="Dismiss"
              className="icon"
              onClick={() => notify("")}
            >
              <X size={16} />
            </button>
          </Notice>
        </div>
      )}
      {overlay && (
        <Dialog
          drawer={overlay === "Explore"}
          title={overlay}
          eyebrow="Component studio"
          onClose={() => show("")}
        >
          {overlay === "Explore" ? (
            <>
              <LinkRow title="Matchday" to="home" />
              <LinkRow title="Sign in" to="signin" />
              <LinkRow title="Player profile" to="profile" />
            </>
          ) : overlay === "Clear player name?" ? (
            <>
              <p>
                Only the name will be cleared. Your other entries will stay in
                this preview.
              </p>
              <Actions>
                <Button onClick={() => show("")}>Cancel</Button>
                <Button
                  tone="danger"
                  onClick={() => {
                    edit("");
                    save("");
                    show("");
                  }}
                >
                  Clear name
                </Button>
              </Actions>
            </>
          ) : overlay === "Notifications" ? (
            <Notice title={alert ? "Match alerts on" : "Alerts paused"}>
              Change your preference in Match alerts.
            </Notice>
          ) : (
            <>
              <p>Marina Cup · Local team preview</p>
              <Actions>
                <Button
                  tone="primary"
                  onClick={() => {
                    show("");
                    search(overlay);
                  }}
                >
                  Select team
                  <ArrowRight size={16} />
                </Button>
              </Actions>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
