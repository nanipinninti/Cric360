import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Share, View } from "react-native";
import { send, useAccount } from "../../src/account";
import { message, site } from "../../src/api";
import { ScoreBoard } from "../../src/Board";
import { Ask, Field, Sheet } from "../../src/forms";
import { CloudRain, KeyRound, Link2, Play } from "../../src/icons";
import { Batters, Innings, Notes } from "../../src/Innings";
import { Insights } from "../../src/Insights";
import { LinkPlayers } from "../../src/Stats";
import {
  correction,
  Editor,
  editOf,
  entrants,
  Pad,
  TossForm,
  type Edit,
  type Entering,
} from "../../src/Scorer";
import { forgetMatch, useScoring } from "../../src/scoring";
import {
  inShort,
  readScore,
  tossText,
  waiting,
  type Match,
  heldBack,
} from "../../src/shared";
import { useSubmit } from "../../src/submit";
import { useTheme } from "../../src/theme";
import {
  Button,
  Card,
  Crumbs,
  Empty,
  Loading,
  Notice,
  Screen,
  TextLink,
  Title,
  Txt,
} from "../../src/ui";
import { plural } from "../../src/words";

export default function Quick() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { owner } = useAccount();
  if (owner) return <Scoring key={owner.id + id} actor={owner.id} id={id} />;
  return (
    <Screen>
      <Crumbs to="/" label="Back" />
      <Empty title="Sign in to score this match.">
        <Button tone="primary" onPress={() => router.navigate("/signin")}>
          Sign in
        </Button>
        <Button onPress={() => router.navigate(`/card/${id}`)}>
          Scorecard
        </Button>
      </Empty>
    </Screen>
  );
}

