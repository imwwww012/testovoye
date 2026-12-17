import { useEffect, useState } from 'react';
import { Alert, Button, Form, InputGroup, Modal, Spinner } from 'react-bootstrap';
import { formatMoney } from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { kopecksToInput } from '../formatters';
import { buildWithdrawPresets, parseWithdrawAmount } from '../withdraw';
import { useToast } from '../ToastProvider';

interface WithdrawModalProps {
  show: boolean;
  onHide: () => void;
  storeId: string;
}

/** Изъятие денег из кассы магазина в карман игрока. */
export function WithdrawModal({ show, onHide, storeId }: WithdrawModalProps) {
  const store = useGameStore((state) => state.stores.find((item) => item.id === storeId));
  const withdrawn = useGameStore((state) => state.player.cashWithdrawn);
  const withdraw = useGameStore((state) => state.withdraw);
  const notify = useToast();

  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!show) return;
    setAmount('');
    setBusy(false);
    setServerError(null);
  }, [show]);

  const cash = store?.cash ?? 0;
  const parsed = parseWithdrawAmount(amount, cash);
  const inputError = amount.trim() !== '' ? parsed.error : null;
  const presets = buildWithdrawPresets(cash);

  const submit = async () => {
    if (parsed.amount === null) return;
    setBusy(true);
    setServerError(null);
    const res = await withdraw({ storeId, amount: parsed.amount });
    setBusy(false);
    if (!res.ok) {
      setServerError(res.message);
      return;
    }
    onHide();
    notify({
      variant: 'success',
      title: 'Деньги забраны',
      body: `${formatMoney(res.data?.amount ?? parsed.amount)} переведено игроку. В кассе осталось ${formatMoney(res.data?.cashAfter ?? 0)}.`,
    });
  };

  return (
    <Modal show={show} onHide={busy ? () => undefined : onHide} centered>
      <Modal.Header closeButton={!busy}>
        <Modal.Title>💸 Забрать деньги</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="d-flex justify-content-between small border-bottom pb-2 mb-3">
          <span className="text-secondary">В кассе магазина</span>
          <span className="fw-semibold">{formatMoney(cash)}</span>
        </div>

        <Form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Form.Group controlId="withdraw-amount">
            <Form.Label>Сумма изъятия</Form.Label>
            <InputGroup hasValidation>
              <Form.Control
                autoFocus
                inputMode="decimal"
                placeholder="1500,00"
                value={amount}
                isInvalid={inputError !== null}
                disabled={busy || cash <= 0}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setServerError(null);
                }}
              />
              <InputGroup.Text>₽</InputGroup.Text>
            </InputGroup>
            {inputError ? (
              <div className="text-danger small mt-1" role="alert">
                {inputError}
              </div>
            ) : null}
            <Form.Text>
              Не больше денег в кассе. Изъятие не входит в выручку и расходы и не меняет прибыль
              периода.
            </Form.Text>
          </Form.Group>

          {presets.length > 0 ? (
            <div className="d-flex flex-wrap gap-2 mt-2">
              {presets.map((preset) => (
                <Button
                  key={preset.key}
                  size="sm"
                  variant="outline-secondary"
                  disabled={busy}
                  onClick={() => setAmount(kopecksToInput(preset.amount))}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          ) : null}
        </Form>

        <div className="d-grid gap-2 small mt-3">
          <div className="d-flex justify-content-between border-bottom py-1">
            <span className="text-secondary">Останется в кассе</span>
            <span className={`fw-semibold ${parsed.amount !== null ? '' : 'text-secondary'}`}>
              {formatMoney(cash - (parsed.amount ?? 0))}
            </span>
          </div>
          <div className="d-flex justify-content-between py-1">
            <span className="text-secondary">Всего у игрока станет</span>
            <span className="fw-semibold">{formatMoney(withdrawn + (parsed.amount ?? 0))}</span>
          </div>
        </div>

        {serverError ? (
          <Alert variant="danger" className="py-2 mt-3 mb-0 small">
            {serverError}
          </Alert>
        ) : null}

        {cash <= 0 ? (
          <Alert variant="warning" className="py-2 mt-3 mb-0 small">
            В кассе нет денег: сначала продайте товар или завершите день.
          </Alert>
        ) : null}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onHide} disabled={busy}>
          Отмена
        </Button>
        <Button
          variant="warning"
          onClick={() => void submit()}
          disabled={busy || parsed.amount === null}
        >
          {busy ? (
            <>
              <Spinner animation="border" size="sm" className="me-2" />
              Забираем…
            </>
          ) : (
            `Забрать ${parsed.amount !== null ? formatMoney(parsed.amount) : 'деньги'}`
          )}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
