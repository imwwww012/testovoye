import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Alert, Button, Container } from 'react-bootstrap';
import { useGameStore } from '../../store/gameStore';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string;
  resetting: boolean;
  resetError: string | null;
}

/** Ловит ошибки рендера и предлагает перезагрузку или полный сброс игры. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    error: null,
    componentStack: '',
    resetting: false,
    resetError: null,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Ошибка интерфейса:', error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? '' });
  }

  private reload = (): void => {
    window.location.reload();
  };

  private resetGame = async (): Promise<void> => {
    const confirmed = window.confirm(
      'Сбросить игру полностью? Снимок в localStorage и журнал операций в IndexedDB будут удалены.',
    );
    if (!confirmed) return;
    this.setState({ resetting: true, resetError: null });
    try {
      const res = await useGameStore.getState().newGame();
      if (!res.ok) {
        this.setState({ resetting: false, resetError: res.message });
        return;
      }
      this.reload();
    } catch (error) {
      this.setState({
        resetting: false,
        resetError: error instanceof Error ? error.message : String(error),
      });
    }
  };

  override render(): ReactNode {
    const { error, componentStack, resetting, resetError } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="min-vh-100 bg-light d-flex align-items-center py-4">
        <Container fluid="md">
          <Alert variant="danger" className="shadow-sm mb-0">
            <Alert.Heading className="h4">Что-то пошло не так</Alert.Heading>
            <p className="mb-2">
              Интерфейс столкнулся с ошибкой. Сохранённый снимок и журнал при этом не удалены.
              Попробуйте перезагрузить страницу, а если ошибка повторяется — начните новую игру.
            </p>
            <pre className="small bg-white border rounded p-2 mb-3" style={{ whiteSpace: 'pre-wrap' }}>
              {error.message || error.name}
            </pre>

            {resetError ? (
              <Alert variant="warning" className="py-2 small">
                Не удалось выполнить сброс: {resetError}
              </Alert>
            ) : null}

            <div className="d-flex flex-wrap gap-2">
              <Button variant="danger" onClick={this.reload}>
                Перезагрузить
              </Button>
              <Button
                variant="outline-danger"
                onClick={() => void this.resetGame()}
                disabled={resetting}
              >
                {resetting ? 'Сбрасываем…' : 'Сбросить игру'}
              </Button>
            </div>

            {componentStack ? (
              <details className="mt-3 small">
                <summary>Технические детали</summary>
                <pre className="mt-2 mb-0" style={{ whiteSpace: 'pre-wrap' }}>
                  {componentStack}
                </pre>
              </details>
            ) : null}
          </Alert>
        </Container>
      </div>
    );
  }
}