function Scoring({ actor, id }: { actor: string; id: string }) {
  const s = useScoring(actor, id);
  const { colors } = useTheme();
  const { session } = useAccount();
  const [editing, open] = useState<Edit>();
  const [entering, enter] = useState<Entering>();
  // After a correction that needs another batter, ask for that one.
  const [follow, check] = useState<{ index: number; revision: number }>();
  const [asking, ask] = useState<"" | "discard" | "access" | "end">("");
  const [skipped, skip] = useState(false);
  const [again, redo] = useState(false);
  const { journal, conflict, gone, pending, link, problem } = s;
  const resume = useSubmit();
  const latest = journal?.match;
  useEffect(() => {
    if (!follow || !latest || latest.changes.length < follow.revision) return;
    check(undefined);
    if (latest.changes.length === follow.revision)
      open(
        editOf(
          latest,
          readScore(latest.setup, latest.changes),
          follow.index,
          correction,
          undefined,
          true,
        ),
      );
  }, [follow, latest]);
  if (!journal)
    return (
      <Screen>
        <Crumbs to="/quick" label="Back" />
        {gone ? (
          <Empty title="This match does not exist." />
        ) : s.unread ? (
          <Empty title="Your phone could not open the saved score. Balls may still be waiting here.">
            <Button onPress={s.retry}>Try again</Button>
          </Empty>
        ) : problem || link === "off" ? (
          <Empty
            title={
              problem || "Offline. This match is not saved on this phone yet."
            }
          >
            <Button onPress={s.retry}>Try again</Button>
          </Empty>
        ) : (
          <Loading label="Opening match…" />
        )}
      </Screen>
    );
  const { match } = journal;
  const { setup } = match;
  const score = readScore(setup, match.changes);
  const offline = link === "off";
  const synced = link === "on" && !pending && !conflict && !gone;
  const status = gone
    ? "Match deleted"
    : conflict
      ? "Sync paused"
      : (offline
          ? problem
            ? "Not synced"
            : "Offline"
          : pending
            ? "Syncing"
            : link === "on"
              ? "Synced"
              : "Checking") + (pending ? " · " + pending + " pending" : "");
  const editable = match.canScore && !conflict && !gone && !s.storageError;
  const fresh = !match.changes.length;
  const ready = editable && !score.result;
  const waitingForToss = fresh && !setup.toss && !skipped;
  const tossing = ready && fresh && (again || waitingForToss);
  const toss = tossText(setup);
  const names = setup.teams.map((t) => t.name).join(" v ");
  const manager = match.owner || !!session?.user?.admin;
  // Also with deliveries waiting on this phone, which need it to be sent.
  const canResume =
    manager &&
    (conflict
      ? !gone && conflict.setup.noResult !== undefined
      : synced && score.abandoned);
  return (
    <Screen>
      <Crumbs to="/quick" label="Back">
        {offline || conflict || gone ? (
          <Txt kind="nav" color={colors.gold}>
            {status}
          </Txt>
        ) : (
          status
        )}
      </Crumbs>
      {/* Small while scoring, so every button fits above the bottom bar. */}
      {ready && !tossing ? (
        <Txt kind="nav" accessibilityRole="header" style={{ marginBottom: 8 }}>
          {names}
        </Txt>
      ) : (
        <Title
          title={names}
          label={score.result ? "Result" : ready ? "Live scoring" : "Scorecard"}
        />
      )}
      <View style={{ gap: 12 }}>
        {gone && (
          <Notice>
            This match was deleted.
            {pending > 0 &&
              ` Its ${plural(pending, "ball")} not sent yet cannot be saved.`}
          </Notice>
        )}
        {gone && (
          <Button
            onPress={() => {
              void forgetMatch(actor, id);
              router.replace("/quick");
            }}
          >
            Remove from this phone
          </Button>
        )}
        {s.storageError && (
          <>
            <Notice>
              Your phone could not save. Free up space before recording another
              ball.
            </Notice>
            <Button onPress={s.retry}>Try again</Button>
          </>
        )}
        {!!problem && (
          <View style={{ marginBottom: 12 }}>
            <Notice>{problem}</Notice>
          </View>
        )}
        {conflict && (
          <Card style={{ padding: 16, gap: 10, marginBottom: 12 }}>
            <Txt weight="bold">Server · {inShort(conflict)}</Txt>
            <Txt weight="bold">This phone · {inShort(match)}</Txt>
            {match.changes.slice(journal.ack).map((c) => (
              <Txt key={c.id} kind="helper" tone="dim">
                {heldBack(match, c)}
              </Txt>
            ))}
            <Button onPress={() => router.push(`/card/${id}`)}>
              Review scorecard
            </Button>
            <Button tone="danger" onPress={() => ask("discard")}>
              Use server score
            </Button>
          </Card>
        )}
      </View>
      <ScoreBoard match={match} score={score} />
      <Notes score={score} />
      {!!toss && (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            columnGap: 16,
            marginTop: 8,
          }}
        >
          <Txt kind="helper" tone="dim">
            {toss}.
          </Txt>
          {ready && fresh && !tossing && (
            <TextLink onPress={() => redo(true)}>Change toss</TextLink>
          )}
        </View>
      )}
      {!score.result && !tossing && !waitingForToss && (
        <Batters
          match={match}
          score={score}
          picks={entrants(match, score, entering).picks}
        />
      )}
      {tossing && (
        <TossForm
          key={JSON.stringify(setup.toss)}
          setup={setup}
          offline={offline}
          save={async (toss) => {
            await s.toss(toss);
            redo(false);
          }}
          skip={() => {
            skip(true);
            redo(false);
          }}
        />
      )}
      {ready && !tossing && (
        <Pad
          match={match}
          score={score}
          record={s.record}
          open={open}
          entering={entering}
          enter={enter}
        />
      )}
      {!match.canScore && !gone && (
        <View style={{ marginTop: 18 }}>
          <Notice>You are watching. Join as a scorer to record balls.</Notice>
        </View>
      )}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          columnGap: 22,
          marginTop: 8,
        }}
      >
        <TextLink
          icon={Link2}
          onPress={() =>
            void Share.share({ message: site + "/card/" + id }).catch(() => {})
          }
        >
          Share link
        </TextLink>
        {!gone && (manager || !match.canScore) && (
          <TextLink icon={KeyRound} onPress={() => ask("access")}>
            {match.canScore ? "Scorer access" : "Join as scorer"}
          </TextLink>
        )}
        {!gone && <LinkPlayers match={match} live={synced} />}
        {synced && manager && !score.result && (
          <TextLink icon={CloudRain} onPress={() => ask("end")}>
            End without a result
          </TextLink>
        )}
        {canResume && (
          <TextLink
            icon={Play}
            onPress={() =>
              void resume.submit(
                "/quick/" + id + "/no-result",
                { changes: (conflict ?? match).changes.length, reason: null },
                s.retry,
                s.retry,
              )
            }
          >
            Resume match
          </TextLink>
        )}
      </View>
      {!!resume.error && <Notice>{resume.error}</Notice>}
      {!waitingForToss && (
        <Insights match={match} score={score} live={synced}>
          {score.innings
            .map((_, idx) => (
              <Innings
                key={idx}
                match={match}
                score={score}
                idx={idx}
                edit={
                  editable
                    ? (index) => open(editOf(match, score, index, correction))
                    : undefined
                }
              />
            ))
            .reverse()}
        </Insights>
      )}
      {editing && (
        <Editor
          key={editing.revision + ":" + editing.index}
          edit={editing}
          match={match}
          record={s.record}
          close={(index) => {
            open(undefined);
            if (index !== undefined)
              check({ index, revision: match.changes.length + 1 });
          }}
        />
      )}
      {asking === "discard" && (
        <Ask
          title="Discard pending deliveries?"
          detail={`Your ${plural(waiting(journal), "unsent change")} will be removed from this phone.`}
          no="Keep draft"
          yes="Discard draft"
          onNo={() => ask("")}
          onYes={() => {
            s.discard();
            ask("");
          }}
        />
      )}
      {asking === "end" && (
        <EndMatch
          id={id}
          changes={match.changes.length}
          refresh={s.retry}
          close={() => ask("")}
        />
      )}
      {asking === "access" && (
        <Access
          id={id}
          manager={manager && match.canScore}
          close={() => ask("")}
          joined={s.retry}
        />
      )}
    </Screen>
  );
}

