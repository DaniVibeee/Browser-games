import { Component, type ErrorInfo, type ReactNode } from 'react';

interface GameErrorBoundaryProps {
  children: ReactNode;
  /** Called when the player chooses "Back to menu". */
  onExit?: () => void;
  title?: string;
  message?: string;
  backLabel?: string;
}

interface GameErrorBoundaryState {
  hasError: boolean;
}

/**
 * Catches render/lifecycle errors in a game screen so a single broken game
 * shows a recoverable panel instead of unmounting/crashing the whole app.
 * The error is logged (console.error) where e2e error tracking can see it.
 */
export class GameErrorBoundary extends Component<GameErrorBoundaryProps, GameErrorBoundaryState> {
  state: GameErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): GameErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Game screen error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      const { title, message, backLabel, onExit } = this.props;
      return (
        <main className="main narrow">
          <div className="panel" role="alert">
            <h2>{title ?? 'Something went wrong'}</h2>
            <p className="muted" style={{ margin: '8px 0 16px' }}>
              {message ?? 'The game hit an unexpected error. You can go back to the menu and start again.'}
            </p>
            {onExit ? (
              <button type="button" className="btn primary lg block" onClick={onExit}>
                {backLabel ?? 'Back to menu'}
              </button>
            ) : null}
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
