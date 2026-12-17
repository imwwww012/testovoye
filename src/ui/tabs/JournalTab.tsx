import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Form,
  InputGroup,
  Pagination,
  Row,
  Table,
} from 'react-bootstrap';
import {
  PRODUCTS,
  PRODUCTS_BY_ID,
  formatMoney,
  type Operation,
  type OperationOrigin,
  type OperationType,
} from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { parseDayInput } from '../formatters';
import {
  EXPENSE_KIND_LABELS,
  OPERATION_TYPE_BADGES,
  OPERATION_TYPE_LABELS,
  ORIGIN_BADGES,
  ORIGIN_LABELS,
} from '../labels';
import {
  buildOperationDetails,
  filterOperations,
  paginate,
  type OperationSortKey,
  type SortDirection,
} from '../operationsQuery';

const OPERATION_TYPES = Object.keys(OPERATION_TYPE_LABELS) as OperationType[];
const ORIGINS: OperationOrigin[] = ['manual', 'auto', 'generated'];
const PAGE_SIZES = [25, 50, 100, 200];

function operationItems(operation: Operation): string {
  if (operation.lines.length === 0) return operation.note || '—';
  return operation.lines
    .map((line) => {
      const product = PRODUCTS_BY_ID[line.productId];
      const name = product ? `${product.emoji} ${product.name}` : line.productId;
      return `${name} ×${line.qty}`;
    })
    .join(', ');
}

interface SortHeaderProps {
  label: string;
  sortKey: OperationSortKey;
  activeKey: OperationSortKey;
  direction: SortDirection;
  onSort: (key: OperationSortKey) => void;
  className?: string;
}

function SortHeader({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
  className,
}: SortHeaderProps) {
  const active = activeKey === sortKey;
  return (
    <th
      className={className}
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <Button
        variant="link"
        size="sm"
        className="p-0 text-decoration-none fw-semibold text-nowrap"
        onClick={() => onSort(sortKey)}
      >
        {label} <span aria-hidden="true">{active ? (direction === 'asc' ? '▲' : '▼') : '↕'}</span>
      </Button>
    </th>
  );
}