// Rain or bad light. The score so far stays, and the match can go on later.
function EndMatch({
  id,
  changes,
  refresh,
  close,
}: {
  id: string;
  changes: number;
  refresh: () => void;
  close: () => void;
}) {
  const [reason, type] = useState("");
  const { submit, busy, error } = useSubmit();
  return (
    <Sheet
      title="End without a result?"
      close={() => {
        if (!busy) close();
      }}
      foot={
        <>
          {!!error && <Notice>{error}</Notice>}
          <Button
            tone="primary"
            busy={busy}
            onPress={() =>
              void submit(
                "/quick/" + id + "/no-result",
                { changes, reason: reason.trim() },
                () => {
                  close();
                  refresh();
                },
                refresh,
              )
            }
          >
            {busy ? "Ending…" : "End match"}
          </Button>
        </>
      }
    >
      <Txt tone="dim">
        The score so far stays and nobody wins. In a points table each side gets
        one point, and the net run rate does not change. You can resume the
        match later.
      </Txt>
      <Field
        label="Reason (optional)"
        value={reason}
        onChangeText={type}
        maxLength={80}
        placeholder="Rain"
      />
    </Sheet>
  );
}

function Access({
  id,
  manager,
  close,
  joined,
}: {
  id: string;
  manager: boolean;
  close: () => void;
  joined: () => void;
}) {
  const [code, show] = useState("");
  const [typed, type] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [revoking, confirm] = useState(false);
  const [note, tell] = useState("");
  const path = "/quick/" + id;
  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    wait(true);
    fail("");
    tell("");
    try {
      await work();
    } catch (e) {
      fail(message(e));
    }
    wait(false);
  }
  if (!manager)
    return (
      <Sheet title="Join as scorer" close={close}>
        <Field
          label="Scoring code"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          value={typed}
          error={error}
          onChangeText={(text) => {
            type(text);
            fail("");
          }}
        />
        <Button
          tone="primary"
          busy={busy || !typed.trim()}
          onPress={() =>
            void run(async () => {
              await send(path + "/join", "POST", {
                code: typed.trim().toUpperCase(),
              });
              joined();
              close();
            })
          }
        >
          Join match
        </Button>
        <Button onPress={close}>Cancel</Button>
      </Sheet>
    );
  return (
    <Sheet title="Scorer access" close={close}>
      {!!error && <Notice>{error}</Notice>}
      {!!note && <Notice>{note}</Notice>}
      {revoking ? (
        <>
          <Txt tone="dim">
            Remove all assigned scorers and invalidate unused codes? Pending
            deliveries on their devices will not sync.
          </Txt>
          <Button busy={busy} onPress={() => confirm(false)}>
            Cancel
          </Button>
          <Button
            tone="danger"
            busy={busy}
            onPress={() =>
              void run(async () => {
                await send(path + "/code", "DELETE", {});
                show("");
                confirm(false);
                tell("All scorers were removed.");
              })
            }
          >
            Remove access
          </Button>
        </>
      ) : (
        <>
          <Txt tone="dim">
            Share a single-use code privately with a signed-in scorer. Each code
            expires after 15 minutes. A new code replaces any unused one.
          </Txt>
          {!!code && (
            <Txt
              selectable
              weight="bold"
              size={28}
              accessibilityLabel={"Code " + code.split("").join(" ")}
              style={{ textAlign: "center", letterSpacing: 3 }}
            >
              {code}
            </Txt>
          )}
          <Button
            tone="primary"
            busy={busy}
            onPress={() =>
              void run(async () =>
                show(
                  (await send<{ code: string }>(path + "/code", "POST", {}))
                    .code,
                ),
              )
            }
          >
            {code ? "Replace code" : "Generate code"}
          </Button>
          {!!code && (
            <Button
              onPress={() =>
                void Share.share({
                  message: `${site}/quick/${id}\nScoring code: ${code}`,
                }).catch(() => {})
              }
            >
              Send code
            </Button>
          )}
          <Button busy={busy} onPress={() => confirm(true)}>
            Revoke access
          </Button>
          <Button onPress={close}>Close</Button>
        </>
      )}
    </Sheet>
  );
}
