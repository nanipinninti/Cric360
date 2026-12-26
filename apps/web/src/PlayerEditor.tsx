import {
  forwardRef,
  type ReactNode,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Ellipsis,
  Plus,
  Trash2,
  Undo2,
  Star,
  ArrowLeftRight,
} from "lucide-react";
import type { Team } from "../../../packages/contracts/src/quick";
import "./playerEditor.css";

const limit = 15;
function player(id: number, name = "", captain = false) {
  return { id, name, captain, bench: false, pasteError: false };
}
type Row = ReturnType<typeof player>;
type Props = {
  disabled: boolean;
  onChange: () => void;
  side?: string;
  initial?: Team;
  children?: ReactNode;
  // Empty rows are fine and are left out.
  optional?: boolean;
};
export type PlayerEditorHandle = {
  read: (requireLineup?: boolean) => string[] | null;
  // Fills the first empty row. Returns what went wrong, or nothing.
  add: (name: string) => string;
};

function validate(rows: Row[], optional = false) {
  const seen = new Map<string, number>();
  return rows.map((row, index) => {
    const value = row.name.trim();
    if (row.pasteError || /\p{Cc}/u.test(value))
      return "Use one name without line breaks or control characters.";
    if (!value) return optional ? "" : "Enter a player name.";
    if (value.length > 50) return "Use 50 characters or fewer.";
    const key = value.normalize().toLowerCase();
    if (seen.has(key)) return `Already listed as player ${seen.get(key)}.`;
    seen.set(key, index + 1);
    return "";
  });
}

