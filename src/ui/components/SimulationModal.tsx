import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Form,
  Modal,
  ProgressBar,
  Row,
  Spinner,
  Table,
} from 'react-bootstrap';
import { formatMoney } from '../../domain';
import type { SimulationSummary } from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { useToast } from '../ToastProvider';

interface SimulationModalProps {
  show: boolean;
  onHide: () => void;
}

const PRESETS = [7, 30, 90];

/** Симуляция нескольких дней подряд с прогрессом и итогами. */
export function SimulationModal({ show, onHide }: SimulationModalProps) {
  const simulateDays = useGameStore((state) => state.simulateDays);
  const simulation = useGameStore((state) => state.persistence.simulation);
  const warning = useGameStore((state) => state.persistence.warning);
  const notify = useToast();

  const [days, setDays] = useState('7');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SimulationSummary | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!show) return;
    setBusy(false);
    setResult(null);
    setError(null);
    setElapsedMs(0);
  }, [show]);

  const daysValue = Number(days || '0');
  const validDays = Number.isInteger(daysValue) && daysValue >= 1 && daysValue <= 90;
  const active = busy || Boolean(simulation?.active);

  const progress = simulation?.active
    ? simulation
    : busy
      ? { active: true, totalDays: daysValue, completedDays: 0, operationsCreated: 0 }
      : null;
  const percent = progress
    ? Math.min(
        100,
        Math.max(0, Math.round((progress.completedDays / Math.max(1, progress.totalDays)) * 100)),
      )
    : result
      ? 100
      : 0;

  const close = () => {
    if (active) return;
    onHide();
  };

  const run = async () => {
    if (!validDays) {
      setError('Число дней должно быть целым от 1 до 90.');
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setElapsedMs(0);
    const startedAt = Date.now();
    const res = await simulateDays(daysValue);
    setBusy(false);
    if (res.ok && res.data) {
      setResult(res.data);
      setElapsedMs(Date.now() - startedAt);
      notify({
        variant: 'success',
        title: `Симуляция ${daysValue} дн. завершена`,
        body: res.message,
      });
      return;
    }
    setError(res.message);
    notify({ variant: 'danger', title: 'Симуляция не запущена', body: res.message });
  };

  return (
    <Modal
      show={show}
      onHide={close}
      centered
      backdrop={active ? 'static' : true}
      keyboard={!active}
      size="lg"
    >
      <Modal.Header closeButton={!active}>
        <Modal.Title>⏩ Симуляция дней</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="text-secondary small mb-3">
          Симуляция прогоняет обычные игровые дни через те же правила: покупатели, автоматизация,
          расходы и адаптация. Все созданные операции получают происхождение «симуляция» и
          записываются в журнал.
        </div>

        <Row className="g-2 align-items-end">
          <Col xs={7} sm={5}>
            <Form.Group controlId="simulation-days">
              <Form.Label>Сколько дней</Form.Label>
              <Form.Control
                type="number"
                min={1}
                max={90}
                step={1}
                inputMode="numeric"
                value={days}
                disabled={active}
                isInvalid={!validDays && days !== ''}
                onChange={(event) =>
                  setDays(event.target.value.replace(/[^\d]/g, '').slice(0, 2))
                }
              />
            </Form.Group>
          </Col>
          <Col xs={5} sm={7}>
            <div className="d-flex flex-wrap gap-2">
              {PRESETS.map((preset) => (
                <Button
                  key={preset}
                  size="sm"
                  variant={daysValue === preset ? 'primary' : 'outline-secondary'}
                  disabled={active}
                  onClick={() => {
                    setDays(String(preset));
                    setError(null);
                  }}
                >
                  {preset} дней
                </Button>
              ))}
            </div>
          </Col>
        </Row>

        {progress ? (
          <div className="mt-4">
            <div className="d-flex justify-content-between small mb-1">
              <span className="fw-semibold">
                {busy && !simulation?.active ? 'Запускаем симуляцию…' : 'Идёт симуляция…'}
              </span>
              <span>{percent}%</span>
            </div>
            <ProgressBar
              now={percent}
              animated
              striped
              variant="success"
              label={`${percent}%`}
            />
            <div className="d-flex flex-wrap justify-content-between small text-secondary mt-1">
              <span>
                День {Math.min(progress.completedDays, progress.totalDays)} из{' '}
                {progress.totalDays}
              </span>
              <span>Создано операций: {progress.operationsCreated}</span>
            </div>
            {busy && !simulation?.active ? (
              <div className="small text-secondary mt-2">
                <Spinner animation="border" size="sm" className="me-2" />
                Подготавливаем первый день…
              </div>
            ) : null}
          </div>
        ) : null}

        {result ? (
          <div className="mt-4">
            <Alert variant="success" className="py-2">
              Готово: {result.days} дн. за {Math.max(1, Math.round(elapsedMs))} мс, создано{' '}
              {result.operationsCreated} операций.
            </Alert>
            <Table responsive size="sm" bordered className="mb-0 align-middle">
              <tbody>
                <tr>
                  <th className="bg-light">Продано</th>
                  <td className="text-end">
                    {result.unitsSold} шт. · {formatMoney(result.revenue)}
                  </td>
                  <th className="bg-light">Упущено</th>
                  <td className="text-end">{result.missedUnits} шт.</td>
                </tr>
                <tr>
                  <th className="bg-light">Расходы</th>
                  <td className="text-end">{formatMoney(result.expenseTotal)}</td>
                  <th className="bg-light">Автозакупки</th>
                  <td className="text-end">
                    {result.autoPurchases}
                    {result.autoRejected > 0 ? `, отказов ${result.autoRejected}` : ''}
                  </td>
                </tr>
                <tr>
                  <th className="bg-light">Операций</th>
                  <td className="text-end">{result.operationsCreated}</td>
                  <th className="bg-light">Дней</th>
                  <td className="text-end">{result.days}</td>
                </tr>
              </tbody>
            </Table>
            <div className="small text-secondary mt-2">
              Подробности доступны во вкладках «Операции» и «Отчёт и сверка». Срабатывания правил
              видны в ленте на вкладке «Автоматизация».
            </div>
          </div>
        ) : null}

        {error ? (
          <Alert variant="danger" className="py-2 mt-3 mb-0">
            {error}
          </Alert>
        ) : null}

        {warning && !active ? (
          <Alert variant="warning" className="py-2 mt-3 mb-0">
            {warning}
          </Alert>
        ) : null}
      </Modal.Body>
      <Modal.Footer>
        {active ? (
          <Button variant="success" disabled>
            <Spinner animation="border" size="sm" className="me-2" />
            Симуляция идёт…
          </Button>
        ) : result ? (
          <>
            <Button variant="outline-success" onClick={() => void run()}>
              Повторить
            </Button>
            <Button variant="primary" onClick={close}>
              Закрыть
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline-secondary" onClick={close}>
              Отмена
            </Button>
            <Button
              variant="success"
              onClick={() => void run()}
              disabled={!validDays}
            >
              Запустить симуляцию
            </Button>
          </>
        )}
      </Modal.Footer>
    </Modal>
  );
}
