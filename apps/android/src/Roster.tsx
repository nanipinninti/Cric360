import { useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { ArrowDown, ArrowUp, Ellipsis, Star, Trash2 } from "./icons";
import { rosterErrors, rosterLimit } from "./shared";
import { useTheme } from "./theme";
import { Button, TextLink, Txt } from "./ui";

export type Row = { id: number; name: string };
export const emptyRoster: Row[] = [
  { id: 0, name: "" },
  { id: 1, name: "" },
];
export const rosterNames = (rows: Row[]) =>
  rows.map((row) => row.name.trim()).filter(Boolean);

// A team's names in batting order. Empty rows are left out.
export function Roster({
  rows,
  change,
  locked,
  label: title = "Batting order",
  hint = "Optional. Players can be added later.",
  captain,
  lead,
}: {
  rows: Row[];
  change: (rows: Row[]) => void;
  locked: boolean;
  label?: string;
  hint?: string;
  // The captain's row, and what changes it. Without `lead` nobody asks.
  captain?: number;
  lead?: (id: number | undefined) => void;
}) {
  const { colors } = useTheme();
  const [open, show] = useState<number>();
  const [removed, keep] = useState<{ row: Row; index: number }>();
  const fields = useRef(new Map<number, { focus(): void; blur(): void }>());
  // The row that asks for the keyboard once it is drawn.
  const wanted = useRef<number>(undefined);
  const errors = rosterErrors(rows, true);
  const full = rows.length >= rosterLimit;
  const add = () => {
    const id = Math.max(...rows.map((r) => r.id), removed?.row.id ?? 0) + 1;
    wanted.current = id;
    change([...rows, { id, name: "" }]);
  };
  const move = (index: number, by: number) => {
    const next = [...rows];
    next.splice(index + by, 0, ...next.splice(index, 1));
    change(next);
  };
  return (
    <View accessibilityLabel={title} style={{ marginTop: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Txt kind="nav">Batting order</Txt>
        <Txt kind="nav" tone="dim">
          {rosterNames(rows).length} / {rosterLimit}
        </Txt>
      </View>
      <Txt kind="helper" tone="dim" style={{ marginBottom: 8 }}>
        {hint}
      </Txt>
      {rows.map((row, i) => {
        const label = "Player " + (i + 1);
        const expanded = open === row.id;
        return (
          <View
            key={row.id}
            style={{ borderBottomWidth: 1, borderBottomColor: colors.line }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <Txt
                kind="caption"
                tone="dim"
                importantForAccessibility="no"
                aria-hidden
                style={{ width: 22, fontVariant: ["tabular-nums"] }}
              >
                {String(i + 1).padStart(2, "0")}
              </Txt>
              <TextInput
                ref={(field) => {
                  if (!field) return void fields.current.delete(row.id);
                  fields.current.set(row.id, field);
                  if (wanted.current === row.id) {
                    wanted.current = undefined;
                    field.focus();
                  }
                }}
                accessibilityLabel={
                  errors[i] ? label + ". " + errors[i] : label
                }
                placeholder="Name"
                placeholderTextColor={colors.dim}
                editable={!locked}
                autoComplete="off"
                autoCorrect={false}
                autoCapitalize="words"
                maxLength={50}
                value={row.name}
                onChangeText={(name) =>
                  change(rows.map((r) => (r === row ? { ...r, name } : r)))
                }
                returnKeyType={i === rosterLimit - 1 ? "done" : "next"}
                submitBehavior="submit"
                onSubmitEditing={() => {
                  const next = rows[i + 1];
                  if (next) fields.current.get(next.id)?.focus();
                  else if (!full) add();
                  else fields.current.get(row.id)?.blur();
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 50,
                  paddingVertical: 11,
                  fontFamily: "GoogleSansFlex_400Regular",
                  fontSize: 16,
                  color: colors.ink,
                }}
              />
              {captain === row.id && (
                <Txt kind="caption" tone="accent">
                  Captain
                </Txt>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"Actions for " + label}
                accessibilityState={{ expanded }}
                aria-expanded={expanded}
                disabled={locked}
                onPress={() => show(expanded ? undefined : row.id)}
                style={{
                  width: 48,
                  height: 48,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Ellipsis size={20} color={colors.dim} />
              </Pressable>
            </View>
            {!!errors[i] && (
              <Txt
                kind="helper"
                color={colors.danger}
                accessibilityLiveRegion="polite"
                style={{ marginLeft: 32, marginBottom: 8 }}
              >
                {errors[i]}
              </Txt>
            )}
            {expanded && (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  columnGap: 20,
                  marginLeft: 32,
                }}
              >
                {lead && (
                  <TextLink
                    icon={Star}
                    onPress={() =>
                      lead(captain === row.id ? undefined : row.id)
                    }
                  >
                    {captain === row.id ? "Clear captain" : "Make captain"}
                  </TextLink>
                )}
                {i > 0 && (
                  <TextLink icon={ArrowUp} onPress={() => move(i, -1)}>
                    Move up
                  </TextLink>
                )}
                {i < rows.length - 1 && (
                  <TextLink icon={ArrowDown} onPress={() => move(i, 1)}>
                    Move down
                  </TextLink>
                )}
                {rows.length > 2 && (
                  <TextLink
                    icon={Trash2}
                    onPress={() => {
                      keep({ row, index: i });
                      change(rows.filter((r) => r !== row));
                    }}
                  >
                    Remove
                  </TextLink>
                )}
              </View>
            )}
          </View>
        );
      })}
      {removed && !full && !rows.some((r) => r.id === removed.row.id) && (
        <TextLink
          onPress={() => {
            const next = [...rows];
            next.splice(removed.index, 0, removed.row);
            change(next);
            keep(undefined);
          }}
        >
          {"Undo: " + (removed.row.name.trim() || "player") + " removed"}
        </TextLink>
      )}
      {full ? (
        <Txt kind="helper" tone="dim" style={{ marginTop: 12 }}>
          15-player limit reached.
        </Txt>
      ) : (
        <Button
          busy={locked}
          style={{ alignSelf: "flex-start", marginTop: 14 }}
          onPress={add}
        >
          Add player
        </Button>
      )}
    </View>
  );
}
