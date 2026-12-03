import { cn } from "@/lib/utils";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  componentName: string;
}

class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, componentName: "Unknown component" };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    console.error("StoreTally runtime error", error);
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const componentName = (info.componentStack || "").match(/\n\s+in ([^\s(]+)/)?.[1] || (info.componentStack || "").match(/\n\s+at ([^\s(]+)/)?.[1] || "Unknown component";
    console.error("StoreTally component crash", { error, componentName, componentStack: info.componentStack });
    this.setState({ componentName });
  }

  render() {
    if (this.state.hasError) {
      const error = this.state.error;
      const stack = error?.stack?.split("\n").slice(0, 10).join("\n") || "No stack trace available.";
      return (
        <div className="flex items-center justify-center min-h-screen p-8 bg-background">
          <div className="flex flex-col items-center w-full max-w-2xl p-8">
            <AlertTriangle size={48} className="text-destructive mb-6 flex-shrink-0" />
            <h2 className="text-xl mb-4">An unexpected error occurred.</h2>
            <div className="p-4 w-full rounded bg-muted overflow-auto mb-6">
              <p className="text-sm font-semibold mb-3">Component: {this.state.componentName}</p>
              <p className="text-sm mb-3">Message: {error?.message || "Unknown error"}</p>
              <pre className="text-sm text-muted-foreground whitespace-break-spaces">{stack}</pre>
            </div>
            <button
              onClick={() => window.location.reload()}
              className={cn("flex items-center gap-2 px-4 py-2 rounded-lg", "bg-primary text-primary-foreground", "hover:opacity-90 cursor-pointer")}
            >
              <RotateCcw size={16} />
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