export const PlayerEditor = forwardRef<PlayerEditorHandle, Props>(
  function PlayerEditor(
    { side, initial, onChange, disabled, children, optional },
    ref,
  ) {
    const [rows, setRows] = useState(() =>
      (initial?.players ?? ["", ""]).map((name, i) =>
        player(i, name, initial?.captain === i),
      ),
    );
    const nextId = useRef(rows.length);
    const [reviewed, setReviewed] = useState(false);
    const [open, setOpen] = useState<number | null>(null);
    const [removed, setRemoved] = useState<{ row: Row; index: number } | null>(
      null,
    );
    const [announcement, announce] = useState("");
    const root = useRef<HTMLDivElement>(null);
    const prefix = useId();
    const errors = validate(rows, optional);
    const named = rows.filter((row) => row.name.trim());
    const playing = named.filter((row) => !row.bench);
    const tooFew = rows.filter((row) => !row.bench).length < 2;
    const atLimit = rows.length === limit;
    const title = side ? `Team ${side} batting order` : "Batting order";

    function focus(id: number, actions = false) {
      const target = root.current?.querySelector<HTMLElement>(
        `[data-player="${id}"] .pe-control ${actions ? "button" : "input"}`,
      );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    }
    useImperativeHandle(ref, () => ({
      read(requireLineup = true) {
        const invalid = errors.findIndex(Boolean);
        if (invalid !== -1) {
          flushSync(() => setReviewed(true));
          focus(rows[invalid].id);
          return null;
        }
        if (requireLineup && tooFew) {
          focus(rows.find((row) => row.bench)!.id, true);
          return null;
        }
        return (optional ? named : rows).map((row) => row.name.trim());
      },
      add(name) {
        const same = (s: string) => s.trim().normalize().toLowerCase();
        if (rows.some((row) => same(row.name) === same(name)))
          return name + " is already in this team.";
        const empty = rows.find((row) => !row.name.trim());
        if (!empty && atLimit) return "A team can have 15 players.";
        // Undo would go past the limit.
        if (!empty && rows.length === limit - 1) setRemoved(null);
        change(
          empty
            ? rows.map((row) =>
                row === empty ? { ...row, name, pasteError: false } : row,
              )
            : [...rows, player(nextId.current++, name)],
        );
        return "";
      },
    }));

    function change(next: Row[], message = "") {
      setRows(next);
      setOpen(null);
      announce(message);
      onChange();
    }
    function add() {
      if (atLimit) return;
      const next = player(nextId.current++);
      flushSync(() => {
        if (rows.length === limit - 1) setRemoved(null);
        change([...rows, next], `Player ${rows.length + 1} added.`);
      });
      focus(next.id);
    }
    function remove(index: number) {
      const row = rows[index];
      const next = rows.filter((item) => item !== row);
      flushSync(() => {
        setRemoved({ row, index });
        change(next);
      });
      const action =
        root.current?.querySelector<HTMLButtonElement>(".pe-undo button");
      action?.focus({ preventScroll: true });
      action?.scrollIntoView({ block: "nearest" });
    }
    function undo() {
      if (!removed) return;
      const { row, index } = removed;
      const next = [...rows];
      next.splice(index, 0, {
        ...row,
        captain: row.captain && !rows.some((item) => item.captain),
      });
      flushSync(() => {
        setRemoved(null);
        change(next, `Player ${index + 1} restored.`);
      });
      focus(row.id);
    }
    function move(index: number, offset: number) {
      const next = [...rows];
      const [row] = next.splice(index, 1);
      next.splice(index + offset, 0, row);
      flushSync(() =>
        change(
          next,
          `Player ${index + 1} moved to position ${index + offset + 1}.`,
        ),
      );
      focus(row.id, true);
    }
    function assign(row: Row, role: "captain" | "bench") {
      const captain = role === "captain";
      const next = rows.map((item) =>
        item === row
          ? {
              ...row,
              bench: !captain && !row.bench,
              captain: captain && !row.captain,
            }
          : captain
            ? { ...item, captain: false }
            : item,
      );
      change(
        next,
        captain
          ? row.captain
            ? "Captain cleared."
            : "Captain selected."
          : row.bench
            ? "Returned to play."
            : row.captain
              ? "Moved to bench. Captain cleared."
              : "Moved to bench.",
      );
      focus(row.id, true);
    }
    return (
      <div className="pe" role="group" aria-label={title} ref={root}>
        <div className="pe-header">
          <div className="pe-heading">
            <span>Batting order</span>
            <span className="pe-count">
              <strong>{named.length}</strong> / {limit}
              <span className="sr"> players</span>
            </span>
          </div>
          <div className="pe-detail">
            {named.length < 2
              ? optional
                ? "Optional. Players can be added later."
                : "Minimum 2 players"
              : side
                ? `${playing.length} playing · ${named.length - playing.length} on bench`
                : "Use the three dots to reorder players."}
          </div>
        </div>
        <div className="pe-list">
          {rows.map((row, i) => {
            const label = side
              ? `Team ${side} player ${i + 1}`
              : `Player ${i + 1}`;
            const expanded = open === row.id;
            const error =
              (reviewed || row.pasteError || row.name.trim()) && errors[i];
            const id = prefix + "-" + row.id;
            const role = row.captain ? "Captain" : row.bench ? "Bench" : "";
            return (
              <div
                className="pe-row"
                key={row.id}
                data-player={row.id}
                onKeyDown={(e) => {
                  if (expanded && e.key === "Escape") {
                    e.stopPropagation();
                    setOpen(null);
                    focus(row.id, true);
                  }
                }}
              >
                {removed && i === Math.min(removed.index, rows.length - 1) && (
                  <div className="pe-undo">
                    <span role="status">
                      {removed.row.captain ? "Captain" : "Player"}{" "}
                      {removed.row.name.trim() || removed.index + 1} removed.
                    </span>
                    <button type="button" onClick={undo} disabled={disabled}>
                      <Undo2 size={16} />
                      Undo
                    </button>
                  </div>
                )}
                <div className="pe-control">
                  <span className="pe-number" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <input
                    aria-label={label}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Name"
                    disabled={disabled}
                    value={row.name}
                    aria-required={!optional}
                    aria-invalid={!!error}
                    aria-describedby={
                      error ? id + "-error" : role ? id + "-role" : undefined
                    }
                    enterKeyHint={i === limit - 1 ? "done" : "next"}
                    onPaste={(e) => {
                      if (/\p{Cc}/u.test(e.clipboardData.getData("text"))) {
                        e.preventDefault();
                        change(
                          rows.map((item) =>
                            item === row ? { ...item, pasteError: true } : item,
                          ),
                        );
                      }
                    }}
                    onChange={(e) =>
                      change(
                        rows.map((item) =>
                          item === row
                            ? {
                                ...item,
                                name: e.target.value,
                                pasteError: false,
                              }
                            : item,
                        ),
                      )
                    }

                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      // A composing Enter can still trigger implicit form submission.
                      e.preventDefault();
                      if (
                        e.repeat ||
                        e.nativeEvent.isComposing ||
                        e.nativeEvent.keyCode === 229
                      )
                        return;
                      if (rows[i + 1]) focus(rows[i + 1].id);
                      else if (!atLimit) add();
                      else e.currentTarget.blur();
                    }}
                  />
                  {role && (
                    <span
                      id={id + "-role"}
                      className={row.bench ? "pe-bench" : "pe-captain"}
                    >
                      {role}
                    </span>
                  )}
                  <button
                    type="button"
                    className={side ? undefined : "pe-more"}
                    aria-label={"Actions for " + label}
                    aria-expanded={expanded}
                    aria-controls={expanded ? id + "-actions" : undefined}
                    disabled={disabled}
                    onClick={(e) => {
                      e.currentTarget.focus({ preventScroll: true });
                      flushSync(() => setOpen(expanded ? null : row.id));
                      if (!expanded)
                        e.currentTarget
                          .closest(".pe-row")
                          ?.scrollIntoView({ block: "nearest" });
                    }}
                  >
                    {side ? (
                      <>
                        Actions <ChevronDown size={15} aria-hidden="true" />
                      </>
                    ) : (
                      <Ellipsis size={22} aria-hidden="true" />
                    )}
                  </button>
                </div>
                {error && (
                  <div role="alert" className="pe-error" id={id + "-error"}>
                    {error}
                  </div>
                )}
                {expanded && (
                  <div
                    className="pe-options"
                    id={id + "-actions"}
                    role="group"
                    aria-label={label + " options"}
                  >
                    <button
                      type="button"
                      disabled={disabled || !i}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp size={16} />
                      Move up
                    </button>
                    <button
                      type="button"
                      disabled={disabled || i === rows.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown size={16} />
                      Move down
                    </button>
                    {side && (
                      <>
                        <button
                          type="button"
                          disabled={disabled || row.bench}
                          onClick={() => assign(row, "captain")}
                        >
                          <Star size={16} />
                          {row.captain ? "Clear captain" : "Make captain"}
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => assign(row, "bench")}
                        >
                          <ArrowLeftRight size={16} />
                          {row.bench ? "Return to play" : "Move to bench"}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="pe-remove"
                      disabled={disabled || rows.length <= 2}
                      onClick={() => remove(i)}
                    >
                      <Trash2 size={16} />
                      Remove
                    </button>
                  </div>
                )}
                {side && !row.bench && (
                  <input
                    type="hidden"
                    name={"playing" + side}
                    value={row.name.trim()}
                  />
                )}
                {side && row.captain && (
                  <input
                    type="hidden"
                    name={"captain" + side}
                    value={row.name.trim()}
                  />
                )}
              </div>
            );
          })}
        </div>
        {tooFew && (
          <div role="alert" className="pe-error">
            At least two players must be playing.
          </div>
        )}
        <div className="pe-footer">
          <button
            type="button"
            className="pe-add"
            disabled={disabled || atLimit}
            onClick={add}
          >
            <Plus size={18} />
            Add player
          </button>
          {children}
        </div>
        {atLimit && <div className="pe-detail">15-player limit reached.</div>}
        <span role="status" className="sr">
          {announcement}
        </span>
      </div>
    );
  },
);
