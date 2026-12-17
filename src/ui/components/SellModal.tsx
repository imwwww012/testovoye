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
} from 'react-bootstrap';
import { PRODUCTS_BY_ID, formatMoney, getAvailableProducts } from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { useToast } from '../ToastProvider';

interface SellModalProps {
  show: boolean;
  onHide: () => void;
  storeId: string;
}

function sanitizeQty(value: string): string {
  return value.replace(/\D/g, '').slice(0, 5);
}

/** Ручная продажа: выбор товара и количества по текущей розничной цене. */
export function SellModal({ show, onHide, storeId }: SellModalProps) {
  const store = useGameStore((state) => state.stores.find((s) => s.id === storeId));
  const sell = useGameStore((state) => state.sell);
  const notify = useToast();
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const products = store ? getAvailableProducts(store.stage) : [];
  const inStock = products.filter(
    (product) => (store?.inventory[product.id]?.qty ?? 0) > 0,
  );

  useEffect(() => {
    if (!show) return;
    setProductId(inStock[0]?.id ?? '');
    setQty('1');
    setBusy(false);
    setAttempted(false);
    // Список нужен только в момент открытия; дальнейшие продажи не должны сбрасывать форму.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  if (!store) return null;

  const selected = PRODUCTS_BY_ID[productId];
  const item = selected ? store.inventory[selected.id] : undefined;
  const available = item?.qty ?? 0;
  const price = item?.price ?? selected?.baseRetailPrice ?? 0;
  const parsedQty = Number(qty || '0');
  const validQty = Number.isInteger(parsedQty) && parsedQty > 0;
  const sold = validQty ? Math.min(parsedQty, available) : 0;
  const missed = validQty ? Math.max(0, parsedQty - available) : 0;
  const revenue = sold * price;

  const submit = async () => {
    setAttempted(true);
    if (!selected || !validQty) return;
    setBusy(true);
    const res = await sell({ storeId, productId: selected.id, qty: parsedQty });
    setBusy(false);
    if (res.ok) {
      notify({ variant: 'success', title: 'Продажа оформлена', body: res.message });
      onHide();
      return;
    }
    notify({ variant: 'warning', title: 'Продать не удалось', body: res.message });
  };

  return (
    <Modal show={show} onHide={busy ? () => undefined : onHide} centered>
      <Modal.Header closeButton={!busy}>
        <Modal.Title>🛍️ Продать товар</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {inStock.length === 0 ? (
          <Alert variant="warning" className="mb-0">
            На витрине нет товаров. Сначала примите поставку — продавать пока нечего.
          </Alert>
        ) : (
          <>
            <Form.Group className="mb-3" controlId="sell-product">
              <Form.Label>Товар</Form.Label>
              <Form.Select
                value={productId}
                onChange={(event) => {
                  setProductId(event.target.value);
                  setQty('1');
                  setAttempted(false);
                }}
              >
                {inStock.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.emoji} {product.name} — {store.inventory[product.id]?.qty ?? 0} шт. по{' '}
                    {formatMoney(store.inventory[product.id]?.price ?? product.baseRetailPrice)}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>

            <Row className="g-2 align-items-end">
              <Col xs={7}>
                <Form.Group controlId="sell-qty">
                  <Form.Label>Количество</Form.Label>
                  <Form.Control
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    value={qty}
                    onChange={(event) => setQty(sanitizeQty(event.target.value))}
                  />
                </Form.Group>
              </Col>
              <Col xs={5} className="d-grid">
                <Button
                  variant="outline-secondary"
                  onClick={() => setQty(String(Math.max(1, available)))}
                  disabled={available <= 0}
                >
                  Всё ({available})
                </Button>
              </Col>
            </Row>

            <div className="border rounded p-3 bg-light mt-3">
              <div className="d-flex justify-content-between">
                <span>В наличии</span>
                <span className="fw-semibold">{available} шт.</span>
              </div>
              <div className="d-flex justify-content-between">
                <span>Розничная цена</span>
                <span className="fw-semibold">{formatMoney(price)}</span>
              </div>
              <div className="d-flex justify-content-between">
                <span>Будет продано</span>
                <span className="fw-semibold">
                  {sold} шт. <Badge bg="success">{formatMoney(revenue)}</Badge>
                </span>
              </div>
              {missed > 0 ? (
                <div className="d-flex justify-content-between text-danger">
                  <span>Упущенные продажи</span>
                  <span className="fw-semibold">{missed} шт.</span>
                </div>
              ) : null}
            </div>

            {missed > 0 ? (
              <Alert variant="warning" className="py-2 mt-3 mb-0">
                Товара не хватит на весь заказ: {missed} шт. покупатели не получат. Это будет
                записано как MISSED_SALE.
              </Alert>
            ) : null}
            {attempted && !validQty ? (
              <Alert variant="danger" className="py-2 mt-3 mb-0">
                Количество должно быть целым положительным числом.
              </Alert>
            ) : null}
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onHide} disabled={busy}>
          Отмена
        </Button>
        <Button
          variant="warning"
          onClick={() => void submit()}
          disabled={busy || inStock.length === 0}
        >
          {busy ? (
            <>
              <Spinner animation="border" size="sm" className="me-2" />
              Продаём…
            </>
          ) : (
            `Продать${sold > 0 ? ` на ${formatMoney(revenue)}` : ''}`
          )}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
