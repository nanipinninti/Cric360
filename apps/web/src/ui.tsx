import { routePath } from "./routes";
import { exitOverlay } from "./motion";
import {
  useState,
  createContext,
  useContext,
  useLayoutEffect,
  useId,
  useRef,
  type ReactNode,
  type ComponentProps,
} from "react";
import {
  X,
  ChevronRight,
  CheckCircle2,
  Info,
  TriangleAlert,
  LoaderCircle,
  type LucideIcon,
} from "lucide-react";
type Children = { children: ReactNode };
export function Brand() {
  return (
    <span className="brand">
      <i aria-hidden />
      Cric360
    </span>
  );
}
export function Title({
  label,
  title,
  tab,
  detail,
}: {
  label: string;
  title: string;
  // For the browser tab, when the heading alone does not name the page.
  tab?: string;
  detail?: ReactNode;
}) {
  return (
    <div className="title">
      <span className="kicker">{label}</span>
      <h1 data-title={tab}>{title}</h1>
      {detail && <p>{detail}</p>}
    </div>
  );
}
export function Button({
  tone = "secondary",
  className = "",
  ...rest
}: ComponentProps<"button"> & {
  tone?: "primary" | "secondary" | "danger" | "quiet";
}) {
  return <button className={"btn " + tone + " " + className} {...rest} />;
}
export function Action({
  to,
  children,
  primary = false,
}: { to: string; primary?: boolean } & Children) {
  return (
    <a
      href={routePath(to)}
      className={"btn " + (primary ? "primary" : "secondary")}
    >
      {children}
    </a>
  );
}
export function Actions({ children }: Children) {
  return <div className="actions">{children}</div>;
}
export function Card({ children, title }: { title?: string } & Children) {
  return (
    <section className="panel">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}
export function Field({ label, children }: { label: string } & Children) {
  return (
    <label className="field">
      {label}
      {children}
    </label>
  );
}
export function Switch({
  children,
  ...props
}: Children & ComponentProps<"input">) {
  return (
    <label className="toggle">
      <input {...props} type="checkbox" />
      <span>{children}</span>
    </label>
  );
}
export function LinkRow({
  to,
  title,
  detail,
  icon: Icon,
}: {
  to: string;
  title: string;
  detail?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <a className="linkRow" href={routePath(to)}>
      {Icon && <Icon size={18} />}
      <span>
        {title}
        {detail && <small>{detail}</small>}
      </span>
      <ChevronRight size={16} />
    </a>
  );
}
export function Notice({
  children,
  tone = "info",
  title,
}: { tone?: "error" | "info" | "success"; title?: string } & Children) {
  const Icon =
    tone === "error" ? TriangleAlert : tone === "success" ? CheckCircle2 : Info;
  return (
    <div
      className={"notice " + tone}
      role={
        tone === "error" ? "alert" : tone === "success" ? "status" : undefined
      }
    >
      <Icon size={19} />
      <div>
        {title && <b>{title}</b>}
        {children}
      </div>
    </div>
  );
}
export function Loading({ children }: Children) {
  return (
    <div className="loading" role="status">
      <LoaderCircle size={20} />
      {children}
    </div>
  );
}
export const Submission = createContext<{
  busy: boolean;
  error: string;
  owner?: string | null;
  clear: () => void;
}>({ busy: false, error: "", clear: () => {} });
export function Dialog({
  drawer = false,
  title,
  eyebrow,
  initials,
  children,
  onClose,
}: {
  drawer?: boolean;
  initials?: string;
  title: string;
  eyebrow?: string;
  onClose: () => void;
} & Children) {
  const submission = useContext(Submission);
  const id = useId();
  const busy = submission.owner === id && submission.busy;
  const error = submission.owner === id && submission.error;
  const pressed = useRef(false);
  function dismiss() {
    if (!busy) {
      if (error) submission.clear();
      onClose();
    }
  }
  const ref = useRef<HTMLDialogElement>(null);
  // Long menus can hold a failed action's message below the visible area.
  useLayoutEffect(() => {
    if (error)
      ref.current
        ?.querySelector(".dialogBody > .notice:last-child")
        ?.scrollIntoView({ block: "nearest" });
  }, [error]);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    const initialRoute = location.pathname;
    document.querySelector(".departingShade")?.remove();
    dialog.showModal();
    const viewport = window.visualViewport;
    function measure() {
      if (drawer && trigger instanceof HTMLElement) {
        const rect = trigger.getBoundingClientRect();
        dialog.style.setProperty(
          "--anchor-top",
          Math.max(10, Math.min(76, rect.bottom + 6)) + "px",
        );
        dialog.style.setProperty(
          "--anchor-right",
          Math.max(12, Math.min(innerWidth - 346, innerWidth - rect.right)) +
            "px",
        );
      }
      if (viewport && viewport.scale === 1) {
        dialog.style.setProperty("--visible-height", viewport.height + "px");
        dialog.style.setProperty(
          "--keyboard",
          Math.max(0, innerHeight - viewport.height - viewport.offsetTop) +
            "px",
        );
      }
    }
    measure();
    viewport?.addEventListener("resize", measure);
    viewport?.addEventListener("scroll", measure);
    return () => {
      viewport?.removeEventListener("resize", measure);
      viewport?.removeEventListener("scroll", measure);
      if (initialRoute === location.pathname) exitOverlay(dialog);
      dialog.close();
      if (
        initialRoute === location.pathname &&
        trigger instanceof HTMLElement &&
        trigger.isConnected
      )
        trigger.focus({ preventScroll: true });
    };
  }, [drawer]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className="dialog"
      data-drawer={drawer || undefined}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onPointerDown={(e) => {
        pressed.current = e.target === ref.current;
      }}
      onClick={(e) => {
        if (pressed.current && e.target === ref.current) dismiss();
      }}
    >
      <header className="dialogHeader">
        {initials && (
          <span className="initials" aria-hidden>
            {initials}
          </span>
        )}
        <div>
          {eyebrow && <span className="kicker">{eyebrow}</span>}
          <h2 id={id}>{title}</h2>
        </div>
        <button
          className="icon"
          type="button"
          aria-label="Close"
          disabled={busy}
          onClick={dismiss}
        >
          <X size={18} />
        </button>
      </header>
      <div className="dialogBody">
        {children}
        {busy ? (
          <Loading>Saving…</Loading>
        ) : (
          error && <Notice tone="error">{error}</Notice>
        )}
      </div>
    </dialog>
  );
}
export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: ReactNode[][];
}) {
  return (
    <div className="tableWrap">
      <table className="data">
        <caption className="sr">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((item, j) =>
                j ? (
                  <td key={j}>{item}</td>
                ) : (
                  <th key={j} scope="row">
                    {item}
                  </th>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Keep native Tab and Enter behavior. Arrows move focus without changing the view.
export function moveChoice(event: React.KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  const keys = [
    "ArrowDown",
    "ArrowUp",
    "ArrowRight",
    "ArrowLeft",
    "Home",
    "End",
  ];
  if (!keys.includes(event.key)) return;
  const options = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      "button[aria-pressed]:enabled",
    ),
  );
  const current = options.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  event.preventDefault();
  const delta = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : -1;
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? options.length - 1
        : (current + delta + options.length) % options.length;
  options[next].focus();
}

export function Skeleton({ label }: { label: string }) {
  return (
    <div className="placeholder" role="status">
      <span className="sr">{label}</span>
      <i className="skeleton" />
      <div>
        <i className="skeleton" />
        <i className="skeleton" />
      </div>
    </div>
  );
}
export function Status({
  children,
  tone = "normal",
}: Children & { tone?: "normal" | "live" | "positive" }) {
  return <span className={"statusMark " + tone}>{children}</span>;
}
export function TipButton({
  label,
  children,
  ...rest
}: Children & ComponentProps<"button"> & { label: string }) {
  const [hidden, hide] = useState(false);
  return (
    <button
      type="button"
      className="icon withTip"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === "Escape") hide(true);
      }}
      onPointerEnter={() => hide(false)}
      onFocus={() => hide(false)}
      {...rest}
    >
      {children}
      {!hidden && <span aria-hidden>{label}</span>}
    </button>
  );
}

