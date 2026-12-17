import { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Form,
  InputGroup,
  ProgressBar,
  Row,
  Table,
} from 'react-bootstrap';
import {
  PRODUCTS,
  STAGES,
  formatMoney,
  getAvailableProducts,
  inventoryValueAtCost,
  totalStockQty,
} from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { PriceModal } from '../components/PriceModal';
import { StoreSelect } from '../components/StoreSelect';
import { formatPercent } from '../formatters';

type StockFilter = 'all' | 'in' | 'out';

interface ProductsTabProps {
  storeId: string;
  onStoreChange: (storeId: string) => void;
}

/** Вкладка «Товары и склад»: остатки, себестоимость, цены, поиск и фильтры. */
export function ProductsTab({ storeId, onStoreChange }: ProductsTabProps) {
  const stores = useGameStore((state) => state.stores);
  const store = stores.find((item) => item.id === storeId) ?? stores[0];
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [editingProductId, setEditingProductId] = useState<string | null>(null);

  const products = useMemo(
    () => (store ? getAvailableProducts(store.stage) : []),
    [store],
  );

  const rows = useMemo(() => {
    if (!store) return [];
    const query = search.trim().toLowerCase();
    return products
      .map((product) => {
        const item = store.inventory[product.id] ?? {
          qty: 0,
          avgCost: 0,
          price: product.baseRetailPrice,
        };
        return { product, item };
      })
      .filter(({ product }) => {
        if (!query) return true;
        return (
          product.name.toLowerCase().includes(query) ||
          product.category.toLowerCase().includes(query)
        );
      })
      .filter(({ item }) => {
        if (filter === 'in') return item.qty > 0;
        if (filter === 'out') return item.qty <= 0;
        return true;
      });
  }, [store, products, search, filter]);

  if (!store) return null;

  const stage = STAGES[store.stage];
  const stock = totalStockQty(store);
  const fill = store.capacity > 0 ? Math.min(1, stock / store.capacity) : 0;
  const inventoryValue = inventoryValueAtCost(store);
  const retailValue = products.reduce((sum, product) => {
    const item = store.inventory[product.id];
    return sum + (item?.qty ?? 0) * (item?.price ?? product.baseRetailPrice);
  }, 0);
  const marginValue = retailValue - inventoryValue;
  const marginPercent = inventoryValue > 0 ? marginValue / inventoryValue : null;

  const availableIds = new Set(products.map((product) => product.id));
  const lockedProducts = PRODUCTS.filter((product) => !availableIds.has(product.id));
  const nextLocked = lockedProducts[0];
  const totalInStock = products.filter(
    (product) => (store.inventory[product.id]?.qty ?? 0) > 0,
  ).length;

  return (
    <div className="d-grid gap-3">
      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
            <div>
              <h2 className="h4 mb-1">Товары и склад</h2>
              <div className="text-secondary small">
                {stage.emoji} {stage.title} · доступно {products.length} из {PRODUCTS.length} товаров
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <Badge bg="dark">На складе: {stock} / {store.capacity} шт.</Badge>
              <Badge bg={totalInStock === products.length ? 'success' : 'warning'}>
                В наличии: {totalInStock} из {products.length}
              </Badge>
            </div>
          </div>

          {stores.length > 1 ? (
            <Row className="g-2 mb-2">
              <Col xs={12} md={4}>
                <StoreSelect
                  stores={stores}
                  value={store.id}
                  onChange={onStoreChange}
                  id="products-store"
                />
              </Col>
            </Row>
          ) : null}

          <ProgressBar
            now={Math.round(fill * 100)}
            variant={fill > 0.6 ? 'success' : fill > 0 ? 'warning' : 'secondary'}
            className="mb-3"
            aria-label="Заполненность склада"
          />

          <Row className="g-2 mb-3">
            <Col md={6}>
              <Form.Label htmlFor="product-search" className="small text-secondary">
                Поиск по названию или категории
              </Form.Label>
              <InputGroup>
                <InputGroup.Text aria-hidden="true">🔍</InputGroup.Text>
                <Form.Control
                  id="product-search"
                  value={search}
                  placeholder="Например, хлеб или напитки"
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search ? (
                  <Button variant="outline-secondary" onClick={() => setSearch('')}>
                    Сбросить
                  </Button>
                ) : null}
              </InputGroup>
            </Col>
            <Col xs={7} md={3}>
              <Form.Label htmlFor="product-filter" className="small text-secondary">
                Наличие
              </Form.Label>
              <Form.Select
                id="product-filter"
                value={filter}
                onChange={(event) => setFilter(event.target.value as StockFilter)}
              >
                <option value="all">Все товары</option>
                <option value="in">В наличии</option>
                <option value="out">Нет в наличии</option>
              </Form.Select>
            </Col>
            <Col xs={5} md={3}>
              <Form.Label className="small text-secondary d-block">Строк в таблице</Form.Label>
              <div className="form-control-plaintext fw-semibold">{rows.length}</div>
            </Col>
          </Row>

          <Table responsive hover className="mb-0 align-middle">
            <thead>
              <tr>
                <th>Товар</th>
                <th className="text-end">Остаток</th>
                <th className="text-end">Себестоимость</th>
                <th className="text-end">Розничная цена</th>
                <th className="text-end">Наценка</th>
                <th className="text-end">Стоимость остатка</th>
                <th aria-label="Действия" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ product, item }) => {
                const margin = item.price - item.avgCost;
                const marginPct =
                  item.avgCost > 0 ? Math.round((margin / item.avgCost) * 100) : null;
                return (
                  <tr key={product.id}>
                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <span className="fs-5" aria-hidden="true">
                          {product.emoji}
                        </span>
                        <div>
                          <div className="fw-semibold">{product.name}</div>
                          <div className="text-secondary small">{product.category}</div>
                        </div>
                      </div>
                    </td>
                    <td className="text-end">
                      <Badge bg={item.qty > 0 ? 'success' : 'secondary'}>{item.qty} шт.</Badge>
                    </td>
                    <td className="text-end text-nowrap">{formatMoney(item.avgCost)}</td>
                    <td className="text-end text-nowrap fw-semibold">{formatMoney(item.price)}</td>
                    <td className="text-end text-nowrap">
                      {item.avgCost > 0 ? (
                        <span className={margin < 0 ? 'text-danger' : 'text-success'}>
                          {formatMoney(margin)}
                          {marginPct !== null ? ` (${marginPct}%)` : ''}
                        </span>
                      ) : (
                        <span className="text-secondary">—</span>
                      )}
                    </td>
                    <td className="text-end text-nowrap">
                      {formatMoney(item.qty * item.avgCost)}
                    </td>
                    <td className="text-end">
                      <Button
                        size="sm"
                        variant="outline-secondary"
                        onClick={() => setEditingProductId(product.id)}
                      >
                        Изменить цену
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center text-secondary py-4">
                    Ничего не найдено. Измените запрос или фильтр наличия.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </Table>
        </Card.Body>
      </Card>

      <Row className="g-2">
        <Col xs={6} md={3}>
          <Card className="h-100 border-0 bg-light">
            <Card.Body className="py-2">
              <div className="small text-secondary">Единиц на складе</div>
              <div className="fw-semibold">{stock} шт.</div>
            </Card.Body>
          </Card>
        </Col>
        <Col xs={6} md={3}>
          <Card className="h-100 border-0 bg-light">
            <Card.Body className="py-2">
              <div className="small text-secondary">Склад по себестоимости</div>
              <div className="fw-semibold">{formatMoney(inventoryValue)}</div>
            </Card.Body>
          </Card>
        </Col>
        <Col xs={6} md={3}>
          <Card className="h-100 border-0 bg-light">
            <Card.Body className="py-2">
              <div className="small text-secondary">Склад по розничным ценам</div>
              <div className="fw-semibold">{formatMoney(retailValue)}</div>
            </Card.Body>
          </Card>
        </Col>
        <Col xs={6} md={3}>
          <Card className="h-100 border-0 bg-light">
            <Card.Body className="py-2">
              <div className="small text-secondary">Потенциальная наценка</div>
              <div className="fw-semibold">
                {formatMoney(marginValue)}
                {marginPercent !== null ? ` (${formatPercent(marginPercent)})` : ''}
              </div>
            </Card.Body>
          </Card>
        </Col>
      </Row>

      {nextLocked ? (
        <Alert variant="info" className="mb-0">
          Ещё {lockedProducts.length} товаров откроются на следующих этапах. Ближайшие — на этапе
          «{STAGES[nextLocked.minStage].title}»: {lockedProducts
            .filter((product) => product.minStage === nextLocked.minStage)
            .map((product) => `${product.emoji} ${product.name}`)
            .join(', ')}
          .
        </Alert>
      ) : null}

      <PriceModal
        show={editingProductId !== null}
        productId={editingProductId}
        storeId={store.id}
        onHide={() => setEditingProductId(null)}
      />
    </div>
  );
}
