import { useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Row, Spinner } from 'react-bootstrap';
import {
  STAGES,
  computeReport,
  formatMoney,
  getAvailableProducts,
  totalStockQty,
} from '../../domain';
import type { DaySummary } from '../../domain';
import { useGameStore } from '../../store/gameStore';
import { useToast } from '../ToastProvider';
import { KpiCards } from '../components/KpiCards';
import { PurchaseModal } from '../components/PurchaseModal';
import { SellModal } from '../components/SellModal';
import { SimulationModal } from '../components/SimulationModal';
import { StoreScene } from '../components/StoreScene';
import { StoreSelect } from '../components/StoreSelect';
import { WithdrawModal } from '../components/WithdrawModal';

interface WorldTabProps {
  storeId: string;
  onStoreChange: (storeId: string) => void;
}

/** Вкладка «Мир»: сцена магазина, KPI и базовый цикл (поставка, продажа, следующий день). */
export function WorldTab({ storeId, onStoreChange }: WorldTabProps) {
  const stores = useGameStore((state) => state.stores);
  const store = stores.find((item) => item.id === storeId) ?? stores[0];
  const day = useGameStore((state) => state.day);
  const withdrawn = useGameStore((state) => state.player.cashWithdrawn);
  const operations = useGameStore((state) => state.operations);
  const advanceDay = useGameStore((state) => state.advanceDay);
  const notify = useToast();

  const [showPurchase, setShowPurchase] = useState(false);
  const [showSell, setShowSell] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [showSimulation, setShowSimulation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastDay, setLastDay] = useState<DaySummary | null>(null);

  const report = useMemo(
    () => computeReport(operations, store ? { storeId: store.id } : undefined),
    [operations, store],
  );

  if (!store) return null;

  const stage = STAGES[store.stage];
  const products = getAvailableProducts(store.stage);
  const outOfStock = products.filter((product) => (store.inventory[product.id]?.qty ?? 0) <= 0);
  const stock = totalStockQty(store);
  const freeSpace = Math.max(0, store.capacity - stock);

  const nextDay = async () => {
    setBusy(true);
    const res = await advanceDay();
    setBusy(false);
    if (res.ok) {
      setLastDay(res.data ?? null);
      const cashAfter =
        useGameStore.getState().stores.find((s) => s.id === store.id)?.cash ?? 0;
      notify({
        variant: 'success',
        title: `День ${res.data?.day ?? day + 1} завершён`,
        body: `${res.message}\nВ кассе после дня: ${formatMoney(cashAfter)}`,
      });
      return;
    }
    notify({ variant: 'danger', title: 'Не удалось завершить день', body: res.message });
  };

  return (
    <div className="d-grid gap-3">
      <KpiCards
        cash={store.cash}
        withdrawn={withdrawn}
        day={day}
        report={report}
      />

      <Row className="g-3">
        <Col lg={7} xl={8}>
          <StoreScene store={store} day={day} />
        </Col>

        <Col lg={5} xl={4}>
          <Card className="shadow-sm h-100">
            <Card.Body className="d-flex flex-column gap-2">
              <StoreSelect
                stores={stores}
                value={store.id}
                onChange={onStoreChange}
                id="world-store"
              />
              <div>
                <h2 className="h5 mb-1">Управление магазином</h2>
                <div className="text-secondary small">{stage.description}</div>
              </div>

              <Button
                size="lg"
                variant="success"
                className="w-100"
                onClick={() => void nextDay()}
                disabled={busy}
              >
                {busy ? (
                  <>
                    <Spinner animation="border" size="sm" className="me-2" />
                    Открываем день…
                  </>
                ) : (
                  '▶ Следующий день'
                )}
              </Button>
              <Button
                variant="outline-primary"
                className="w-100"
                onClick={() => setShowPurchase(true)}
                disabled={busy}
              >
                🚚 Принять поставку
              </Button>
              <Button
                variant="outline-warning"
                className="w-100"
                onClick={() => setShowSell(true)}
                disabled={busy}
              >
                🛍️ Продать товар
              </Button>
              <Button
                variant="outline-dark"
                className="w-100"
                onClick={() => setShowWithdraw(true)}
                disabled={busy || store.cash <= 0}
                title={store.cash <= 0 ? 'В кассе нет денег' : 'Перевести деньги магазина игроку'}
              >
                💸 Забрать деньги
              </Button>
              <Button
                variant="outline-success"
                className="w-100"
                onClick={() => setShowSimulation(true)}
                disabled={busy}
              >
                ⏩ Симулировать дни
              </Button>

              <div className="d-flex justify-content-between small text-secondary mt-1">
                <span>Свободно места</span>
                <span className="fw-semibold">{freeSpace} шт.</span>
              </div>

              {stock === 0 ? (
                <Alert variant="warning" className="py-2 mb-0 small">
                  Витрина пуста. Примите поставку — иначе покупатели уйдут без покупок.
                </Alert>
              ) : outOfStock.length > 0 ? (
                <Alert variant="warning" className="py-2 mb-0 small">
                  Закончились: {outOfStock.map((product) => product.name).join(', ')}.
                </Alert>
              ) : null}

              <div className="border-top pt-2 mt-auto">
                {lastDay ? (
                  <>
                    <div className="fw-semibold mb-2">
                      Итоги дня {lastDay.day}
                      {stores.length > 1 ? ' (вся сеть)' : ''}
                    </div>
                    <div className="d-flex justify-content-between small">
                      <span>Продано</span>
                      <span>
                        {lastDay.unitsSold} шт. · {formatMoney(lastDay.revenue)}
                      </span>
                    </div>
                    <div className="d-flex justify-content-between small">
                      <span>Упущено</span>
                      <span className={lastDay.missedUnits > 0 ? 'text-danger' : ''}>
                        {lastDay.missedUnits} шт.
                      </span>
                    </div>
                    <div className="d-flex justify-content-between small">
                      <span>Расходы</span>
                      <span>{formatMoney(lastDay.expenseTotal)}</span>
                    </div>
                    {lastDay.autoPurchases > 0 || lastDay.autoRejected > 0 ? (
                      <div className="d-flex justify-content-between small">
                        <span>Автоматизация</span>
                        <span>
                          {lastDay.autoPurchases} закупок
                          {lastDay.autoRejected > 0 ? `, ${lastDay.autoRejected} отказов` : ''}
                        </span>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="text-secondary small">
                    Нажмите «Следующий день», чтобы открыть магазин: придут покупатели, спишутся
                    аренда и зарплата.
                  </div>
                )}
              </div>
            </Card.Body>
          </Card>
        </Col>
      </Row>

      <PurchaseModal show={showPurchase} onHide={() => setShowPurchase(false)} storeId={store.id} />
      <SellModal show={showSell} onHide={() => setShowSell(false)} storeId={store.id} />
      <WithdrawModal
        show={showWithdraw}
        onHide={() => setShowWithdraw(false)}
        storeId={store.id}
      />
      <SimulationModal show={showSimulation} onHide={() => setShowSimulation(false)} />
    </div>
  );
}