export function Notifications({
  children,
  unread = 0,
  icon,
}: Children & { unread?: number; icon: ReactNode }) {
  const id = useId(),
    panel = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const node = panel.current!,
      button = trigger.current!;
    function place() {
      if (!node.matches(":popover-open")) return;
      const pos = button.getBoundingClientRect();
      if (!pos.height || pos.bottom <= 0) {
        node.hidePopover();
        return;
      }
      node.style.top = pos.bottom + 6 + "px";
      node.style.right =
        Math.max(
          12,
          Math.min(innerWidth - node.offsetWidth - 12, innerWidth - pos.right),
        ) + "px";
      node.style.maxHeight =
        Math.max(100, innerHeight - pos.bottom - 76) + "px";
    }
    node.addEventListener("toggle", place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place);
    return () => {
      node.removeEventListener("toggle", place);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, []);
  return (
    <>
      <button
        type="button"
        aria-label={"Notifications" + (unread ? ", " + unread + " unread" : "")}
        ref={trigger}
        className="icon alerts"
        popoverTarget={id}
        onClick={() => {
          const pos = trigger.current!.getBoundingClientRect();
          panel.current!.style.top = pos.bottom + 6 + "px";
          panel.current!.style.right =
            Math.max(12, Math.min(innerWidth - 320, innerWidth - pos.right)) +
            "px";
        }}
      >
        {icon}
      </button>
      <div
        className="alertPanel"
        role="region"
        aria-label="Notifications"
        ref={panel}
        id={id}
        popover="auto"
      >
        <div className="dialogHeader">
          <h2>Notifications</h2>
          <button
            type="button"
            className="icon"
            aria-label="Close"
            onClick={() => {
              panel.current?.hidePopover();
              trigger.current?.focus();
            }}
          >
            <X size={18} />
          </button>
        </div>
        <div className="dialogBody">{children}</div>
      </div>
    </>
  );
}
