import {
  Component,
  lazy,
  useEffect,
  useRef,
  type ComponentType,
  type ReactNode,
} from "react";
import { goTo } from "./routes";
import { Actions, Button, Title } from "./ui";

// A page's own file is gone after an update, or the connection was lost.
class MissingPage extends Error {}
export const page = <P,>(load: () => Promise<{ default: ComponentType<P> }>) =>
  lazy(() =>
    load().catch((error) => {
      throw new MissingPage(String(error));
    }),
  );

function Broken({ error, again }: { error: unknown; again: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const missing = error instanceof MissingPage;
  useEffect(() => {
    // The first screen in index.html would cover this.
    document.getElementById("first")?.remove();
    // The pressed button is gone, so a keyboard or a reader continues here.
    box.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={box} tabIndex={-1} role="alert" className="broken">
      <Title
        label="Cric360"
        title={
          missing
            ? "This page could not be loaded"
            : "Something went wrong on this page"
        }
        detail={
          missing
            ? "Cric360 may have been updated, or the connection was lost. Reload to get the newest version."
            : location.pathname.startsWith("/quick/")
              ? "Balls you scored are kept on this device."
              : "Try again. If it happens again, go to Home."
        }
      />
      <Actions>
        {missing ? (
          <Button tone="primary" onClick={() => location.reload()}>
            Reload
          </Button>
        ) : (
          <Button tone="primary" onClick={again}>
            Try again
          </Button>
        )}
        <Button
          onClick={() => {
            goTo("home");
            again();
          }}
        >
          Home
        </Button>
      </Actions>
    </div>
  );
}

// Keeps one failed page from emptying the whole website. It clears nothing
// that is stored, and another address starts fresh.
export class Crash extends Component<
  { route?: string; children: ReactNode },
  { failed?: { error: unknown } }
> {
  state: { failed?: { error: unknown } } = {};
  static getDerivedStateFromError(error: unknown) {
    return { failed: { error } };
  }
  componentDidUpdate(before: { route?: string }) {
    if (this.state.failed && before.route !== this.props.route) this.again();
  }
  again = () => this.setState({ failed: undefined });
  render() {
    const { failed } = this.state;
    return failed ? (
      <Broken error={failed.error} again={this.again} />
    ) : (
      this.props.children
    );
  }
}
// Draws inside the boundary, so a mistake in choosing the page counts too.
export const Drawn = ({ draw }: { draw: () => ReactNode }) => draw();
