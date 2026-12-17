import { useEffect, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Col,
  Form,
  Modal,
  Row,
  Spinner,
  Table,
} from 'react-bootstrap';
import {
  PRODUCTS_BY_ID,
  formatMoney,
  getAvailableProducts,
  maxAffordableOrder,
  totalStockQty,
} from '../../domain';
import type { OrderItem } from '../../domain';
import { toDomainState, useGameStore } from '../../store/gameStore';
import { useToast } from '../ToastProvider';

interface PurchaseModalProps {
  show: boolean;
  onHide: () => void;
  storeId: string;
}

function sanitizeQty(value: string): string {
  return value.replace(/\D/g, '').slice(0, 5);
}

/** Форма поставки: количество по товарам, стоимость, остаток денег и места. */
export function PurchaseModal({ show, onHide, storeId }: PurchaseModalProps) {
  const store = useGameStore((state) => state.stores.find((s) => s.id === storeId));
  const purchase = useGameStore((state) => state.purchase);
  const notify = useToast();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (show) {
      setQty({});
      setAttempted(false);
      setBusy(false);
    }
  }, [show]);

  if (!store) return null;

  const products = getAvailableProducts(store.stage);
  const stock = totalStockQty(store);
  const freeSpace = Math.max(0, store.capacity - stock);

  const items: OrderItem[] = [];
  for (const product of products) {
    const value = qty[product.id] ?? '';
    if (!value) continue;
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed > 0) {
      items.push({ productId: product.id, qty: parsed });
    }
  }
  const totalQty = items.reduce((sum, item) => sum + item.qty, 0);
  const totalCost = items.reduce(
    (sum, item) => sum + item.qty * PRODUCTS_BY_ID[item.productId]!.defaultPurchasePrice,
    0,
  );
  const overBudget = totalCost > store.cash;
  const overSpace = totalQty > freeSpace;
  const cashAfter = store.cash - totalCost;
  const spaceAfter = freeSpace - totalQty;

  const setProductQty = (productId: string, value: string) => {
    setQty((prev) => ({ ...prev, [productId]: sanitizeQty(value) }));
  };

  const fillMaximum = () => {
    if (items.length === 0) {
      notify({
        variant: 'info',
        title: 'Сначала укажите количество',
        body: 'Введите желаемое количество хотя бы для одного товара — кнопка уменьшит заказ до доступной суммы и свободного места.',
      });
      return;
    }
    const domainState = toDomainState(useGameStore.getState());
    const max = maxAffordableOrder(domainState, storeId, items);
    if (max.items.length === 0) {
      notify({
        variant: 'warning',
        title: 'Максимум не помещается',
        body: 'На доступную сумму и свободное место не помещается ни одна единица товара.',
      });
      return;
    }
    const next: Record<string, string> = {};
    for (const item of max.items) next[item.productId] = String(item.qty);
    setQty(next);
    setAttempted(false);
  };

  const submit = async () => {
    setAttempted(true);
    if (items.length === 0) return;
    setBusy(true);
    const res = await purchase({ storeId, items });
    setBusy(false);
    if (res.ok) {
      notify({ variant: 'success', title: 'Поставка принята', body: res.message });
      setQty({});
      setAttempted(false);
      onHide();
      return;
    }
    notify({
      variant: res.code === 'INSUFFICIENT_FUNDS' ? 'warning' : 'danger',
      title: 'Поставка отклонена',
      body: res.message,
    });
  };

  return (
    <Modal show={show} onHide={busy ? () => undefined : onHide} size="lg" scrollable centered>
      <Modal.Header closeButton={!busy}>
        <Modal.Title>🚚 Принять поставку</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Row className="g-2 mb-3">
          <Col xs={6} md={4}>
            <div className="small text-secondary">В кассе</div>
            <div className="fw-semibold">{formatMoney(store.cash)}</div>
          </Col>
          <Col xs={6} md={4}>
            <div className="small text-secondary">Свободно места</div>
            <div className="fw-semibold">
              {freeSpace} / {store.capacity} шт.
            </div>
          </Col>
          <Col xs={12} md={4}>
            <div className="small text-secondary">Закупка</div>
            <div className="fw-semibold">по ценам поставщика</div>
          </Col>
        </Row>

        <Table responsive size="sm" className="mb-3 align-middle">
          <thead>
            <tr>
              <th>Товар</th>
              <th className="text-end">Закупка</th>
              <th className="text-end">Остаток</th>
              <th style={{ width: 140 }}>Заказать, шт.</th>
            </tr>
          </thead>
          <tbody>
            {products.map((product) => {
              const item = store.inventory[product.id];
              return (
                <tr key={product.id}>
                  <td>
                    <span className="me-2" aria-hidden="true">
                      {product.emoji}
                    </span>
                    {product.name}
                  </td>
                  <td className="text-end text-nowrap">
                    {formatMoney(product.defaultPurchasePrice)}
                  </td>
                  <td className="text-end">
                    <Badge bg={(item?.qty ?? 0) > 0 ? 'success' : 'secondary'}>
                      {item?.qty ?? 0} шт.
                    </Badge>
                  </td>
                  <td>
                    <Form.Control
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      aria-label={`Количество: ${product.name}`}
                      value={qty[product.id] ?? ''}
                      placeholder="0"
                      onChange={(event) => setProductQty(product.id, event.target.value)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>

        {overBudget ? (
          <Alert variant="warning" className="py-2">
            Не хватает денег: нужно {formatMoney(totalCost)}, в кассе {formatMoney(store.cash)}.
            Не хватает {formatMoney(totalCost - store.cash)}. Заказ будет отклонён целиком.
          </Alert>
        ) : null}
        {overSpace ? (
          <Alert variant="warning" className="py-2">
            Не хватает места: свободно {freeSpace} шт., в заказе {totalQty} шт.
          </Alert>
        ) : null}
        {attempted && items.length === 0 ? (
          <Alert variant="danger" className="py-2">
            Добавьте хотя бы один товар к поставке.
          </Alert>
        ) : null}

        <div className="border rounded p-3 bg-light">
          <div className="d-flex justify-content-between">
            <span>Позиций в заказе</span>
            <span className="fw-semibold">{items.length}</span>
          </div>
          <div className="d-flex justify-content-between">
            <span>Всего единиц</span>
            <span className="fw-semibold">{totalQty} шт.</span>
          </div>
          <div className="d-flex justify-content-between">
            <span>Стоимость поставки</span>
            <span className="fw-semibold">{formatMoney(totalCost)}</span>
          </div>
          <div className="d-flex justify-content-between">
            <span>Остаток в кассе после</span>
            <span className={`fw-semibold ${cashAfter < 0 ? 'text-danger' : ''}`}>
              {formatMoney(cashAfter)}
            </span>
          </div>
          <div className="d-flex justify-content-between">
            <span>Свободно места после</span>
            <span className={`fw-semibold ${spaceAfter < 0 ? 'text-danger' : ''}`}>
              {spaceAfter} шт.
            </span>
          </div>
        </div>
      </Modal.Body>
      <Modal.Footer className="d-flex flex-wrap gap-2">
        <Button variant="outline-secondary" onClick={onHide} disabled={busy}>
          Отмена
        </Button>
        <Button variant="outline-primary" onClick={fillMaximum} disabled={busy}>
          Максимум на доступную сумму
        </Button>
        <Button variant="primary" onClick={() => void submit()} disabled={busy}>
          {busy ? (
            <>
              <Spinner animation="border" size="sm" className="me-2" />
              Заказываем…
            </>
          ) : (
            `Принять поставку${items.length > 0 ? ` на ${formatMoney(totalCost)}` : ''}`
          )}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
