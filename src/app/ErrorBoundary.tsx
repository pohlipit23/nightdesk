import { Component, type ReactNode } from "react";
import { classifyApiError } from "./api-error-kind";
import { ApiErrorState } from "./api-error-state";

interface Props {
  children: ReactNode;
  // True when the boundary wraps the Shell, so there is no surrounding <main> to sit inside.
  standalone?: boolean;
}

export function ErrorPage({ standalone = false }: { standalone?: boolean }) {
  const Wrapper = standalone ? "main" : "section";
  return (
    <Wrapper>
      <h1>Something stirred behind the desk</h1>
      <p>This page could not be shown.</p>
      <p>
        {/* Plain anchor: the router may be the thing that failed, and a full load resets state. */}
        <a href="/">Back to the desk</a>
      </p>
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
      const state = <ApiErrorState kind={kind} onRetry={this.retry} />;
      return this.props.standalone ? <main>{state}</main> : state;
    }
    return <ErrorPage standalone={this.props.standalone ?? false} />;
  }
}
