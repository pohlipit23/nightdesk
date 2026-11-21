import { Component, type ReactNode } from "react";
import { classifyApiError } from "./api-error-kind";
import type { ApiErrorKind } from "./api-error-kind";
import { API_ERROR_HEADINGS, ApiErrorState } from "./api-error-state";
import { shellCopy } from "./shell-copy";
import { useRouteAnnouncer } from "./use-route-announcer";
import "./shell.css";

interface Props {
  children: ReactNode;
  // True when the boundary wraps the Shell, so there is no surrounding <main> to sit inside.
  standalone?: boolean;
}

const copy = shellCopy.error;

type ApiErrorStateKind = Exclude<ApiErrorKind, { kind: "other" }>;

export function ErrorPage({ standalone = false }: { standalone?: boolean }) {
  useRouteAnnouncer(copy.plain);
  const Wrapper = standalone ? "main" : "div";
  return (
    <Wrapper data-slot="shell-scene" data-standalone={standalone ? "" : undefined}>
      <section data-slot="shell-notice" data-kind="error">
        <h1 tabIndex={-1} data-slot="costume-heading">
          <span data-slot="costume-name">{copy.costume}</span> <span data-slot="costume-plain">{copy.plain}</span>
        </h1>
        <p data-part="note">
          {copy.note} {copy.next}
        </p>
        {/* Plain anchor: the router may be the thing that failed, and a full load resets state. */}
        <a href="/" data-part="action">
          {shellCopy.home}
        </a>
      </section>
    </Wrapper>
  );
}

/** An API error that took the whole page: a scene change, so its heading is the h1, takes focus and the title. */
function BoundaryApiError({ kind, onRetry, standalone }: { kind: ApiErrorStateKind; onRetry: () => void; standalone: boolean }) {
  useRouteAnnouncer(API_ERROR_HEADINGS[kind.kind]);
  const Wrapper = standalone ? "main" : "div";
  return (
    <Wrapper data-slot="shell-scene" data-standalone={standalone ? "" : undefined}>
      <div data-slot="shell-notice" data-kind="api-error">
        <ApiErrorState kind={kind} onRetry={onRetry} headingLevel={1} />
      </div>
    </Wrapper>
  );
}

export class ErrorBoundary extends Component<Props, { failed: boolean; error: unknown }> {
  state = { failed: false, error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { failed: true, error };
  }
  componentDidCatch(error: Error) {
    console.error("render_error", error.name);
  }
  // Rendering the children again repeats the call that failed, which is what Try again means.
  private retry = () => this.setState({ failed: false, error: null });
  render() {
    if (!this.state.failed) return this.props.children;
    const kind = classifyApiError(this.state.error);
    if (kind.kind !== "other") {
      return <BoundaryApiError kind={kind} onRetry={this.retry} standalone={this.props.standalone ?? false} />;
    }
    return <ErrorPage standalone={this.props.standalone ?? false} />;
  }
}
