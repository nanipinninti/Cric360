import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useAccount } from "../account";
import { Field } from "../forms";
import { KeyRound } from "../icons";
import {
  canRetain,
  grantText,
  pts,
  teamFor,
  type AuctionCommand,
  type Retention,
} from "../shared";
import { useTheme } from "../theme";
import { Fold, Notice, Txt } from "../ui";
import { day } from "../words";
import {
  Act,
  Amount,
  Crest,
  pointsError,
  Problem,
  Select,
  Popup,
} from "./parts";
import type { Desk } from "./room";

// Who bids and who runs the auction, and the way in with a private code.
export function Access(props: Desk) {
  const { owner } = useAccount();
  const { room } = props;
  return (
    <View style={{ marginTop: 24 }}>
      {room.manager && <Grants {...props} />}
      {canRetain(room) && <Retain {...props} />}
      {!owner ? (
        <Act onPress={() => router.navigate("/signin")}>Sign in to join</Act>
      ) : (
        !room.conductor && !room.ownerTeamId && <Claim {...props} />
      )}
    </View>
  );
}

function Claim({ locked, send }: Desk) {
  const [code, type] = useState("");
  const [error, fail] = useState("");
  const claim = () => {
    if (!/^[0-9a-f]{24}$/i.test(code.trim()))
      return fail("Enter the 24 character invitation code.");
    void send({ action: "claim", code: code.trim() });
  };
  return (
    <Fold
      label="Enter invitation code"
      head={<Txt kind="card">Enter invitation code</Txt>}
    >
      <Field
        label="Invitation code"
        value={code}
        error={error}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect={false}
        maxLength={40}
        onChangeText={(text) => {
          type(text);
          fail("");
        }}
      />
      <Act tone="primary" disabled={locked} onPress={claim}>
        Claim role
      </Act>
    </Fold>
  );
}

function Grants({ room, locked, send }: Desk) {
  const { colors } = useTheme();
  type Change = {
    title: string;
    replace: boolean;
    teamId: string | null;
    seen: string | null;
  };
  const [change, review] = useState<Change>();
  const command = (c: Change): AuctionCommand => ({
    action: c.replace ? "invite" : "revoke",
    expectedVersion: room.version,
    teamId: c.teamId,
    seen: c.seen,
  });
  const seen = (teamId: string | null) =>
    room.access?.find((g) => g.teamId === teamId)?.id ?? null;
  return (
    <Fold label="Manage access" head={<Txt kind="card">Manage access</Txt>}>
      <Txt kind="note" tone="dim">
        Share a private code for each role. Each signed-in account can claim one
        role here.
      </Txt>
      {/* A saved copy leaves out who has a role. */}
      {!room.access ? (
        <Txt kind="note" tone="dim" style={{ marginTop: 10 }}>
          Connect to see who has a role.
        </Txt>
      ) : (
        [{ id: null, name: "Auctioneer" }, ...room.teams].map((t) => {
          const grant = room.access.find((g) => g.teamId === t.id);
          const role = { title: t.name, teamId: t.id, seen: seen(t.id) };
          return (
            <View
              key={t.id ?? "desk"}
              style={{
                paddingVertical: 12,
                gap: 10,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
              }}
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
              >
                {t.id ? (
                  <Crest room={room} id={t.id} />
                ) : (
                  <KeyRound size={22} color={colors.accent} />
                )}
                <View style={{ flex: 1 }}>
                  <Txt kind="nav">{t.name}</Txt>
                  <Txt kind="helper" tone="dim">
                    {grantText(grant, !!t.id, day)}
                  </Txt>
                </View>
              </View>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Act
                  style={{ flex: 1 }}
                  disabled={locked}
                  label={(grant ? "Replace " : "Invite ") + t.name}
                  onPress={() =>
                    grant
                      ? review({ ...role, replace: true })
                      : void send(command({ ...role, replace: true }))
                  }
                >
                  {grant ? "Replace" : "Invite"}
                </Act>
                {grant && (
                  <Act
                    style={{ flex: 1 }}
                    disabled={locked}
                    label={"Revoke " + t.name}
                    onPress={() => review({ ...role, replace: false })}
                  >
                    Revoke
                  </Act>
                )}
              </View>
            </View>
          );
        })
      )}
      {change && (
        <Popup
          title={
            (change.replace ? "Replace access · " : "Remove access · ") +
            change.title
          }
          onClose={() => review(undefined)}
        >
          <Txt kind="note" tone="dim">
            This immediately cancels the existing code or assignment.
          </Txt>
          {change.seen !== seen(change.teamId) ? (
            <Notice>
              Access changed while this was open. Close it and look again.
            </Notice>
          ) : (
            <Act
              tone="danger"
              disabled={locked}
              onPress={() => {
                review(undefined);
                void send(command(change));
              }}
            >
              {change.replace ? "Replace invitation" : "Revoke access"}
            </Act>
          )}
          <Act onPress={() => review(undefined)}>Cancel</Act>
        </Popup>
      )}
    </Fold>
  );
}

function Retain({ room, locked, send }: Desk) {
  const free = room.players.filter((p) => p.status === "available");
  const [teamId, choose] = useState(room.teams[0].id);
  const [playerId, pick] = useState("");
  const [price, type] = useState(String(room.settings!.base));
  const [draft, review] = useState<Retention>();
  const team = teamFor(room, teamId)!;
  const player = free.find((p) => p.id === playerId) ?? free[0];
  const amount = Number(price);
  const error =
    pointsError(price) ||
    (amount > team.remaining
      ? `Only ${pts(team.remaining)} available for ${team.name}.`
      : "");
  return (
    <Fold label="Retain player" head={<Txt kind="card">Retain player</Txt>}>
      <Txt kind="note" tone="dim" style={{ marginBottom: 12 }}>
        Reserve a player before the first lot. This immediately charges the
        team.
      </Txt>
      <Select
        label="Retaining team"
        empty=""
        options={room.teams.map((t) => ({ value: t.id, label: t.name }))}
        value={teamId}
        change={choose}
      />
      <Select
        label="Retained player"
        empty=""
        options={free.map((p) => ({ value: p.id, label: p.name }))}
        value={player.id}
        change={pick}
      />
      <Amount label="Retention cost · pts" value={price} change={type} />
      <View style={{ marginBottom: 12 }}>
        {error ? (
          <Problem>{error}</Problem>
        ) : (
          <Txt kind="helper" tone="dim">
            {pts(team.remaining)} available · {pts(team.remaining - amount)}{" "}
            after retention
          </Txt>
        )}
      </View>
      <Act
        disabled={locked || !!error}
        onPress={() =>
          review({
            action: "retain",
            teamId,
            amount,
            version: room.version,
            playerId: player.id,
          })
        }
      >
        Review retention
      </Act>
      {draft && (
        <Popup title="Confirm retention" onClose={() => review(undefined)}>
          <Txt kind="note">
            {room.players.find((p) => p.id === draft.playerId)?.name} joins{" "}
            {teamFor(room, draft.teamId)?.name} for {pts(draft.amount)}. This
            cannot be reversed.
          </Txt>
          {room.version !== draft.version && (
            <Notice>Room changed. Close and review again.</Notice>
          )}
          <Act onPress={() => review(undefined)}>Cancel</Act>
          {room.version === draft.version && (
            <Act
              tone="primary"
              disabled={locked}
              onPress={() => {
                review(undefined);
                void send(draft);
              }}
            >
              Confirm retention
            </Act>
          )}
        </Popup>
      )}
    </Fold>
  );
}
