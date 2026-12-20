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
  detail,
}: {
  label: string;
  title: string;
  detail?: ReactNode;
}) {
  return (
    <div className="title">
      <span className="kicker">{label}</span>
      <h1>{title}</h1>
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
    <a href={"#" + to} className={"btn " + (primary ? "primary" : "secondary")}>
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
    <a className="linkRow" href={"#" + to}>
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
  clear: () => void;
}>({ busy: false, error: "", clear: () => {} });
export function Dialog({
  drawer = false,
  title,
  eyebrow,
  children,
  onClose,
}: {
  drawer?: boolean;
  title: string;
  eyebrow?: string;
  onClose: () => void;
} & Children) {
  const { busy, error, clear } = useContext(Submission);
  const pressed = useRef(false);
  function dismiss() {
    if (!busy) {
      clear();
      onClose();
    }
  }
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    const initialRoute = location.hash;
    dialog.showModal();
    return () => {
      if (initialRoute === location.hash) exitOverlay(dialog);
      dialog.close();
      if (
        initialRoute === location.hash &&
        trigger instanceof HTMLElement &&
        trigger.isConnected
      )
        trigger.focus({ preventScroll: true });
    };
  }, []);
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
      <div className="dialogContent">
        <div className="between">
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
            <X />
          </button>
        </div>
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
