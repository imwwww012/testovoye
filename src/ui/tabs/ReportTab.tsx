import { useMemo, useState } from 'react';
import { Alert, Badge, Button, Card, Col, Form, Row, Table } from 'react-bootstrap';
import {
  EXPENSE_KINDS,
  computeReport,
  formatMoney,
  reconcile,
  type ReconcileIssue,
  type ReconcileStoreState,
} from '../../domain';
import { toDomainState, useGameStore } from '../../store/gameStore';
import { parseDayInput } from '../formatters';
import { EXPENSE_KIND_LABELS, ISSUE_KIND_LABELS, type BadgeVariant } from '../labels';

interface AmountRowProps {
  label: string;
  value: string;
  hint?: string;
  strong?: boolean;
  valueClass?: string;
}

function AmountRow({ label, value, hint, strong, valueClass }: AmountRowProps) {
  return (
    <div
      className={`d-flex justify-content-between align-items-baseline gap-3 py-1${
        strong ? ' border-top fw-semibold' : ''
      }`}
    >
      <span>
        {label}
        {hint ? <span className="d-block small text-secondary fw-normal">{hint}</span> : null}
      </span>
      <span className={`text-nowrap ${valueClass ?? ''}`}>{value}</span>
    </div>
  );
}

interface CompareRowProps {
  label: string;
  expected: string;
  actual: string;
  ok: boolean;
}

function CompareRow({ label, expected, actual, ok }: CompareRowProps) {
  return (
    <tr className={ok ? undefined : 'table-warning'}>
      <td>{label}</td>
      <td className="text-end text-nowrap">{expected}</td>
      <td className="text-end text-nowrap">{actual}</td>
      <td className="text-end" aria-label={ok ? 'совпадает' : 'расхождение'}>
        {ok ? '✔' : '✘'}
      </td>
    </tr>
  );
}

function storeInventoryValue(store?: ReconcileStoreState): number {
  if (!store) return 0;
  return Object.values(store.inventory).reduce(
    (sum, item) => sum + item.qty * item.avgCost,
    0,
  );
}

/** Человекочитаемое значение для детали расхождения: деньги, штуки или номер операции. */
function formatIssueValue(kind: ReconcileIssue['kind'], value?: number): string {
  if (value === undefined) return '—';
  if (kind === 'stock') return `${value} шт.`;
  if (kind === 'journal') return `#${value}`;
  return formatMoney(value);
}