/** Вкладка «Операции»: журнал с поиском, фильтрами, сортировкой и пагинацией. */
export function JournalTab() {
  const operations = useGameStore((state) => state.operations);
  const stores = useGameStore((state) => state.stores);

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [type, setType] = useState<OperationType | 'all'>('all');
  const [storeId, setStoreId] = useState<string | 'all'>('all');
  const [productId, setProductId] = useState<string | 'all'>('all');
  const [origin, setOrigin] = useState<OperationOrigin | 'all'>('all');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [sortKey, setSortKey] = useState<OperationSortKey>('seq');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [expandedSeq, setExpandedSeq] = useState<number | null>(null);

  const storesById = useMemo(
    () => new Map(stores.map((store) => [store.id, store])),
    [stores],
  );
  const details = useMemo(() => buildOperationDetails(operations), [operations]);

  const from = parseDayInput(fromDay);
  const to = parseDayInput(toDay);
  const fromInvalid = fromDay.trim() !== '' && from === null;
  const toInvalid = toDay.trim() !== '' && to === null;

  const filtered = useMemo(
    () =>
      filterOperations(operations, {
        search: deferredSearch,
        type,
        storeId,
        productId,
        origin,
        fromDay: from,
        toDay: to,
        sortKey,
        sortDir,
      }),
    [operations, deferredSearch, type, storeId, productId, origin, from, to, sortKey, sortDir],
  );

  const pageResult = useMemo(() => paginate(filtered, page, pageSize), [filtered, page, pageSize]);

  useEffect(() => {
    setPage(1);
  }, [deferredSearch, type, storeId, productId, origin, fromDay, toDay, pageSize]);

  const pages = useMemo(() => {
    const total = pageResult.pageCount;
    const current = pageResult.page;
    const start = Math.max(1, Math.min(current - 2, total - 4));
    const end = Math.min(total, start + 4);
    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  }, [pageResult.page, pageResult.pageCount]);

  const filtersActive =
    search.trim() !== '' ||
    type !== 'all' ||
    storeId !== 'all' ||
    productId !== 'all' ||
    origin !== 'all' ||
    fromDay !== '' ||
    toDay !== '';

  const resetFilters = () => {
    setSearch('');
    setType('all');
    setStoreId('all');
    setProductId('all');
    setOrigin('all');
    setFromDay('');
    setToDay('');
  };

  const toggleSort = (key: OperationSortKey) => {
    if (sortKey === key) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
      return;
    }
    setSortKey(key);
    setSortDir('desc');
  };

  return (
    <div className="d-grid gap-3">
      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
            <div>
              <h2 className="h4 mb-1">Журнал операций</h2>
              <div className="text-secondary small">
                Единственный источник правды: касса, остатки и отчёт считаются по этим записям.
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <Badge bg="dark">Всего операций: {operations.length}</Badge>
              <Badge bg={filtered.length === operations.length ? 'secondary' : 'info'}>
                По фильтру: {filtered.length}
              </Badge>
            </div>
          </div>

          <Row className="g-2">
            <Col xs={12} lg={4}>
              <Form.Label htmlFor="journal-search" className="small text-secondary">
                Поиск
              </Form.Label>
              <InputGroup>
                <InputGroup.Text aria-hidden="true">🔍</InputGroup.Text>
                <Form.Control
                  id="journal-search"
                  value={search}
                  placeholder="Товар, тип, заметка, id или правило"
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search ? (
                  <Button variant="outline-secondary" onClick={() => setSearch('')}>
                    Сбросить
                  </Button>
                ) : null}
              </InputGroup>
            </Col>

            <Col xs={6} md={4} lg={2}>
              <Form.Label htmlFor="journal-type" className="small text-secondary">
                Тип
              </Form.Label>
              <Form.Select
                id="journal-type"
                value={type}
                onChange={(event) =>
                  setType(event.target.value === 'all' ? 'all' : (event.target.value as OperationType))
                }
              >
                <option value="all">Все типы</option>
                {OPERATION_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {OPERATION_TYPE_LABELS[item]}
                  </option>
                ))}
              </Form.Select>
            </Col>

            <Col xs={6} md={4} lg={2}>
              <Form.Label htmlFor="journal-store" className="small text-secondary">
                Магазин
              </Form.Label>
              <Form.Select
                id="journal-store"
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

            <Col xs={6} md={4} lg={2}>
              <Form.Label htmlFor="journal-product" className="small text-secondary">
                Товар
              </Form.Label>
              <Form.Select
                id="journal-product"
                value={productId}
                onChange={(event) => setProductId(event.target.value)}
              >
                <option value="all">Все товары</option>
                {PRODUCTS.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.emoji} {product.name}
                  </option>
                ))}
              </Form.Select>
            </Col>

            <Col xs={6} md={4} lg={2}>
              <Form.Label htmlFor="journal-origin" className="small text-secondary">
                Происхождение
              </Form.Label>
              <Form.Select
                id="journal-origin"
                value={origin}
                onChange={(event) =>
                  setOrigin(
                    event.target.value === 'all' ? 'all' : (event.target.value as OperationOrigin),
                  )
                }
              >
                <option value="all">Любое</option>
                {ORIGINS.map((item) => (
                  <option key={item} value={item}>
                    {ORIGIN_LABELS[item]}
                  </option>
                ))}
              </Form.Select>
            </Col>

            <Col xs={6} md={4} lg={2}>
              <Form.Label htmlFor="journal-from-day" className="small text-secondary">
                День от
              </Form.Label>
              <Form.Control
                id="journal-from-day"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={fromDay}
                isInvalid={fromInvalid}
                placeholder="—"
                onChange={(event) => setFromDay(event.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              />
            </Col>

            <Col xs={6} md={4} lg={2}>
              <Form.Label htmlFor="journal-to-day" className="small text-secondary">
                День до
              </Form.Label>
              <Form.Control
                id="journal-to-day"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={toDay}
                isInvalid={toInvalid}
                placeholder="—"
                onChange={(event) => setToDay(event.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              />
            </Col>

            <Col xs={12} md={4} lg={2} className="d-flex align-items-end">
              <Button
                variant="outline-secondary"
                className="w-100"
                onClick={resetFilters}
                disabled={!filtersActive}
              >
                Сбросить фильтры
              </Button>
            </Col>
          </Row>
        </Card.Body>
      </Card>

      <Card className="shadow-sm">
        <Card.Body className="pb-2">
          {operations.length === 0 ? (
            <Alert variant="info">
              В журнале пока нет операций. Примите поставку или завершите день на вкладке «Мир» —
              все действия появятся здесь.
            </Alert>
          ) : null}

          <Table responsive hover className="mb-2 align-middle">
            <thead>
              <tr>
                <SortHeader
                  label="#"
                  sortKey="seq"
                  activeKey={sortKey}
                  direction={sortDir}
                  onSort={toggleSort}
                  className="text-nowrap"
                />
                <SortHeader
                  label="День"
                  sortKey="day"
                  activeKey={sortKey}
                  direction={sortDir}
                  onSort={toggleSort}
                  className="text-nowrap"
                />
                <th className="text-nowrap">Тип</th>
                <th className="text-nowrap">Магазин</th>
                <th>Товары / описание</th>
                <SortHeader
                  label="Касса"
                  sortKey="cashDelta"
                  activeKey={sortKey}
                  direction={sortDir}
                  onSort={toggleSort}
                  className="text-end text-nowrap"
                />
                <th className="text-end text-nowrap">Касса после</th>
                <th className="text-nowrap">Источник</th>
              </tr>
            </thead>
            <tbody>
              {pageResult.items.map((operation) => {
                const storeName = storesById.get(operation.storeId)?.name ?? operation.storeId;
                const isOpen = expandedSeq === operation.seq;
                const detail = details.get(operation.seq);
                const cashClass =
                  operation.cashDelta > 0
                    ? 'text-success'
                    : operation.cashDelta < 0
                      ? 'text-danger'
                      : 'text-secondary';
                return (
                  <Fragment key={operation.seq}>
                    <tr className={isOpen ? 'table-active' : undefined}>
                      <td className="text-nowrap">
                        <Button
                          variant="link"
                          size="sm"
                          className="p-0 text-decoration-none"
                          aria-expanded={isOpen}
                          aria-label={`Операция #${operation.seq}: ${isOpen ? 'свернуть' : 'подробнее'}`}
                          onClick={() => setExpandedSeq(isOpen ? null : operation.seq)}
                        >
                          <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> #{operation.seq}
                        </Button>
                      </td>
                      <td>{operation.day}</td>
                      <td>
                        <Badge bg={OPERATION_TYPE_BADGES[operation.type]}>
                          {OPERATION_TYPE_LABELS[operation.type]}
                        </Badge>
                      </td>
                      <td className="text-nowrap small">{storeName}</td>
                      <td style={{ minWidth: 220 }}>
                        <span className="d-inline-block text-truncate" style={{ maxWidth: 360 }}>
                          {operationItems(operation)}
                        </span>
                      </td>
                      <td className={`text-end text-nowrap ${cashClass}`}>
                        {operation.cashDelta === 0 ? '—' : formatMoney(operation.cashDelta)}
                      </td>
                      <td className="text-end text-nowrap">{formatMoney(operation.cashAfter)}</td>
                      <td>
                        <Badge
                          bg={ORIGIN_BADGES[operation.origin]}
                          className={operation.origin === 'manual' ? 'text-dark border' : ''}
                        >
                          {ORIGIN_LABELS[operation.origin]}
                        </Badge>
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className="table-light">
                        <td colSpan={8}>
                          <div className="d-grid gap-2 py-1">
                            <div className="d-flex flex-wrap gap-3 small text-secondary">
                              <span>
                                Операция: <code>{operation.id}</code>
                              </span>
                              <span>Магазин: {storeName}</span>
                              <span>День: {operation.day}</span>
                              <span>Источник: {ORIGIN_LABELS[operation.origin]}</span>
                              {operation.ruleId ? (
                                <span>
                                  Правило: <code>{operation.ruleId}</code>
                                </span>
                              ) : null}
                              {operation.expenseKind ? (
                                <span>
                                  Вид расхода: {EXPENSE_KIND_LABELS[operation.expenseKind]}
                                </span>
                              ) : null}
                            </div>

                            <div className="d-flex flex-wrap gap-2">
                              <Badge bg="light" text="dark" className="border">
                                Касса до: {formatMoney(operation.cashBefore)}
                              </Badge>
                              <Badge bg="light" text="dark" className="border">
                                Касса после: {formatMoney(operation.cashAfter)}
                              </Badge>
                              <Badge bg={operation.cashDelta >= 0 ? 'success' : 'danger'}>
                                Изменение: {formatMoney(operation.cashDelta)}
                              </Badge>
                            </div>

                            {operation.lines.length > 0 ? (
                              <Table responsive size="sm" bordered className="mb-0 bg-white align-middle">
                                <thead>
                                  <tr>
                                    <th>Товар</th>
                                    <th className="text-end">Кол-во</th>
                                    <th className="text-end">Цена</th>
                                    <th className="text-end">Себестоимость</th>
                                    <th className="text-end">Сумма</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {operation.lines.map((line, index) => {
                                    const product = PRODUCTS_BY_ID[line.productId];
                                    return (
                                      <tr key={`${operation.seq}-${line.productId}-${index}`}>
                                        <td>
                                          {product
                                            ? `${product.emoji} ${product.name}`
                                            : line.productId}
                                        </td>
                                        <td className="text-end">{line.qty} шт.</td>
                                        <td className="text-end text-nowrap">
                                          {formatMoney(line.unitPrice)}
                                        </td>
                                        <td className="text-end text-nowrap">
                                          {line.unitCost === undefined
                                            ? '—'
                                            : formatMoney(line.unitCost)}
                                        </td>
                                        <td className="text-end text-nowrap">
                                          {formatMoney(line.qty * line.unitPrice)}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </Table>
                            ) : null}

                            <div>
                              <div className="small text-secondary mb-1">Остатки до → после</div>
                              {detail && detail.stocks.length > 0 ? (
                                <div className="d-flex flex-wrap gap-2">
                                  {detail.stocks.map((movement) => {
                                    const product = PRODUCTS_BY_ID[movement.productId];
                                    return (
                                      <Badge
                                        key={movement.productId}
                                        bg="light"
                                        text="dark"
                                        className="border"
                                      >
                                        {product ? `${product.emoji} ${product.name}` : movement.productId}
                                        : {movement.before} → {movement.after} (
                                        {movement.delta > 0 ? '+' : ''}
                                        {movement.delta})
                                      </Badge>
                                    );
                                  })}
                                </div>
                              ) : (
                                <div className="small text-secondary">Остатки не менялись.</div>
                              )}
                            </div>

                            {operation.note ? (
                              <div className="small">
                                <span className="text-secondary">Примечание: </span>
                                {operation.note}
                              </div>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
              {pageResult.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center text-secondary py-4">
                    {operations.length === 0
                      ? 'Операций пока нет.'
                      : 'Ничего не найдено. Измените фильтры или поисковый запрос.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </Table>

          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div className="small text-secondary">
              {operations.length === 0
                ? 'Журнал пуст: операции появятся после первых действий'
                : pageResult.total === 0
                  ? 'Нет операций по фильтру'
                  : `Показаны ${pageResult.from}–${pageResult.to} из ${pageResult.total}`}
            </div>
            <div className="d-flex flex-wrap align-items-center gap-2">
              <Form.Select
                size="sm"
                value={pageSize}
                style={{ width: 'auto' }}
                aria-label="Строк на странице"
                onChange={(event) => setPageSize(Number(event.target.value))}
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size} на странице
                  </option>
                ))}
              </Form.Select>
              <Pagination size="sm" className="mb-0">
                <Pagination.First
                  onClick={() => setPage(1)}
                  disabled={pageResult.page === 1}
                >
                  В начало
                </Pagination.First>
                <Pagination.Prev
                  onClick={() => setPage(Math.max(1, pageResult.page - 1))}
                  disabled={pageResult.page === 1}
                >
                  Назад
                </Pagination.Prev>
                {pages.map((number) => (
                  <Pagination.Item
                    key={number}
                    active={number === pageResult.page}
                    onClick={() => setPage(number)}
                  >
                    {number}
                  </Pagination.Item>
                ))}
                <Pagination.Next
                  onClick={() => setPage(Math.min(pageResult.pageCount, pageResult.page + 1))}
                  disabled={pageResult.page === pageResult.pageCount}
                >
                  Вперёд
                </Pagination.Next>
                <Pagination.Last
                  onClick={() => setPage(pageResult.pageCount)}
                  disabled={pageResult.page === pageResult.pageCount}
                >
                  В конец
                </Pagination.Last>
              </Pagination>
            </div>
          </div>
        </Card.Body>
      </Card>
    </div>
  );
}
