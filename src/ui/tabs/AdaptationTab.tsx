import { Fragment, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Modal,
  ProgressBar,
  Row,
  Spinner,
  Table,
} from 'react-bootstrap';
import {
  INITIAL_COEFFICIENT,
  PRIMARY_STORE_ID,
  STAGES,
  getAvailableProducts,
  type AdaptationDayRecord,
} from '../../domain';
import { useGameStore } from '../../store/gameStore';
import {
  buildAdaptationRows,
  coefficientDirection,
  formatCoefficient,
  formatCoefficientDelta,
  summarizeAdaptation,
} from '../adaptation';
import { pluralRu } from '../formatters';
import { useToast } from '../ToastProvider';

function formatParams(
  alpha: number,
  windowDays: number,
  min: number,
  max: number,
): { alpha: string; window: string; bounds: string } {
  return {
    alpha: formatCoefficient(alpha),
    window: `${windowDays} ${pluralRu(windowDays, 'день', 'дня', 'дней')}`,
    bounds: `${formatCoefficient(min)} … ${formatCoefficient(max)}`,
  };
}

function historyRows(history: readonly AdaptationDayRecord[]): AdaptationDayRecord[] {
  return [...history].reverse();
}

/** Вкладка «Адаптация»: параметры, коэффициенты и данные, которые на них повлияли. */
export function AdaptationTab() {
  const store = useGameStore(
    (state) => state.stores.find((item) => item.id === PRIMARY_STORE_ID) ?? state.stores[0],
  );
  const adaptation = useGameStore((state) => state.adaptation);
  const resetAdaptation = useGameStore((state) => state.resetAdaptation);
  const notify = useToast();

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const products = useMemo(
    () => (store ? getAvailableProducts(store.stage) : []),
    [store],
  );
  const rows = useMemo(
    () => buildAdaptationRows(adaptation, products),
    [adaptation, products],
  );
  const summary = useMemo(() => summarizeAdaptation(rows), [rows]);

  if (!store) return null;

  const stage = STAGES[store.stage];
  const current = formatParams(
    adaptation.params.alpha,
    adaptation.params.windowDays,
    adaptation.params.min,
    adaptation.params.max,
  );
  const initial = formatParams(
    adaptation.initialParams.alpha,
    adaptation.initialParams.windowDays,
    adaptation.initialParams.min,
    adaptation.initialParams.max,
  );
  const hasData = summary.withData > 0;
  const lastUpdated = adaptation.lastUpdatedDay;

  const toggleHistory = (productId: string) => {
    setExpandedId((currentId) => (currentId === productId ? null : productId));
  };

  const handleReset = async () => {
    setBusy(true);
    const res = await resetAdaptation();
    setBusy(false);
    if (res.ok) {
      setConfirmOpen(false);
      setExpandedId(null);
      notify({ variant: 'success', title: 'Адаптация сброшена', body: res.message });
      return;
    }
    notify({ variant: 'danger', title: 'Не удалось сбросить адаптацию', body: res.message });
  };

  return (
    <div className="d-grid gap-3">
      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
            <div>
              <h2 className="h4 mb-1">Адаптация спроса</h2>
              <div className="text-secondary small" style={{ maxWidth: 760 }}>
                Спрос на товар = базовый спрос × коэффициент адаптации. Коэффициент — это
                экспоненциальное среднее отношения «фактический спрос / базовый спрос» за последние
                дни. Он влияет только на будущие дни и никогда не меняет уже проведённые операции.
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <Badge bg="dark">α = {current.alpha}</Badge>
              <Badge bg="secondary">окно {current.window}</Badge>
              <Badge bg="info">границы {current.bounds}</Badge>
              <Button
                variant="outline-danger"
                onClick={() => setConfirmOpen(true)}
                disabled={!hasData || busy}
                title={hasData ? undefined : 'Пока нет наблюдений — сбрасывать нечего'}
              >
                ♻️ Сбросить адаптацию
              </Button>
            </div>
          </div>

          <Row className="g-2 mt-3">
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Товаров с данными</div>
                  <div className="fw-semibold">
                    {summary.withData} из {summary.total}
                  </div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Коэффициент вырос / снизился</div>
                  <div className="fw-semibold">
                    <span className="text-success">{summary.raised}</span>
                    {' / '}
                    <span className="text-danger">{summary.lowered}</span>
                  </div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">За окно: продано / упущено</div>
                  <div className="fw-semibold">
                    {summary.windowSold} /{' '}
                    <span className={summary.windowMissed > 0 ? 'text-danger' : ''}>
                      {summary.windowMissed}
                    </span>{' '}
                    шт.
                  </div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Последнее обновление</div>
                  <div className="fw-semibold">
                    {lastUpdated > 0 ? `день ${lastUpdated}` : 'ещё не было'}
                  </div>
                </Card.Body>
              </Card>
            </Col>
          </Row>

          {!hasData ? (
            <Alert variant="info" className="py-2 mt-3 mb-0">
              <div className="fw-semibold">Наблюдений пока нет</div>
              <div className="small">
                Все коэффициенты равны {formatCoefficient(INITIAL_COEFFICIENT)} и не меняют спрос.
                Завершите день или запустите симуляцию: продажи и упущенные продажи обновят
                коэффициенты по формуле.
              </div>
            </Alert>
          ) : (
            <div className="small text-secondary mt-3">
              «За окно» — суммы по последним {adaptation.params.windowDays}{' '}
              {pluralRu(adaptation.params.windowDays, 'дню', 'дням', 'дням')} истории. Разверните
              товар, чтобы увидеть каждый день: продажи, упущенные продажи, отношение к базовому
              спросу и EMA.
            </div>
          )}
        </Card.Body>
      </Card>

      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
            <div>
              <h3 className="h5 mb-1">Текущие коэффициенты</h3>
              <div className="text-secondary small">
                {stage.emoji} {stage.title}: доступно {products.length} товаров. Адаптация общая для
                всех магазинов сети.
              </div>
            </div>
            <Badge bg={hasData ? 'success' : 'secondary'}>
              {hasData ? `обновлено в день ${lastUpdated}` : 'начальные значения'}
            </Badge>
          </div>

          <Table responsive hover size="sm" className="align-middle mb-0">
            <thead>
              <tr>
                <th>Товар</th>
                <th className="text-end text-nowrap">Базовый спрос</th>
                <th style={{ minWidth: 160 }}>Коэффициент</th>
                <th className="text-nowrap">Было → стало</th>
                <th className="text-end text-nowrap">За окно<br /><span className="fw-normal small">прод. / упущ.</span></th>
                <th className="text-end text-nowrap">Последний день<br /><span className="fw-normal small">прод. / упущ.</span></th>
                <th className="text-end text-nowrap">Всего<br /><span className="fw-normal small">прод. / упущ.</span></th>
                <th aria-label="История" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const direction = coefficientDirection(row);
                const variant =
                  direction === 'up' ? 'success' : direction === 'down' ? 'warning' : 'secondary';
                const barNow =
                  adaptation.params.max > 0
                    ? Math.min(100, Math.max(0, (row.coefficient / adaptation.params.max) * 100))
                    : 50;
                const expanded = expandedId === row.product.id;
                return (
                  <Fragment key={row.product.id}>
                    <tr>
                      <td>
                        <div className="fw-semibold text-nowrap">
                          <span aria-hidden="true">{row.product.emoji}</span> {row.product.name}
                        </div>
                        <div className="small text-secondary">{row.product.category}</div>
                      </td>
                      <td className="text-end text-nowrap">{row.product.baseDemandPerDay} шт.</td>
                      <td>
                        <ProgressBar
                          now={barNow}
                          variant={variant}
                          label={formatCoefficient(row.coefficient)}
                          className="adaptation-bar"
                          aria-label={`Коэффициент ${row.product.name}`}
                        />
                      </td>
                      <td className="text-nowrap">
                        <span className="text-secondary">
                          {formatCoefficient(row.initialCoefficient)} →{' '}
                        </span>
                        <span className="fw-semibold">
                          {formatCoefficient(row.coefficient)}
                        </span>
                        <Badge
                          bg={direction === 'up' ? 'success' : direction === 'down' ? 'danger' : 'secondary'}
                          className="ms-2"
                        >
                          {formatCoefficientDelta(row.delta)}
                        </Badge>
                      </td>
                      <td className="text-end text-nowrap">
                        {row.hasData ? (
                          <>
                            <div>
                              <span className="text-success">{row.windowSold}</span>
                              {' / '}
                              <span className={row.windowMissed > 0 ? 'text-danger' : ''}>
                                {row.windowMissed}
                              </span>
                            </div>
                            <div className="small text-secondary">
                              {row.windowDays}{' '}
                              {pluralRu(row.windowDays, 'день', 'дня', 'дней')}
                            </div>
                          </>
                        ) : (
                          <span className="text-secondary">—</span>
                        )}
                      </td>
                      <td className="text-end text-nowrap">
                        {row.hasData ? (
                          <>
                            <div>
                              <span className="text-success">{row.lastSold}</span>
                              {' / '}
                              <span className={row.lastMissed > 0 ? 'text-danger' : ''}>
                                {row.lastMissed}
                              </span>
                            </div>
                            <div className="small text-secondary">день {row.lastUpdatedDay}</div>
                          </>
                        ) : (
                          <span className="text-secondary">—</span>
                        )}
                      </td>
                      <td className="text-end text-nowrap small">
                        {row.hasData ? (
                          <>
                            <div>
                              {row.state.totalSold} / {row.state.totalMissed}
                            </div>
                            <div className="text-secondary">продано / упущено</div>
                          </>
                        ) : (
                          <span className="text-secondary">—</span>
                        )}
                      </td>
                      <td className="text-end">
                        <Button
                          size="sm"
                          variant={expanded ? 'secondary' : 'outline-secondary'}
                          onClick={() => toggleHistory(row.product.id)}
                          aria-expanded={expanded}
                          aria-label={`История ${row.product.name}`}
                        >
                          {expanded ? 'Свернуть' : 'История'}
                        </Button>
                      </td>
                    </tr>
                    {expanded ? (
                      <tr className="table-light">
                        <td colSpan={8}>
                          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                            <div className="fw-semibold">
                              История «{row.product.name}» — последние{' '}
                              {adaptation.params.windowDays}{' '}
                              {pluralRu(adaptation.params.windowDays, 'день', 'дня', 'дней')}
                            </div>
                            <div className="small text-secondary" style={{ maxWidth: 620 }}>
                              отношение = (продано + упущено) / базовый спрос (
                              {row.product.baseDemandPerDay}); EMA = α × отношение + (1 − α) ×
                              прошлое EMA; коэффициент ограничен границами.
                            </div>
                          </div>
                          {row.state.history.length === 0 ? (
                            <div className="small text-secondary">
                              Наблюдений пока нет: завершите день, чтобы увидеть историю.
                            </div>
                          ) : (
                            <Table responsive size="sm" bordered className="mb-0 bg-white align-middle">
                              <thead>
                                <tr>
                                  <th>День</th>
                                  <th className="text-end">Продано</th>
                                  <th className="text-end">Упущено</th>
                                  <th className="text-end">Спрос / база</th>
                                  <th className="text-end">EMA</th>
                                  <th className="text-end">Коэффициент</th>
                                </tr>
                              </thead>
                              <tbody>
                                {historyRows(row.state.history).map((record) => (
                                  <tr key={record.day}>
                                    <td>{record.day}</td>
                                    <td className="text-end text-success">{record.sold}</td>
                                    <td
                                      className={`text-end ${
                                        record.missed > 0 ? 'text-danger' : 'text-secondary'
                                      }`}
                                    >
                                      {record.missed}
                                    </td>
                                    <td className="text-end">{formatCoefficient(record.ratio)}</td>
                                    <td className="text-end">{formatCoefficient(record.ema)}</td>
                                    <td className="text-end fw-semibold">
                                      {formatCoefficient(record.coefficient)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </Table>
                          )}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
        </Card.Body>
      </Card>

      <Card className="shadow-sm">
        <Card.Body>
          <h3 className="h6 mb-2">Параметры адаптации</h3>
          <Table responsive size="sm" bordered className="mb-2" style={{ maxWidth: 560 }}>
            <thead>
              <tr>
                <th>Параметр</th>
                <th>Стартовое</th>
                <th>Текущее</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>α — скорость сглаживания</td>
                <td>{initial.alpha}</td>
                <td>{current.alpha}</td>
              </tr>
              <tr>
                <td>Окно истории</td>
                <td>{initial.window}</td>
                <td>{current.window}</td>
              </tr>
              <tr>
                <td>Границы коэффициента</td>
                <td>{initial.bounds}</td>
                <td>{current.bounds}</td>
              </tr>
              <tr>
                <td>Начальный коэффициент</td>
                <td>{formatCoefficient(INITIAL_COEFFICIENT)}</td>
                <td>{formatCoefficient(INITIAL_COEFFICIENT)}</td>
              </tr>
            </tbody>
          </Table>
          <div className="small text-secondary">
            Параметры и коэффициенты хранятся в снимке игры. «Сбросить адаптацию» возвращает их к
            стартовым значениям, не трогая журнал, деньги, остатки и правила автоматизации.
          </div>
        </Card.Body>
      </Card>

      <Modal
        show={confirmOpen}
        onHide={busy ? () => undefined : () => setConfirmOpen(false)}
        centered
      >
        <Modal.Header closeButton={!busy}>
          <Modal.Title>Сбросить адаптацию?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div>
            Коэффициенты всех товаров вернутся к {formatCoefficient(INITIAL_COEFFICIENT)}, история
            наблюдений будет очищена. Журнал операций, деньги, остатки, цены и правила
            автоматизации останутся без изменений.
          </div>
          <Alert variant="warning" className="py-2 mt-3 mb-0 small">
            После сброса спрос снова будет базовым, пока не накопятся новые наблюдения. Прошлые
            операции не изменятся.
          </Alert>
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="outline-secondary"
            onClick={() => setConfirmOpen(false)}
            disabled={busy}
          >
            Отмена
          </Button>
          <Button variant="danger" onClick={() => void handleReset()} disabled={busy}>
            {busy ? (
              <>
                <Spinner animation="border" size="sm" className="me-2" />
                Сбрасываем…
              </>
            ) : (
              'Сбросить адаптацию'
            )}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
