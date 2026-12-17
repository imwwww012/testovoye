import { Form } from 'react-bootstrap';
import type { Store } from '../../domain';

interface StoreSelectProps {
  stores: readonly Store[];
  value: string;
  onChange: (storeId: string) => void;
  id?: string;
}

/** Переключатель магазина сети. Для одного магазина ничего не показывает. */
export function StoreSelect({ stores, value, onChange, id = 'store-select' }: StoreSelectProps) {
  if (stores.length <= 1) return null;

  return (
    <Form.Group controlId={id}>
      <Form.Label className="small text-secondary mb-1">Магазин</Form.Label>
      <Form.Select
        size="sm"
        value={value}
        aria-label="Магазин"
        onChange={(event) => onChange(event.target.value)}
      >
        {stores.map((store) => (
          <option key={store.id} value={store.id}>
            {store.name}
          </option>
        ))}
      </Form.Select>
    </Form.Group>
  );
}
