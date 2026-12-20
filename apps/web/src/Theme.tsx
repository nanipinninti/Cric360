import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { Check, Monitor, Moon, Sun, ChevronDown } from "lucide-react";

const modes = { light: Sun, dark: Moon, system: Monitor };
type Mode = keyof typeof modes;
const options = Object.keys(modes) as Mode[];
function preference(): Mode {
  try {
    const value = localStorage.getItem("theme");
    if (value === "dark" || value === "light") return value;
  } catch {
    /* Storage can be blocked in private windows. */
  }
  return "system";
}
const media = matchMedia("(prefers-color-scheme: dark)");
export function useTheme() {
  const [theme, choose] = useState(preference);
  const [dark, update] = useState(media.matches);
  const system = dark ? "dark" : "light";
  useLayoutEffect(() => {
    const root = document.documentElement;
    const next = theme === "system" ? system : theme;
    if (root.dataset.theme === next) return;
    // Paint text and surfaces in the same frame, including during hover.
    root.classList.add("changingTheme");
    root.dataset.theme = next;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        root.classList.remove("changingTheme"),
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      root.classList.remove("changingTheme");
    };
  }, [theme, system]);
  useEffect(() => {
    const sync = () => update(media.matches);
    const storage = (event: StorageEvent) => {
      if (event.key === "theme" || event.key === null) choose(preference());
    };
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", storage);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", storage);
    };
  }, []);
  function set(value: Mode) {
    choose(value);
    try {
      localStorage.setItem("theme", value);
    } catch {
      /* Keep this tab usable. */
    }
  }
  return { theme, set, system };
}
export type Appearance = ReturnType<typeof useTheme>;
export function ThemePicker({ theme, set, system }: Appearance) {
  const [open, show] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const Icon = modes[theme];
  useLayoutEffect(() => {
    if (!open) return;
    const menu = panel.current!;
    const button = trigger.current!;
    function place() {
      const pos = button.getBoundingClientRect();
      const below =
        innerHeight -
        pos.bottom -
        (matchMedia("(max-width: 950px)").matches ? 90 : 16);
      menu.classList.toggle(
        "above",
        below < menu.scrollHeight + 8 && pos.top > below,
      );
      menu.style.maxHeight = Math.max(90, Math.max(pos.top - 16, below)) + "px";
      const right = pos.right - menu.offsetWidth;
      menu.style.right = Math.min(0, right - 12) + "px";
    }
    function outside(e: PointerEvent) {
      if (!button.parentElement?.contains(e.target as Node)) show(false);
    }
    place();
    menu
      .querySelector<HTMLElement>("[aria-checked=true]")
      ?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", place);
    };
  }, [open]);
  function close() {
    show(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <div
      className="appearance"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
      onKeyDown={(e) => {
        if ((e.key === "Escape" || (e.key === "Tab" && e.shiftKey)) && open) {
          e.preventDefault();
          close();
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        if (!open) {
          show(true);
          return;
        }
        const items = Array.from(panel.current!.querySelectorAll("button"));
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                items.length;
        items[next].focus();
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="icon themeButton"
        data-choice={theme}
        aria-label="Appearance"
        aria-description={"Selected: " + theme}
        aria-controls={open ? id : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        <Icon key={theme} size={18} aria-hidden />
        <ChevronDown size={12} />
      </button>
      {open && (
        <div
          id={id}
          className="themeMenu"
          role="menu"
          aria-label="Choose appearance"
          ref={panel}
        >
          <span className="kicker" aria-hidden="true">
            Appearance
          </span>
          {options.map((value) => {
            const Glyph = modes[value],
              label = value[0].toUpperCase() + value.slice(1);
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-label={label}
                aria-checked={theme === value}
                tabIndex={-1}
                onClick={() => {
                  set(value);
                  close();
                }}
              >
                <span aria-hidden="true" className={"modeSample " + value}>
                  <Glyph size={17} />
                </span>
                <span>
                  {label}
                  <small>
                    {value === "system"
                      ? "Device · " + system
                      : value === "light"
                        ? "Daylight palette"
                        : "Night palette"}
                  </small>
                </span>
                {theme === value && <Check size={17} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
