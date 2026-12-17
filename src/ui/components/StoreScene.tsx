import { Badge, Card, ProgressBar } from 'react-bootstrap';
import {
  STAGES,
  formatMoney,
  getAvailableProducts,
  totalStockQty,
} from '../../domain';
import type { Store } from '../../domain';
import { formatPercent } from '../formatters';

interface StoreSceneProps {
  store: Store;
  day: number;
}

const CUSTOMERS = ['🧑', '👩', '👨', '🧓', '👧', '🧔'];

/** Игровая сцена: вывеска, витрина с остатками и очередь покупателей. */
export function StoreScene({ store, day }: StoreSceneProps) {
  const stage = STAGES[store.stage];
  const products = getAvailableProducts(store.stage);
  const stock = totalStockQty(store);
  const fill = store.capacity > 0 ? Math.min(1, stock / store.capacity) : 0;
  const emptyProducts = products.filter(
    (product) => (store.inventory[product.id]?.qty ?? 0) <= 0,
  );

  return (
    <Card className="game-scene border-0 shadow-sm">
      <div className="game-scene__sign">
        <div>
          <div className="game-scene__title">
            {stage.emoji} {store.name}
          </div>
          <div className="text-secondary small">
            {stage.title} · день {day}
          </div>
        </div>
        <div className="d-flex align-items-center gap-2">
          <Badge bg="dark">Витрина: {stock} / {store.capacity} шт.</Badge>
          <Badge bg={fill > 0.6 ? 'success' : fill > 0 ? 'warning' : 'secondary'}>
            {formatPercent(fill)} заполнено
          </Badge>
        </div>
      </div>

      <div className="game-scene__awning" aria-hidden="true" />

      <Card.Body className="game-scene__body">
        <div className="game-scene__shelves">
          {products.map((product) => {
            const item = store.inventory[product.id];
            const qty = item?.qty ?? 0;
            const price = item?.price ?? product.baseRetailPrice;
            const isEmpty = qty <= 0;
            return (
              <div
                key={product.id}
                className={`product-tile${isEmpty ? ' product-tile--empty' : ''}`}
              >
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <span className="product-tile__emoji" aria-hidden="true">
                    {product.emoji}
                  </span>
                  <Badge bg={isEmpty ? 'secondary' : 'success'} className="product-tile__qty">
                    {qty} шт.
                  </Badge>
                </div>
                <div className="product-tile__name mt-1">{product.name}</div>
                <div className="text-secondary small">{formatMoney(price)}</div>
              </div>
            );
          })}
        </div>

        <div className="game-scene__counter">
          <div>
            <div className="text-secondary small mb-1">Очередь покупателей</div>
            <div className="customer-queue" aria-hidden="true">
              {CUSTOMERS.map((face, index) => (
                <span key={`${face}-${index}`} className="customer">
                  {face}
                </span>
              ))}
            </div>
          </div>
          <div className="game-scene__stock-bar">
            <div className="d-flex justify-content-between small text-secondary mb-1">
              <span>Заполненность витрины</span>
              <span>
                {stock} / {store.capacity}
              </span>
            </div>
            <ProgressBar
              now={Math.round(fill * 100)}
              variant={fill > 0.6 ? 'success' : fill > 0 ? 'warning' : 'secondary'}
              aria-label="Заполненность витрины"
            />
            {emptyProducts.length > 0 ? (
              <div className="small text-danger mt-1">
                Пусто: {emptyProducts.map((p) => p.name).join(', ')}
              </div>
            ) : (
              <div className="small text-success mt-1">Все товары в наличии</div>
            )}
          </div>
        </div>

        <div className="text-secondary small mt-2">
          Продажа идёт по розничной цене. Не хватило товара — покупатель уходит, а
          упущенная продажа попадает в журнал и влияет на адаптацию спроса.
        </div>
      </Card.Body>
    </Card>
  );
}
