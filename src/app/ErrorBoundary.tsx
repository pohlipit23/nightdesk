import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error("render_error", error.name);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section>
        <h1>Something stirred behind the desk</h1>
        <p>
          {/* Plain anchor: the router may be the thing that failed, and a full load resets state. */}
          <a href="/">Back to the desk</a>
        </p>
      </section>
    );
  }
}

