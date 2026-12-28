import { Component, type ReactNode } from "react";

/**
 * For the parts mounted beside every page (App.tsx, the Assistant, the phone's account sheet):
 * one that crashes, or whose code can't be fetched, draws nothing, and the page goes on. Without
 * it React takes down the whole tree, since the pages' ErrorBoundary is inside, not around, them.
 */
export class QuietBoundary extends Component<
  { children: ReactNode; /** Told once, for a part someone asked for by hand. */ onCrash?: () => void },
  { crashed: boolean }
> {
  override state = { crashed: false };

  static getDerivedStateFromError(): { crashed: boolean } {
    return { crashed: true };
  }

  override componentDidCatch(error: Error): void {
    console.error("[app] a part beside the page crashed", error);
    this.props.onCrash?.();
  }

  override render(): ReactNode {
    return this.state.crashed ? null : this.props.children;
  }
}
