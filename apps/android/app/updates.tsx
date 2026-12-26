import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { read, refresh, send, useAccount } from "../src/account";
import { message, request } from "../src/api";
import { Follow } from "../src/Follow";
import { Mine, Toggle } from "../src/forms";
import { go } from "../src/go";
import { Gavel, Trophy, UserRound } from "../src/icons";
import type { Inbox, NoticeSettings } from "../src/shared";
import { board, useTheme } from "../src/theme";
import {
  Button,
  Crumbs,
  LinkRow,
  Loading,
  Notice,
  Screen,
  Section,
  Title,
  Txt,
} from "../src/ui";
import { ago } from "../src/words";

const groups = [
  ["event", "Tournaments"],
  ["team", "Teams"],
  ["player", "Players"],
] as const;

export default function Updates() {
  const { inbox, follows, error, owner } = useAccount();
  const [refreshing, spin] = useState(false);
  const reload = async () => {
    spin(true);
    await refresh();
    spin(false);
  };
  return (
    <Screen remote={owner ? { reload, refreshing } : undefined}>
      <Crumbs to="/more" label="Back" />
      <Title
        label="My cricket"
        title="Updates"
        detail="News about the tournaments, teams and players you follow."
      />
      <Mine>
        {() => (
          <>
            {!!error && <Notice>Showing the last update. {error}</Notice>}
            <Section title="Latest">{inbox && <List inbox={inbox} />}</Section>
            <Section title="Following">
              {!follows?.length && (
                <View style={{ gap: 14, alignItems: "flex-start" }}>
                  <Txt tone="dim">You are not following anything yet.</Txt>
                  <Button onPress={() => router.navigate("/tournaments")}>
                    Find a tournament
                  </Button>
                  <Button onPress={() => router.navigate("/search")}>
                    Search teams and players
                  </Button>
                </View>
              )}
              {groups.map(([kind, title]) => {
                const list = follows?.filter((f) => f.kind === kind) ?? [];
                return (
                  list.length > 0 && (
                    <View key={kind} style={{ marginBottom: 18 }}>
                      <Txt kind="nav" tone="dim">
                        {title}
                      </Txt>
                      {list.map((f) => (
                        <LinkRow
                          key={f.id}
                          title={f.name}
                          detail={f.detail ?? undefined}
                          onPress={() => go(f.path)}
                          side={
                            <Follow
                              compact
                              kind={kind}
                              id={f.id}
                              name={f.name}
                            />
                          }
                        />
                      ))}
                    </View>
                  )
                );
              })}
            </Section>
            <Section title="What to send">
              <Choices key={owner?.id} />
            </Section>
          </>
        )}
      </Mine>
    </Screen>
  );
}

const icons = { match: Trophy, auction: Gavel, account: UserRound };
function List({ inbox }: { inbox: Inbox }) {
  const { colors } = useTheme();
  const [error, fail] = useState("");
  const mark = (what: Parameters<typeof read>[0]) =>
    void read(what).then(
      () => fail(""),
      (e) => fail(message(e)),
    );
  if (!inbox.items.length)
    return (
      <Txt tone="dim">
        No updates yet. Follow a tournament, team or player to hear about their
        matches.
      </Txt>
    );
  return (
    <>
      {!!error && <Notice>{error}</Notice>}
      {inbox.items.map((n) => {
        const Icon = icons[n.kind];
        return (
          <Pressable
            key={n.id}
            accessibilityRole="link"
            accessibilityLabel={[
              n.title,
              n.body,
              ago(n.createdAt) + (n.read ? "" : ", unread"),
            ].join(". ")}
            android_ripple={{ color: colors.soft }}
            onPress={() => {
              if (!n.read) mark({ ids: [n.id] });
              go(n.path);
            }}
            style={{
              flexDirection: "row",
              gap: 14,
              paddingVertical: 14,
              paddingLeft: n.read ? 4 : 12,
              borderLeftWidth: n.read ? 0 : 4,
              borderLeftColor: board.gold,
              borderBottomWidth: 1,
              borderBottomColor: colors.line,
            }}
          >
            <Icon size={18} color={n.read ? colors.dim : colors.accent} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt kind="card">{n.title}</Txt>
              <Txt kind="note">{n.body}</Txt>
              <Txt kind="caption" tone="dim">
                {ago(n.createdAt)}
              </Txt>
            </View>
          </Pressable>
        );
      })}
      {inbox.unread > 0 && (
        <Button
          style={{ alignSelf: "flex-start", marginTop: 14 }}
          onPress={() => mark({ through: inbox.items[0].createdAt })}
        >
          Mark all as read
        </Button>
      )}
    </>
  );
}

function Choices() {
  const { colors } = useTheme();
  const [saved, set] = useState<NoticeSettings>();
  const [error, fail] = useState("");
  const [state, mark] = useState<"" | "saving" | "saved">("");
  const [attempt, again] = useState(0);
  useEffect(() => {
    let live = true;
    request<NoticeSettings>("/me/updates").then(
      (s) => {
        if (!live) return;
        set(s);
        fail("");
      },
      (e) => live && fail(message(e)),
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  if (!saved)
    return error ? (
      <View style={{ gap: 14, alignItems: "flex-start" }}>
        <Notice>{error}</Notice>
        <Button onPress={() => again(attempt + 1)}>Try again</Button>
      </View>
    ) : (
      <Loading label="Loading choices…" />
    );
  const save = (change: Partial<NoticeSettings>) => {
    const { matches, auctions, email } = { ...saved, ...change };
    const before = saved;
    set({ ...saved, ...change });
    mark("saving");
    fail("");
    send<NoticeSettings>("/me/updates", "PUT", {
      matches,
      auctions,
      email,
    }).then(
      (next) => {
        set(next);
        mark("saved");
      },
      (e) => {
        // Show what the server still has, never an unsaved choice.
        set(before);
        mark("");
        fail(message(e));
      },
    );
  };
  const busy = state === "saving";
  return (
    <>
      <Toggle
        label="Match schedules, starts and results"
        value={saved.matches}
        disabled={busy}
        change={(matches) => save({ matches })}
      />
      <Toggle
        label="Auction signings and results"
        value={saved.auctions}
        disabled={busy}
        change={(auctions) => save({ auctions })}
      />
      <Toggle
        label="Also send these by email"
        value={saved.email}
        disabled={busy || (!saved.emailAvailable && !saved.email)}
        change={(email) => save({ email })}
      />
      <View style={{ gap: 8, marginTop: 12 }}>
        {!saved.emailAvailable && (
          <Txt kind="helper" tone="dim">
            Email updates are not available on this server yet.
          </Txt>
        )}
        {state === "saved" && (
          <Txt
            kind="helper"
            color={colors.good}
            accessibilityLiveRegion="polite"
          >
            Saved
          </Txt>
        )}
        {!!error && <Notice>{error}</Notice>}
      </View>
    </>
  );
}