/** Вкладка «Отчёт и сверка»: итоги за период по журналу и проверка согласованности снимка. */
export function ReportTab() {
  const operations = useGameStore((state) => state.operations);
  const stores = useGameStore((state) => state.stores);
  const player = useGameStore((state) => state.player);
  const lastSeq = useGameStore((state) => state.lastSeq);
  const day = useGameStore((state) => state.day);

  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [storeId, setStoreId] = useState<string>('all');
  const [refreshKey, setRefreshKey] = useState(0);

  const from = parseDayInput(fromDay);
  const to = parseDayInput(toDay);
  const fromInvalid = fromDay.trim() !== '' && from === null;
  const toInvalid = toDay.trim() !== '' && to === null;
  const periodError =
    fromInvalid || toInvalid
      ? 'Дни должны быть целыми неотрицательными числами.'
      : from !== null && to !== null && from > to
        ? 'День «от» не может быть больше дня «до».'
        : null;

  const storeFilter = storeId === 'all' ? undefined : storeId;

  const report = useMemo(
    () =>
      computeReport(operations, {
        fromDay: from ?? undefined,
        toDay: to ?? undefined,
        storeId: storeFilter,
      }),
    [operations, from, to, storeFilter],
  );

  const reconciliation = useMemo(
    () => reconcile(toDomainState(useGameStore.getState())),
    // refreshKey — принудительный пересчёт по кнопке.
    [operations, stores, player, lastSeq, refreshKey],
  );

  const storeNames = useMemo(
    () => new Map(stores.map((store) => [store.id, store.name])),
    [stores],
  );
  const storeName = (id?: string) => (id ? storeNames.get(id) ?? id : '—');

  const scopeStores =
    storeFilter === undefined ? stores : stores.filter((store) => store.id === storeFilter);
  const totalCash = scopeStores.reduce((sum, store) => sum + store.cash, 0);
  const inventoryValue = scopeStores.reduce(
    (sum, store) =>
      sum +
      Object.values(store.inventory).reduce(
        (value, item) => value + item.qty * item.avgCost,
        0,
      ),
    0,
  );
  const totalWealth = totalCash + inventoryValue + player.cashWithdrawn;

  const reconciliationStores = useMemo(() => {
    const ids = new Set<string>([
      ...reconciliation.expected.stores.map((store) => store.id),
      ...reconciliation.actual.stores.map((store) => store.id),
    ]);
    return [...ids].sort().map((id) => ({
      id,
      expected: reconciliation.expected.stores.find((store) => store.id === id),
      actual: reconciliation.actual.stores.find((store) => store.id === id),
    }));
  }, [reconciliation]);

  const resultClass =
    report.result > 0 ? 'text-success' : report.result < 0 ? 'text-danger' : '';
  const cashProfitClass =
    report.cashProfit > 0 ? 'text-success' : report.cashProfit < 0 ? 'text-danger' : '';
  const reconcileBadge: BadgeVariant = reconciliation.ok ? 'success' : 'danger';

  const lastCompletedDay = Math.max(0, day - 1);
  const applyAllTime = () => {
    setFromDay('');
    setToDay('');
  };
  const applyLastDays = (count: number) => {
    setFromDay(String(Math.max(0, lastCompletedDay - count + 1)));
    setToDay(String(lastCompletedDay));
  };

  const periodDays =
    from !== null && to !== null && from <= to ? to - from + 1 : operations.length > 0 ? null : 0;

  return (
    <div className="d-grid gap-3">
      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
            <div>
              <h2 className="h4 mb-1">Отчёт и сверка</h2>
              <div className="text-secondary small">
                Итоги считаются по журналу операций. Сверка заново проигрывает журнал и сравнивает
                результат со снимком состояния.
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <Badge bg="dark">Операций в журнале: {operations.length}</Badge>
              {periodDays !== null ? (
                <Badge bg="secondary">
                  Дней в периоде: {periodDays}
                </Badge>
              ) : null}
            </div>
          </div>

          <Row className="g-2 align-items-end">
            <Col xs={6} md={3} lg={2}>
              <Form.Label htmlFor="report-from" className="small text-secondary">
                День от
              </Form.Label>
              <Form.Control
                id="report-from"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                placeholder="без ограничения"
                value={fromDay}
                isInvalid={fromInvalid}
                onChange={(event) => setFromDay(event.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              />
            </Col>
            <Col xs={6} md={3} lg={2}>
              <Form.Label htmlFor="report-to" className="small text-secondary">
                День до
              </Form.Label>
              <Form.Control
                id="report-to"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                placeholder="без ограничения"
                value={toDay}
                isInvalid={toInvalid}
                onChange={(event) => setToDay(event.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              />
            </Col>
            <Col xs={12} md={3} lg={3}>
              <Form.Label htmlFor="report-store" className="small text-secondary">
                Магазин
              </Form.Label>
              <Form.Select
                id="report-store"
                value={storeId}
                onChange={(event) => setStoreId(event.target.value)}
              >
                <option value="all">Все магазины</option>
                {stores.map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.name}
                  </option>
                ))}
              </Form.Select>
            </Col>
            <Col xs={12} md={3} lg={5}>
              <div className="d-flex flex-wrap gap-2">
                <Button size="sm" variant="outline-secondary" onClick={applyAllTime}>
                  Всё время
                </Button>
                <Button size="sm" variant="outline-secondary" onClick={() => applyLastDays(7)}>
                  Последние 7 дней
                </Button>
                <Button size="sm" variant="outline-secondary" onClick={() => applyLastDays(30)}>
                  Последние 30 дней
                </Button>
                <Button size="sm" variant="outline-secondary" onClick={() => applyLastDays(1)}>
                  Последний день
                </Button>
              </div>
            </Col>
          </Row>

          {periodError ? (
            <Alert variant="warning" className="py-2 mt-3 mb-0">
              {periodError} Показаны итоги без соответствующих ограничений периода.
            </Alert>
          ) : null}
        </Card.Body>
      </Card>

      {operations.length === 0 ? (
        <Alert variant="info" className="py-2 mb-0 small">
          Журнал пуст: отчёт покажет нули, а сверка — совпадение стартового снимка и пустого
          журнала. Примите поставку или завершите день, чтобы появились операции.
        </Alert>
      ) : null}

      <Row className="g-3">
        <Col lg={7}>
          <Card className="shadow-sm h-100">
            <Card.Body>
              <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                <div>
                  <h3 className="h5 mb-1">Итоги за период</h3>
                  <div className="text-secondary small">
                    {storeFilter === undefined ? 'Все магазины' : storeName(storeFilter)}
                    {from !== null || to !== null
                      ? ` · дни ${from ?? '…'}–${to ?? '…'}`
                      : ' · всё время'}
                  </div>
                </div>
                <Badge bg={report.operationCount > 0 ? 'primary' : 'secondary'}>
                  {report.operationCount} операций
                </Badge>
              </div>

              <div className="border rounded p-3 bg-light mb-3">
                <AmountRow label="Выручка" value={formatMoney(report.revenue)} />
                <AmountRow
                  label="− Себестоимость проданного"
                  value={formatMoney(report.cogs)}
                  hint="средняя себестоимость на момент продажи"
                />
                <AmountRow
                  label="− Операционные расходы"
                  value={formatMoney(report.operatingExpenses)}
                  hint="аренда, зарплата, расширение, прочее (без переводов на открытие)"
                />
                <AmountRow
                  label="= Итог периода"
                  value={formatMoney(report.result)}
                  hint="выручка − себестоимость − операционные расходы"
                  strong
                  valueClass={resultClass}
                />
              </div>

              <Table responsive size="sm" bordered className="mb-0 align-middle">
                <tbody>
                  <tr>
                    <th className="bg-light">Закупки</th>
                    <td className="text-end text-nowrap">{formatMoney(report.purchases)}</td>
                    <th className="bg-light">Денежный итог</th>
                    <td className={`text-end text-nowrap ${cashProfitClass}`}>
                      {formatMoney(report.cashProfit)}
                    </td>
                  </tr>
                  <tr>
                    <th className="bg-light">Продано</th>
                    <td className="text-end text-nowrap">{report.salesUnits} шт.</td>
                    <th className="bg-light">Упущено</th>
                    <td className="text-end text-nowrap">
                      {report.missedUnits} шт.
                      {report.missedUnits > 0 ? (
                        <span className="text-danger ms-1" aria-label="есть упущенные продажи">
                          ⚠
                        </span>
                      ) : null}
                    </td>
                  </tr>
                  <tr>
                    <th className="bg-light">Изъятия за период</th>
                    <td className="text-end text-nowrap">{formatMoney(report.withdrawals)}</td>
                    <th className="bg-light">Операций</th>
                    <td className="text-end text-nowrap">{report.operationCount}</td>
                  </tr>
                </tbody>
              </Table>

              <div className="small text-secondary mt-2">
                «Денежный итог» = выручка − закупки − операционные расходы. Он отличается от итога
                периода на стоимость товара, оставшегося на складе.
              </div>
            </Card.Body>
          </Card>
        </Col>

        <Col lg={5}>
          <div className="d-grid gap-3">
            <Card className="shadow-sm">
              <Card.Body>
                <h3 className="h5 mb-2">Деньги игрока</h3>
                <div className="d-flex justify-content-between border-bottom py-1">
                  <span>Забрано игроком (всего)</span>
                  <span className="fw-semibold text-nowrap">
                    {formatMoney(player.cashWithdrawn)}
                  </span>
                </div>
                <div className="d-flex justify-content-between border-bottom py-1">
                  <span>Изъятия за выбранный период</span>
                  <span className="fw-semibold text-nowrap">{formatMoney(report.withdrawals)}</span>
                </div>
                <div className="d-flex justify-content-between border-bottom py-1">
                  <span>Деньги в магазинах</span>
                  <span className="fw-semibold text-nowrap">{formatMoney(totalCash)}</span>
                </div>
                <div className="d-flex justify-content-between border-bottom py-1">
                  <span>Склад по себестоимости</span>
                  <span className="fw-semibold text-nowrap">{formatMoney(inventoryValue)}</span>
                </div>
                <div className="d-flex justify-content-between pt-1 fw-semibold">
                  <span>Бизнес + забрано</span>
                  <span className="text-nowrap">{formatMoney(totalWealth)}</span>
                </div>
                <div className="small text-secondary mt-2">
                  Изъятия не входят в выручку и прибыль: это перевод денег игроку. При открытии
                  нового магазина деньги остаются в бизнесе и не считаются изъятием.
                </div>
              </Card.Body>
            </Card>

            <Card className="shadow-sm">
              <Card.Body>
                <h3 className="h5 mb-2">Расходы по видам</h3>
                <Table responsive size="sm" className="mb-0">
                  <tbody>
                    {EXPENSE_KINDS.map((kind) => {
                      const amount = report.expensesByKind[kind];
                      const isOpening = kind === 'opening';
                      return (
                        <tr key={kind} className={amount === 0 ? 'text-secondary' : undefined}>
                          <td>
                            {EXPENSE_KIND_LABELS[kind]}
                            {isOpening ? (
                              <span className="d-block small">
                                перевод в кассу нового магазина, не уменьшает итог периода
                              </span>
                            ) : null}
                          </td>
                          <td className="text-end text-nowrap">{formatMoney(amount)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </Card.Body>
            </Card>
          </div>
        </Col>
      </Row>

      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
            <div>
              <h3 className="h5 mb-1 d-flex align-items-center gap-2">
                Сверка журнала со снимком
                <Badge bg={reconcileBadge}>{reconciliation.ok ? '✔ сходится' : '✘ расхождение'}</Badge>
              </h3>
              <div className="text-secondary small">
                Журнал проигран с нуля от стартового капитала. Деньги, остатки, средняя
                себестоимость и изъятия сравниваются с текущим снимком.
              </div>
            </div>
            <Button
              size="sm"
              variant="outline-secondary"
              onClick={() => setRefreshKey((value) => value + 1)}
            >
              Проверить снова
            </Button>
          </div>

          {reconciliation.ok ? (
            <Alert variant="success" className="py-2">
              Проверено операций: {reconciliation.checkedOperations}. Пересчёт по журналу полностью
              совпадает со снимком: деньги, остатки, себестоимость и изъятия сходятся.
            </Alert>
          ) : (
            <Alert variant="danger" className="py-2">
              Найдено расхождений: {reconciliation.issues.length}. Это может быть следствием
              неполного или повреждённого журнала. Ниже — детали.
            </Alert>
          )}

          <Table responsive size="sm" bordered className="align-middle">
            <thead>
              <tr>
                <th>Показатель</th>
                <th className="text-end">Пересчёт по журналу</th>
                <th className="text-end">Текущий снимок</th>
                <th className="text-end">Статус</th>
              </tr>
            </thead>
            <tbody>
              <CompareRow
                label="Деньги в магазинах"
                expected={formatMoney(reconciliation.expected.totalCash)}
                actual={formatMoney(reconciliation.actual.totalCash)}
                ok={reconciliation.expected.totalCash === reconciliation.actual.totalCash}
              />
              <CompareRow
                label="Склад по средней себестоимости"
                expected={formatMoney(reconciliation.expected.inventoryValue)}
                actual={formatMoney(reconciliation.actual.inventoryValue)}
                ok={
                  reconciliation.expected.inventoryValue ===
                  reconciliation.actual.inventoryValue
                }
              />
              <CompareRow
                label="Забрано игроком"
                expected={formatMoney(reconciliation.expected.cashWithdrawn)}
                actual={formatMoney(reconciliation.actual.cashWithdrawn)}
                ok={
                  reconciliation.expected.cashWithdrawn ===
                  reconciliation.actual.cashWithdrawn
                }
              />
              <CompareRow
                label="Последний seq"
                expected={String(reconciliation.expectedLastSeq)}
                actual={String(reconciliation.actualLastSeq)}
                ok={reconciliation.expectedLastSeq === reconciliation.actualLastSeq}
              />
              <tr>
                <td>Проверено операций</td>
                <td className="text-end">{reconciliation.checkedOperations}</td>
                <td className="text-end">{operations.length}</td>
                <td className="text-end">
                  {reconciliation.checkedOperations === operations.length ? '✔' : '✘'}
                </td>
              </tr>
            </tbody>
          </Table>

          {reconciliationStores.length > 0 ? (
            <Table responsive size="sm" bordered className="align-middle mt-3">
              <thead>
                <tr>
                  <th>Магазин</th>
                  <th className="text-end">Деньги: журнал</th>
                  <th className="text-end">Деньги: снимок</th>
                  <th className="text-end">Склад: журнал</th>
                  <th className="text-end">Склад: снимок</th>
                  <th className="text-end">Статус</th>
                </tr>
              </thead>
              <tbody>
                {reconciliationStores.map(({ id, expected, actual }) => {
                  const expectedInventory = storeInventoryValue(expected);
                  const actualInventory = storeInventoryValue(actual);
                  const ok =
                    (expected?.cash ?? 0) === (actual?.cash ?? 0) &&
                    expectedInventory === actualInventory;
                  return (
                    <tr key={id} className={ok ? undefined : 'table-warning'}>
                      <td>
                        <div className="fw-semibold">{storeName(id)}</div>
                        <div className="small text-secondary font-monospace">{id}</div>
                      </td>
                      <td className="text-end text-nowrap">
                        {formatMoney(expected?.cash ?? 0)}
                      </td>
                      <td className="text-end text-nowrap">{formatMoney(actual?.cash ?? 0)}</td>
                      <td className="text-end text-nowrap">{formatMoney(expectedInventory)}</td>
                      <td className="text-end text-nowrap">{formatMoney(actualInventory)}</td>
                      <td className="text-end" aria-label={ok ? 'совпадает' : 'расхождение'}>
                        {ok ? '✔' : '✘'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          ) : null}

          {reconciliation.issues.length > 0 ? (
            <div className="mt-3">
              <div className="fw-semibold mb-2">Детали расхождений</div>
              <ul className="list-group">
                {reconciliation.issues.map((issue, index) => (
                  <li key={`${issue.kind}-${index}`} className="list-group-item">
                    <Badge bg="danger" className="me-2">
                      {ISSUE_KIND_LABELS[issue.kind] ?? issue.kind}
                    </Badge>
                    {issue.message}
                    {issue.expected !== undefined || issue.actual !== undefined ? (
                      issue.expected === issue.actual ? null : (
                        <span className="small text-secondary ms-2">
                          журнал: {formatIssueValue(issue.kind, issue.expected)} · снимок:{' '}
                          {formatIssueValue(issue.kind, issue.actual)}
                        </span>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="small text-secondary mt-3">
            Если журнал был потерян или очищен, а снимок остался, сверка покажет расхождение — это
            ожидаемое поведение. Кнопка «Новая игра» очищает и снимок, и журнал.
          </div>
        </Card.Body>
      </Card>
    </div>
  );
}
