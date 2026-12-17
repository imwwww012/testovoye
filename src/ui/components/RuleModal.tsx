import { useEffect, useState } from 'react';
import { Alert, Button, Col, Form, Modal, Row, Spinner } from 'react-bootstrap';
import { PRODUCTS_BY_ID, formatMoney, getAvailableProducts } from '../../domain';
import type { AutomationRule } from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { useToast } from '../ToastProvider';

interface RuleModalProps {
  show: boolean;
  onHide: () => void;
  mode: 'create' | 'edit';
  rule?: AutomationRule | null;
}

function sanitizeNumber(value: string): string {
  return value.replace(/\D/g, '').slice(0, 5);
}

/** Создание и редактирование правила «если остаток < N — заказать M штук». */
export function RuleModal({ show, onHide, mode, rule }: RuleModalProps) {
  const stores = useGameStore((state) => state.stores);
  const addRule = useGameStore((state) => state.addRule);
  const updateRule = useGameStore((state) => state.updateRule);
  const notify = useToast();

  const [storeId, setStoreId] = useState('');
  const [productId, setProductId] = useState('');
  const [threshold, setThreshold] = useState('');
  const [orderQty, setOrderQty] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!show) return;
    const preferred =
      (rule && stores.find((store) => store.id === rule.storeId)) ??
      stores.find((store) => store.stage !== 'kiosk') ??
      stores[0];
    const products = preferred ? getAvailableProducts(preferred.stage) : [];
    const nextProduct =
      rule && products.some((product) => product.id === rule.productId)
        ? rule.productId
        : (products[0]?.id ?? '');
    setStoreId(preferred?.id ?? '');
    setProductId(nextProduct);
    setThreshold(rule ? String(rule.threshold) : '10');
    setOrderQty(
      rule ? String(rule.orderQty) : String(Math.min(30, preferred?.capacity ?? 30)),
    );
    setError(null);
    setBusy(false);
    // Форму заполняем при открытии; остальные изменения снимка не должны её затирать.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, rule?.id]);

  const store = stores.find((item) => item.id === storeId) ?? stores[0];
  const products = store ? getAvailableProducts(store.stage) : [];
  const product = PRODUCTS_BY_ID[productId];
  const stock = store && product ? (store.inventory[product.id]?.qty ?? 0) : 0;
  const thresholdValue = Number(threshold || '0');
  const orderValue = Number(orderQty || '0');

  const changeStore = (nextStoreId: string) => {
    setStoreId(nextStoreId);
    setError(null);
    const nextStore = stores.find((item) => item.id === nextStoreId);
    const available = nextStore ? getAvailableProducts(nextStore.stage) : [];
    if (!available.some((item) => item.id === productId)) {
      setProductId(available[0]?.id ?? '');
    }
  };

  const submit = async () => {
    setError(null);
    if (!store) {
      setError('Магазин не найден.');
      return;
    }
    if (!product) {
      setError('Выберите товар.');
      return;
    }
    if (!Number.isInteger(thresholdValue) || thresholdValue < 1) {
      setError('Порог N должен быть целым числом ≥ 1.');
      return;
    }
    if (!Number.isInteger(orderValue) || orderValue < 1) {
      setError('Количество заказа M должно быть целым числом ≥ 1.');
      return;
    }
    if (orderValue > store.capacity) {
      setError(`Количество заказа не может превышать вместимость (${store.capacity} шт.).`);
      return;
    }

    setBusy(true);
    const payload = {
      storeId: store.id,
      productId: product.id,
      threshold: thresholdValue,
      orderQty: orderValue,
    };
    const res =
      mode === 'edit' && rule
        ? await updateRule(rule.id, payload)
        : await addRule(payload);
    setBusy(false);

    if (res.ok) {
      notify({
        variant: 'success',
        title: mode === 'edit' ? 'Правило обновлено' : 'Правило создано',
        body: res.message,
      });
      onHide();
      return;
    }
    setError(res.message);
    notify({
      variant: res.code === 'STAGE_LOCKED' ? 'warning' : 'danger',
      title: 'Правило не сохранено',
      body: res.message,
    });
  };

  return (
    <Modal show={show} onHide={busy ? () => undefined : onHide} centered>
      <Modal.Header closeButton={!busy}>
        <Modal.Title>
          {mode === 'edit' ? '✏️ Изменить правило' : '🤖 Новое правило закупки'}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="text-secondary small mb-3">
          После покупателей система проверит остаток. Если он ниже порога N — автоматически
          закажет M штук по закупочной цене. Деньги и место проверяются как при ручной поставке.
        </div>

        <Form.Group className="mb-3" controlId="rule-store">
          <Form.Label>Магазин</Form.Label>
          <Form.Select
            value={store?.id ?? ''}
            onChange={(event) => changeStore(event.target.value)}
            disabled={busy}
          >
            {stores.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Form.Select>
        </Form.Group>

        <Form.Group className="mb-3" controlId="rule-product">
          <Form.Label>Товар</Form.Label>
          <Form.Select
            value={productId}
            onChange={(event) => {
              setProductId(event.target.value);
              setError(null);
            }}
            disabled={busy}
          >
            {products.map((item) => (
              <option key={item.id} value={item.id}>
                {item.emoji} {item.name} — закупка {formatMoney(item.defaultPurchasePrice)}
              </option>
            ))}
          </Form.Select>
        </Form.Group>

        <Row className="g-2">
          <Col xs={6}>
            <Form.Group controlId="rule-threshold">
              <Form.Label>Порог N, шт.</Form.Label>
              <Form.Control
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={threshold}
                onChange={(event) => {
                  setThreshold(sanitizeNumber(event.target.value));
                  setError(null);
                }}
                disabled={busy}
              />
              <Form.Text muted>Заказать, если остаток меньше N.</Form.Text>
            </Form.Group>
          </Col>
          <Col xs={6}>
            <Form.Group controlId="rule-order-qty">
              <Form.Label>Заказать M, шт.</Form.Label>
              <Form.Control
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={orderQty}
                onChange={(event) => {
                  setOrderQty(sanitizeNumber(event.target.value));
                  setError(null);
                }}
                disabled={busy}
              />
              <Form.Text muted>
                Максимум {store ? store.capacity : 0} шт. за раз.
              </Form.Text>
            </Form.Group>
          </Col>
        </Row>

        <div className="border rounded bg-light p-3 mt-3 small">
          <div className="d-flex justify-content-between">
            <span>Сейчас на складе</span>
            <span className="fw-semibold">{stock} шт.</span>
          </div>
          <div className="d-flex justify-content-between">
            <span>Стоимость одной закупки</span>
            <span className="fw-semibold">
              {product
                ? `${formatMoney(product.defaultPurchasePrice)} × ${orderValue || 0}`
                : '—'}
            </span>
          </div>
          <div className="d-flex justify-content-between">
            <span>Будет заказано</span>
            <span className="fw-semibold">{orderValue || 0} шт.</span>
          </div>
        </div>

        {product && thresholdValue > stock ? (
          <Alert variant="info" className="py-2 mt-3 mb-0">
            Остаток уже ниже порога: правило сработает в следующий день, если хватит денег и места.
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="danger" className="py-2 mt-3 mb-0">
            {error}
          </Alert>
        ) : null}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onHide} disabled={busy}>
          Отмена
        </Button>
        <Button variant="primary" onClick={() => void submit()} disabled={busy || !product}>
          {busy ? (
            <>
              <Spinner animation="border" size="sm" className="me-2" />
              Сохраняем…
            </>
          ) : mode === 'edit' ? (
            'Сохранить правило'
          ) : (
            'Создать правило'
          )}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
