import { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Form,
  Modal,
  Row,
  Spinner,
  Table,
} from 'react-bootstrap';
import {
  PRODUCTS_BY_ID,
  STAGES,
  formatMoney,
  type AutomationRule,
} from '../../domain';
import { useGameStore } from '../../store/gameStore';
import {
  lastTriggerByRule,
  listRuleTriggers,
  ruleParamsFromNote,
  summarizeRuleTriggers,
} from '../automation';
import { OPERATION_TYPE_BADGES, OPERATION_TYPE_LABELS, ORIGIN_LABELS } from '../labels';
import { useToast } from '../ToastProvider';
import { RuleModal } from '../components/RuleModal';

const FEED_PREVIEW = 20;

/** Вкладка «Автоматизация»: правила закупок и лента их срабатываний. */
export function AutomationTab() {
  const stores = useGameStore((state) => state.stores);
  const rules = useGameStore((state) => state.automationRules);
  const operations = useGameStore((state) => state.operations);
  const toggleRule = useGameStore((state) => state.toggleRule);
  const removeRule = useGameStore((state) => state.removeRule);
  const notify = useToast();

  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingRule, setEditingRule] = useState<AutomationRule | null>(null);
  const [deleting, setDeleting] = useState<AutomationRule | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [feedRuleId, setFeedRuleId] = useState('all');
  const [showAllFeed, setShowAllFeed] = useState(false);

  const canAutomate = stores.some((store) => store.stage !== 'kiosk');
  const storeById = useMemo(
    () => new Map(stores.map((store) => [store.id, store])),
    [stores],
  );
  const ruleById = useMemo(
    () => new Map(rules.map((rule) => [rule.id, rule])),
    [rules],
  );
  const triggers = useMemo(() => listRuleTriggers(operations), [operations]);
  const stats = useMemo(() => summarizeRuleTriggers(operations), [operations]);
  const latestByRule = useMemo(() => lastTriggerByRule(operations), [operations]);

  const filteredTriggers = useMemo(
    () =>
      feedRuleId === 'all'
        ? triggers
        : triggers.filter((operation) => operation.ruleId === feedRuleId),
    [triggers, feedRuleId],
  );
  const visibleTriggers = showAllFeed
    ? filteredTriggers
    : filteredTriggers.slice(0, FEED_PREVIEW);

  const feedRuleOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const rule of rules) ids.add(rule.id);
    for (const operation of triggers) if (operation.ruleId) ids.add(operation.ruleId);
    return [...ids].sort((a, b) => a.localeCompare(b));
  }, [rules, triggers]);

  const openCreate = () => {
    setEditingRule(null);
    setModalMode('create');
  };
  const openEdit = (rule: AutomationRule) => {
    setEditingRule(rule);
    setModalMode('edit');
  };

  const handleToggle = async (rule: AutomationRule) => {
    setTogglingId(rule.id);
    const res = await toggleRule(rule.id);
    setTogglingId(null);
    if (!res.ok) {
      notify({ variant: 'danger', title: 'Не удалось изменить правило', body: res.message });
      return;
    }
    notify({
      variant: rule.enabled ? 'info' : 'success',
      title: rule.enabled ? 'Правило выключено' : 'Правило включено',
      body: res.message,
    });
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    const res = await removeRule(deleting.id);
    setDeleteBusy(false);
    if (!res.ok) {
      notify({ variant: 'danger', title: 'Не удалось удалить правило', body: res.message });
      return;
    }
    notify({ variant: 'info', title: 'Правило удалено', body: res.message });
    setDeleting(null);
  };

  return (
    <div className="d-grid gap-3">
      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
            <div>
              <h2 className="h4 mb-1">Автоматизация закупок</h2>
              <div className="text-secondary small">
                Правило проверяет остаток после покупателей и до списания расходов: если остаток
                ниже порога, система заказывает товар. Срабатывания попадают в журнал с origin
                «автоматизация» или «симуляция».
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <Badge bg="dark">Правил: {rules.length}</Badge>
              <Badge bg={canAutomate ? 'success' : 'secondary'}>
                {canAutomate ? 'Доступно' : 'Закрыто до этапа «Магазин»'}
              </Badge>
              <Button
                variant="primary"
                onClick={openCreate}
                disabled={!canAutomate}
                title={canAutomate ? undefined : 'Автоматизация откроется на этапе «Магазин»'}
              >
                ➕ Добавить правило
              </Button>
            </div>
          </div>

          {!canAutomate ? (
            <Alert variant="info" className="py-2 mt-3 mb-0">
              <div className="fw-semibold">Пока этап «{STAGES[stores[0]?.stage ?? 'kiosk'].title}»</div>
              <div className="small">
                В ларьке все закупки делаются вручную. Правила автоматизации откроются после
                перехода в магазин — тогда система сможет сама заказывать товар по порогу. Лента
                срабатываний ниже уже работает и покажет результаты, когда правила появятся.
              </div>
            </Alert>
          ) : (
            <div className="small text-secondary mt-3">
              Проверка идёт после продаж и до списания аренды и зарплаты. Если денег или места не
              хватает, создаётся отказ поставки — он тоже виден в ленте.
            </div>
          )}
        </Card.Body>
      </Card>

      {rules.length === 0 ? (
        <Card className="shadow-sm">
          <Card.Body className="text-center py-4">
            <div className="fs-1" aria-hidden="true">
              🤖
            </div>
            <div className="fw-semibold mb-1">Правил пока нет</div>
            <div className="text-secondary small mb-3">
              {canAutomate
                ? 'Создайте правило: например, если хлеба меньше 20 — заказать 30 штук.'
                : 'Сначала перейдите в магазин: в ларьке автоматизация недоступна.'}
            </div>
            {canAutomate ? (
              <Button variant="outline-primary" onClick={openCreate}>
                Создать первое правило
              </Button>
            ) : null}
          </Card.Body>
        </Card>
      ) : (
        <Row className="g-3">
          {rules.map((rule) => {
            const product = PRODUCTS_BY_ID[rule.productId];
            const store = storeById.get(rule.storeId);
            const stock = store?.inventory[rule.productId]?.qty ?? 0;
            const below = stock < rule.threshold;
            const last = latestByRule.get(rule.id);
            return (
              <Col key={rule.id} md={6} xl={4}>
                <Card className="shadow-sm h-100">
                  <Card.Body className="d-flex flex-column gap-2">
                    <div className="d-flex justify-content-between align-items-start gap-2">
                      <div>
                        <div className="fw-semibold">
                          <span aria-hidden="true">{product?.emoji ?? '📦'}</span>{' '}
                          {product?.name ?? rule.productId}
                        </div>
                        <div className="small text-secondary">
                          {store?.name ?? rule.storeId} · создано в день {rule.createdAtDay}
                        </div>
                      </div>
                      <div className="text-end">
                        <Badge bg={rule.enabled ? 'success' : 'secondary'}>
                          {rule.enabled ? 'активно' : 'выключено'}
                        </Badge>
                        <Form.Check
                          type="switch"
                          id={`rule-switch-${rule.id}`}
                          className="mt-1"
                          checked={rule.enabled}
                          disabled={togglingId === rule.id}
                          onChange={() => void handleToggle(rule)}
                          aria-label={
                            rule.enabled
                              ? `Выключить правило для ${product?.name ?? rule.productId}`
                              : `Включить правило для ${product?.name ?? rule.productId}`
                          }
                        />
                      </div>
                    </div>

                    <div className="border rounded bg-light p-2 small">
                      Если остаток &lt; <strong>{rule.threshold}</strong> → заказать{' '}
                      <strong>{rule.orderQty} шт.</strong>
                    </div>

                    <div className="d-flex flex-wrap justify-content-between gap-2 small">
                      <span>
                        Сейчас:{' '}
                        <Badge bg={below ? 'danger' : 'success'}>{stock} шт.</Badge>
                      </span>
                      <span className={below && rule.enabled ? 'text-success fw-semibold' : 'text-secondary'}>
                        {!rule.enabled
                          ? 'правило выключено'
                          : below
                            ? 'сработает в следующий день'
                            : `ждёт остатка ниже ${rule.threshold}`}
                      </span>
                    </div>

                    <div className="small text-secondary">
                      {last
                        ? `Последнее срабатывание: день ${last.day} · ${
                            last.type === 'PURCHASE' ? 'закупка' : 'отказ'
                          } (${last.ruleId})`
                        : 'Ещё не срабатывало'}
                    </div>

                    <div className="d-flex gap-2 mt-auto">
                      <Button size="sm" variant="outline-secondary" onClick={() => openEdit(rule)}>
                        Изменить
                      </Button>
                      <Button size="sm" variant="outline-danger" onClick={() => setDeleting(rule)}>
                        Удалить
                      </Button>
                    </div>
                  </Card.Body>
                </Card>
              </Col>
            );
          })}
        </Row>
      )}

      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
            <div>
              <h3 className="h5 mb-1">Лента срабатываний</h3>
              <div className="text-secondary small">
                Автозакупки и отказы, созданные правилами. Новые — сверху.
              </div>
            </div>
            <Form.Select
              size="sm"
              style={{ width: 'auto' }}
              aria-label="Фильтр ленты по правилу"
              value={feedRuleId}
              onChange={(event) => {
                setFeedRuleId(event.target.value);
                setShowAllFeed(false);
              }}
            >
              <option value="all">Все правила</option>
              {feedRuleOptions.map((id) => {
                const rule = ruleById.get(id);
                const product = rule ? PRODUCTS_BY_ID[rule.productId] : undefined;
                return (
                  <option key={id} value={id}>
                    {id}
                    {product ? ` · ${product.name}` : ''}
                  </option>
                );
              })}
            </Form.Select>
          </div>

          <Row className="g-2 mb-3">
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Всего срабатываний</div>
                  <div className="fw-semibold">{stats.total}</div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Закупок / отказов</div>
                  <div className="fw-semibold">
                    {stats.purchases} / <span className={stats.rejected > 0 ? 'text-danger' : ''}>{stats.rejected}</span>
                  </div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Куплено единиц</div>
                  <div className="fw-semibold">{stats.units} шт.</div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Потрачено на автозакупки</div>
                  <div className="fw-semibold">{formatMoney(stats.spent)}</div>
                </Card.Body>
              </Card>
            </Col>
          </Row>

          <Table responsive hover size="sm" className="mb-2 align-middle">
            <thead>
              <tr>
                <th className="text-nowrap">День</th>
                <th className="text-nowrap">#</th>
                <th>Правило</th>
                <th>Товар</th>
                <th>Тип</th>
                <th className="text-end">Кол-во</th>
                <th className="text-end">Касса</th>
                <th>Источник</th>
                <th>Комментарий</th>
              </tr>
            </thead>
            <tbody>
              {visibleTriggers.map((operation) => {
                const rule = operation.ruleId ? ruleById.get(operation.ruleId) : undefined;
                const firstLine = operation.lines[0];
                const product = firstLine ? PRODUCTS_BY_ID[firstLine.productId] : undefined;
                const qty = operation.lines.reduce((sum, line) => sum + line.qty, 0);
                const params =
                  ruleParamsFromNote(operation.note) ??
                  (rule ? { threshold: rule.threshold, orderQty: rule.orderQty } : null);
                return (
                  <tr key={operation.seq}>
                    <td>{operation.day}</td>
                    <td className="text-nowrap">#{operation.seq}</td>
                    <td className="text-nowrap">
                      <Badge bg="light" text="dark" className="border">
                        {operation.ruleId}
                      </Badge>
                      {params ? (
                        <span className="d-block small text-secondary">
                          порог {params.threshold} → {params.orderQty} шт.
                        </span>
                      ) : null}
                      {!rule ? (
                        <span className="d-block small text-secondary">правило удалено</span>
                      ) : null}
                    </td>
                    <td>
                      {product ? `${product.emoji} ${product.name}` : firstLine?.productId ?? '—'}
                    </td>
                    <td>
                      <Badge bg={OPERATION_TYPE_BADGES[operation.type]}>
                        {OPERATION_TYPE_LABELS[operation.type]}
                      </Badge>
                    </td>
                    <td className="text-end text-nowrap">
                      {operation.type === 'PURCHASE_REJECTED' ? (
                        <span className="text-secondary" title="Поставка отклонена, остаток не изменился">
                          —
                        </span>
                      ) : (
                        `+${qty} шт.`
                      )}
                    </td>
                    <td
                      className={`text-end text-nowrap ${
                        operation.cashDelta < 0 ? 'text-danger' : 'text-secondary'
                      }`}
                    >
                      {operation.cashDelta === 0 ? '—' : formatMoney(operation.cashDelta)}
                    </td>
                    <td className="text-nowrap small">{ORIGIN_LABELS[operation.origin]}</td>
                    <td className="small text-secondary" style={{ minWidth: 220 }}>
                      <span className="d-inline-block text-truncate" style={{ maxWidth: 320 }} title={operation.note}>
                        {operation.note}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {visibleTriggers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center text-secondary py-4">
                    {feedRuleId === 'all'
                      ? 'Срабатываний пока нет. Включите правило и завершите день или запустите симуляцию.'
                      : 'У выбранного правила ещё не было срабатываний.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </Table>

          {filteredTriggers.length > FEED_PREVIEW ? (
            <div className="d-flex justify-content-between align-items-center small text-secondary">
              <span>
                Показаны {visibleTriggers.length} из {filteredTriggers.length}
              </span>
              <Button
                size="sm"
                variant="outline-secondary"
                onClick={() => setShowAllFeed((value) => !value)}
              >
                {showAllFeed ? 'Свернуть ленту' : 'Показать все'}
              </Button>
            </div>
          ) : null}
        </Card.Body>
      </Card>

      <RuleModal
        show={modalMode !== null}
        mode={modalMode ?? 'create'}
        rule={editingRule}
        onHide={() => {
          setModalMode(null);
          setEditingRule(null);
        }}
      />

      <Modal
        show={deleting !== null}
        onHide={deleteBusy ? () => undefined : () => setDeleting(null)}
        centered
      >
        <Modal.Header closeButton={!deleteBusy}>
          <Modal.Title>Удалить правило?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {deleting ? (
            <>
              <div>
                Правило <code>{deleting.id}</code> для товара{' '}
                <strong>
                  {PRODUCTS_BY_ID[deleting.productId]?.name ?? deleting.productId}
                </strong>{' '}
                будет удалено. Журнал, деньги и прошлые срабатывания останутся без изменений.
              </div>
              <div className="small text-secondary mt-2">
                Лента срабатываний сохранит записи с этим ruleId и пометит правило как удалённое.
              </div>
            </>
          ) : null}
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="outline-secondary"
            onClick={() => setDeleting(null)}
            disabled={deleteBusy}
          >
            Отмена
          </Button>
          <Button variant="danger" onClick={() => void confirmDelete()} disabled={deleteBusy}>
            {deleteBusy ? (
              <>
                <Spinner animation="border" size="sm" className="me-2" />
                Удаляем…
              </>
            ) : (
              'Удалить правило'
            )}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
