import { useEffect, useState } from 'react';
import { Alert, Button, Form, Modal, Spinner } from 'react-bootstrap';
import { PRODUCTS_BY_ID, formatMoney } from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { kopecksToInput, parseRublesToKopecks } from '../formatters';
import { useToast } from '../ToastProvider';

interface PriceModalProps {
  show: boolean;
  onHide: () => void;
  storeId: string;
  productId: string | null;
}

/** Изменение розничной цены товара (не операция журнала). */
export function PriceModal({ show, onHide, storeId, productId }: PriceModalProps) {
  const store = useGameStore((state) => state.stores.find((s) => s.id === storeId));
  const setStorePrice = useGameStore((state) => state.setStorePrice);
  const notify = useToast();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const product = productId ? PRODUCTS_BY_ID[productId] : undefined;
  const item = product && store ? store.inventory[product.id] : undefined;

  useEffect(() => {
    if (!show) return;
    setValue(item ? kopecksToInput(item.price) : '');
    setError(null);
    setBusy(false);
    // Значение берём при открытии; изменение остатков не должно затирать ввод.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, productId]);

  if (!product) return null;

  const kopecks = parseRublesToKopecks(value);
  const avgCost = item?.avgCost ?? 0;
  const margin = kopecks !== null ? kopecks - avgCost : null;
  const marginPercent =
    kopecks !== null && avgCost > 0 ? Math.round(((kopecks - avgCost) / avgCost) * 100) : null;

  const submit = async () => {
    if (kopecks === null) {
      setError('Введите цену в рублях, например 45 или 45,50');
      return;
    }
    setBusy(true);
    const res = await setStorePrice({ storeId, productId: product.id, price: kopecks });
    setBusy(false);
    if (res.ok) {
      notify({ variant: 'success', title: 'Цена изменена', body: res.message });
      onHide();
      return;
    }
    setError(res.message);
  };

  return (
    <Modal show={show} onHide={busy ? () => undefined : onHide} centered>
      <Modal.Header closeButton={!busy}>
        <Modal.Title>
          {product.emoji} Цена: {product.name}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="d-flex justify-content-between small text-secondary mb-3">
          <span>Закупка: {formatMoney(product.defaultPurchasePrice)}</span>
          <span>Средняя себестоимость: {formatMoney(avgCost)}</span>
        </div>
        <Form.Group controlId="price-value">
          <Form.Label>Розничная цена, ₽</Form.Label>
          <Form.Control
            autoFocus
            value={value}
            isInvalid={Boolean(error)}
            inputMode="decimal"
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submit();
            }}
          />
          <Form.Text muted>Два знака после запятой не обязательны: 45, 45,5, 45,50.</Form.Text>
          <Form.Control.Feedback type="invalid">{error}</Form.Control.Feedback>
        </Form.Group>

        <div className="border rounded p-3 bg-light mt-3">
          <div className="d-flex justify-content-between">
            <span>Текущая цена</span>
            <span className="fw-semibold">{formatMoney(item?.price ?? product.baseRetailPrice)}</span>
          </div>
          <div className="d-flex justify-content-between">
            <span>Новая цена</span>
            <span className="fw-semibold">{kopecks === null ? '—' : formatMoney(kopecks)}</span>
          </div>
          <div className="d-flex justify-content-between">
            <span>Наценка к себестоимости</span>
            <span className="fw-semibold">
              {margin === null ? '—' : formatMoney(margin)}
              {marginPercent !== null ? ` (${marginPercent}%)` : ''}
            </span>
          </div>
        </div>

        {margin !== null && margin < 0 ? (
          <Alert variant="warning" className="py-2 mt-3 mb-0">
            Цена ниже средней себестоимости — продажи будут уменьшать прибыль.
          </Alert>
        ) : null}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onHide} disabled={busy}>
          Отмена
        </Button>
        <Button variant="primary" onClick={() => void submit()} disabled={busy}>
          {busy ? (
            <>
              <Spinner animation="border" size="sm" className="me-2" />
              Сохраняем…
            </>
          ) : (
            'Сохранить цену'
          )}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
