import {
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
export function Dialog({
  title,
  eyebrow,
  children,
  onClose,
}: { title: string; eyebrow?: string; onClose: () => void } & Children) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className="dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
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
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        {children}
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
