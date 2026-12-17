import { useEffect, useState } from 'react';
import { Alert, Button, Modal, Spinner } from 'react-bootstrap';
import { STARTING_CAPITAL, formatMoney } from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { pluralRu } from '../formatters';
import { useToast } from '../ToastProvider';

interface NewGameModalProps {
  show: boolean;
  onHide: () => void;
  /** Вызывается после успешного сброса: приложение возвращается на «Мир». */
  onDone: () => void;
}

/** Полный сброс: очищает снимок localStorage и журнал IndexedDB. */
export function NewGameModal({ show, onHide, onDone }: NewGameModalProps) {
  const day = useGameStore((state) => state.day);
  const stores = useGameStore((state) => state.stores);
  const operations = useGameStore((state) => state.operations);
  const newGame = useGameStore((state) => state.newGame);
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!show) return;
    setBusy(false);
    setError(null);
  }, [show]);

  const totalCash = stores.reduce((sum, store) => sum + store.cash, 0);
  const operationsLabel = `${operations.length} ${pluralRu(
    operations.length,
    'операция',
    'операции',
    'операций',
  )}`;

  const reset = async () => {
    setBusy(true);
    setError(null);
    const res = await newGame();
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    onHide();
    onDone();
    notify({
      variant: 'success',
      title: 'Новая игра',
      body: 'Снимок и журнал очищены. Начинаем с ларька, стартового капитала и первого дня.',
    });
  };

  return (
    <Modal show={show} onHide={busy ? () => undefined : onHide} centered>
      <Modal.Header closeButton={!busy}>
        <Modal.Title>🔄 Новая игра</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Alert variant="danger" className="py-2 small">
          <div className="fw-semibold mb-1">Действие необратимо</div>
          Будут удалены снимок в localStorage и весь журнал операций в IndexedDB. Вернуть старую
          игру не получится.
        </Alert>

        <div className="d-grid gap-2 small">
          <div className="d-flex justify-content-between border-bottom py-1">
            <span className="text-secondary">Текущий день</span>
            <span className="fw-semibold">{day}</span>
          </div>
          <div className="d-flex justify-content-between border-bottom py-1">
            <span className="text-secondary">Магазинов в сети</span>
            <span className="fw-semibold">{stores.length}</span>
          </div>
          <div className="d-flex justify-content-between border-bottom py-1">
            <span className="text-secondary">Операций в журнале</span>
            <span className="fw-semibold">{operationsLabel}</span>
          </div>
          <div className="d-flex justify-content-between py-1">
            <span className="text-secondary">Денег в кассах</span>
            <span className="fw-semibold">{formatMoney(totalCash)}</span>
          </div>
        </div>

        <div className="small text-secondary mt-3">
          Новая игра начнётся с ларька, стартового капитала {formatMoney(STARTING_CAPITAL)} и пустого
          журнала. Сброс адаптации доступен отдельно на вкладке «Адаптация».
        </div>

        {error ? (
          <Alert variant="danger" className="py-2 mt-3 mb-0 small">
            {error}
          </Alert>
        ) : null}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onHide} disabled={busy}>
          Отмена
        </Button>
        <Button variant="danger" onClick={() => void reset()} disabled={busy}>
          {busy ? (
            <>
              <Spinner animation="border" size="sm" className="me-2" />
              Сбрасываем…
            </>
          ) : (
            'Да, начать заново'
          )}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
