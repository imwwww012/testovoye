import { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Form,
  Modal,
  ProgressBar,
  Row,
  Spinner,
  Table,
} from 'react-bootstrap';
import {
  STAGES,
  formatMoney,
  getGrowthStatus,
  type GrowthStatus,
} from '../../domain';
import { toDomainState, useGameStore } from '../../store/gameStore';
import { pluralRu } from '../formatters';
import {
  buildGrowthRequirements,
  buildNetworkRows,
  buildStageCards,
  formatProductList,
  summarizeNetwork,
  type StageCardStatus,
} from '../growth';
import { useToast } from '../ToastProvider';

interface GrowthTabProps {
  /** Открыть выбранный магазин на вкладке «Мир». */
  onManageStore: (storeId: string) => void;
}

const STAGE_BADGES: Record<StageCardStatus, { bg: string; label: string }> = {
  reached: { bg: 'secondary', label: '✔ Пройден' },
  current: { bg: 'success', label: 'Текущий этап' },
  next: { bg: 'primary', label: 'Следующий этап' },
  locked: { bg: 'light', label: 'Закрыт' },
};

function storeReachedLabel(day: number | null): string | null {
  if (day === null) return null;
  return day === 0 ? 'старт' : `день ${day}`;
}

/** Вкладка «Рост»: условия перехода, возможности этапов и магазины сети. */
export function GrowthTab({ onManageStore }: GrowthTabProps) {
  const game = useGameStore();
  const upgradeStage = useGameStore((state) => state.upgradeStage);
  const openNewStore = useGameStore((state) => state.openNewStore);
  const notify = useToast();

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [openStoreOpen, setOpenStoreOpen] = useState(false);
  const [openStoreBusy, setOpenStoreBusy] = useState(false);
  const [newStoreName, setNewStoreName] = useState('');

  const growth = useMemo<GrowthStatus>(
    () => getGrowthStatus(toDomainState(game)),
    [game],
  );
  const requirements = useMemo(() => buildGrowthRequirements(growth), [growth]);
  const stageCards = useMemo(
    () => buildStageCards(growth, game.stageProgress.upgradedAt),
    [growth, game.stageProgress.upgradedAt],
  );
  const networkRows = useMemo(
    () => buildNetworkRows(game.stores, game.operations, game.automationRules),
    [game.stores, game.operations, game.automationRules],
  );
  const network = useMemo(() => summarizeNetwork(networkRows), [networkRows]);

  const nextCard = growth.nextStage
    ? stageCards.find((card) => card.stage === growth.nextStage) ?? null
    : null;
  const currentCfg = STAGES[growth.currentStage];
  const doUpgrade = async () => {
    setUpgradeBusy(true);
    const res = await upgradeStage();
    setUpgradeBusy(false);
    if (!res.ok) {
      notify({ variant: 'danger', title: 'Переход не выполнен', body: res.message });
      return;
    }
    setUpgradeOpen(false);
    notify({
      variant: 'success',
      title: res.data ? `Открыт этап «${STAGES[res.data.to].title}»` : 'Этап пройден',
      body: res.message,
    });
  };

  const startOpenStore = () => {
    setNewStoreName('');
    setOpenStoreOpen(true);
  };

  const confirmOpenStore = async () => {
    setOpenStoreBusy(true);
    const res = await openNewStore(newStoreName.trim() || undefined);
    setOpenStoreBusy(false);
    if (!res.ok) {
      notify({ variant: 'danger', title: 'Магазин не открыт', body: res.message });
      return;
    }
    setOpenStoreOpen(false);
    setNewStoreName('');
    notify({ variant: 'success', title: 'Новый магазин открыт', body: res.message });
  };

  const openStoreCost = growth.chain.newStoreCost ?? 0;
  const upgradeCost = growth.upgradeCost ?? 0;

  return (
    <div className="d-grid gap-3">
      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
            <div>
              <h2 className="h4 mb-1">Рост бизнеса</h2>
              <div className="text-secondary small" style={{ maxWidth: 780 }}>
                Пройдите путь от ларька до торговой сети. Переход стоит денег, требует накопленной
                прибыли и сыгранных дней; после перехода открываются товары, вместимость и новые
                возможности.
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <Badge bg="dark">
                {currentCfg.emoji} {currentCfg.title}
              </Badge>
              <Badge bg="secondary">
                День {growth.day} · прибыль {formatMoney(growth.cumulativeProfit)}
              </Badge>
            </div>
          </div>

          <Row className="g-2 g-lg-3 mt-1">
            {stageCards.map((card) => {
              const badge = STAGE_BADGES[card.status];
              const reached = storeReachedLabel(card.reachedDay);
              return (
                <Col key={card.stage} xs={12} md={4}>
                  <Card
                    className={`h-100 ${
                      card.status === 'current'
                        ? 'border-success border-2 shadow-sm'
                        : card.status === 'next'
                          ? 'border-primary'
                          : card.status === 'locked'
                            ? 'bg-light'
                            : ''
                    }`}
                  >
                    <Card.Body className="d-flex flex-column gap-2">
                      <div className="d-flex justify-content-between align-items-start gap-2">
                        <div className="fw-semibold">
                          <span aria-hidden="true">{card.emoji}</span> {card.title}
                        </div>
                        <Badge bg={badge.bg} className={badge.bg === 'light' ? 'text-dark' : ''}>
                          {badge.label}
                        </Badge>
                      </div>
                      <div className="small text-secondary">{card.description}</div>
                      <div className="small">
                        <div className="d-flex justify-content-between gap-2">
                          <span className="text-secondary">Товаров</span>
                          <span className="fw-semibold">{card.productCount}</span>
                        </div>
                        <div className="d-flex justify-content-between gap-2">
                          <span className="text-secondary">Вместимость</span>
                          <span className="fw-semibold">{card.capacity} шт.</span>
                        </div>
                        <div className="d-flex justify-content-between gap-2">
                          <span className="text-secondary">Расходы в день</span>
                          <span className="fw-semibold">
                            {formatMoney(card.dailyRent + card.dailySalary)}
                          </span>
                        </div>
                      </div>
                      {card.newProducts.length > 0 ? (
                        <div className="small">
                          <span className="text-secondary">Товары этапа: </span>
                          {formatProductList(card.newProducts)}
                        </div>
                      ) : null}
                      {reached ? (
                        <div className="small text-success mt-auto">Открыт: {reached}</div>
                      ) : null}
                    </Card.Body>
                  </Card>
                </Col>
              );
            })}
          </Row>
        </Card.Body>
      </Card>

      <Row className="g-3">
        <Col lg={7}>
          <Card className="shadow-sm h-100">
            <Card.Body>
              {growth.nextStage ? (
                <>
                  <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                    <div>
                      <h3 className="h5 mb-1">
                        Следующий этап: {growth.nextEmoji} {growth.nextTitle}
                      </h3>
                      <div className="text-secondary small">
                        Выполните все условия, затем оплатите расширение из кассы основного магазина.
                      </div>
                    </div>
                    <Badge bg={growth.canUpgrade ? 'success' : 'warning'}>
                      {growth.canUpgrade ? 'Готово к переходу' : 'Есть невыполненные условия'}
                    </Badge>
                  </div>

                  <div className="d-grid gap-3">
                    {requirements.map((requirement) => (
                      <div key={requirement.key}>
                        <div className="d-flex flex-wrap justify-content-between gap-2 small">
                          <span className="fw-semibold">
                            {requirement.done ? '✔ ' : ''}
                            {requirement.label}
                          </span>
                          <span className={requirement.done ? 'text-success' : 'text-secondary'}>
                            {requirement.currentLabel} из {requirement.targetLabel}
                          </span>
                        </div>
                        <ProgressBar
                          now={Math.round(requirement.progress * 100)}
                          variant={requirement.done ? 'success' : 'primary'}
                          className="mt-1"
                          aria-label={`${requirement.label}: ${requirement.currentLabel} из ${requirement.targetLabel}`}
                        />
                        <div className="small text-secondary mt-1">{requirement.hint}</div>
                      </div>
                    ))}
                  </div>

                  {growth.blockers.length > 0 ? (
                    <Alert variant="warning" className="py-2 mt-3 mb-0 small">
                      <div className="fw-semibold mb-1">Пока нельзя перейти:</div>
                      <ul className="mb-0 ps-3">
                        {growth.blockers.map((blocker) => (
                          <li key={blocker}>{blocker}</li>
                        ))}
                      </ul>
                    </Alert>
                  ) : (
                    <Alert variant="success" className="py-2 mt-3 small">
                      Все условия выполнены. Оплата расширения уменьшит кассу основного магазина и
                      войдёт в расходы периода.
                    </Alert>
                  )}

                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-top pt-3 mt-3">
                    <div className="small text-secondary">
                      Стоимость перехода: <span className="fw-semibold">{formatMoney(upgradeCost)}</span>
                    </div>
                    <Button
                      variant="success"
                      onClick={() => setUpgradeOpen(true)}
                      disabled={!growth.canUpgrade}
                    >
                      🚀 Перейти в «{growth.nextTitle}»
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="h5 mb-1">Максимальный этап: {currentCfg.emoji} {currentCfg.title}</h3>
                  <Alert variant="success" className="py-2 mt-3 small">
                    Дальше расширяться некуда — теперь развитие идёт за счёт новых магазинов сети.
                  </Alert>
                  <div className="d-grid gap-2 small">
                    <div className="d-flex justify-content-between border-bottom py-1">
                      <span className="text-secondary">Магазинов в сети</span>
                      <span className="fw-semibold">
                        {growth.chain.storeCount} из {growth.chain.maxStores}
                      </span>
                    </div>
                    <div className="d-flex justify-content-between border-bottom py-1">
                      <span className="text-secondary">Стоимость нового магазина</span>
                      <span className="fw-semibold">{formatMoney(openStoreCost)}</span>
                    </div>
                    <div className="d-flex justify-content-between py-1">
                      <span className="text-secondary">Касса основного магазина</span>
                      <span className="fw-semibold">{formatMoney(growth.primaryStoreCash)}</span>
                    </div>
                  </div>
                  <div className="small text-secondary mt-3">
                    Откройте новый магазин в блоке «Магазины сети»: он получит свою кассу, остатки и
                    журнал, а продажи и расходы будут идти по всем магазинам каждый день.
                  </div>
                </>
              )}
            </Card.Body>
          </Card>
        </Col>

        <Col lg={5}>
          <Card className="shadow-sm h-100">
            <Card.Body>
              <h3 className="h5 mb-2">
                Что {growth.nextStage ? `даст этап «${growth.nextTitle}»` : 'даёт текущий этап'}
              </h3>
              {nextCard ? (
                <>
                  <div className="small text-secondary mb-2">{STAGES[nextCard.stage].description}</div>
                  <ul className="small mb-3 ps-3">
                    {nextCard.unlocks.map((unlock) => (
                      <li key={unlock}>{unlock}</li>
                    ))}
                  </ul>
                  <div className="border rounded p-2 bg-light small">
                    <div className="fw-semibold mb-1">Новые товары</div>
                    {nextCard.newProducts.length > 0 ? (
                      <div>{formatProductList(nextCard.newProducts)}</div>
                    ) : (
                      <div className="text-secondary">Новых товаров на этом этапе нет.</div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="small text-secondary mb-2">{currentCfg.description}</div>
                  <ul className="small mb-3 ps-3">
                    {currentCfg.unlocks.map((unlock) => (
                      <li key={unlock}>{unlock}</li>
                    ))}
                  </ul>
                  <div className="border rounded p-2 bg-light small">
                    <div className="fw-semibold mb-1">Все товары открыты</div>
                    <div>{formatProductList(stageCards[stageCards.length - 1]?.products ?? [])}</div>
                  </div>
                </>
              )}
              <div className="small text-secondary mt-3">
                Товары и правила доступны каждому магазину сети отдельно; коэффициенты адаптации
                спроса общие для всей сети.
              </div>
            </Card.Body>
          </Card>
        </Col>
      </Row>

      <Card className="shadow-sm">
        <Card.Body>
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
            <div>
              <h3 className="h5 mb-1">Магазины сети</h3>
              <div className="text-secondary small">
                У каждого магазина свои деньги, остатки и операции. Общая сводка показывает всю сеть.
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <Badge bg="dark">
                {network.storeCount} из {growth.chain.maxStores} магазинов
              </Badge>
              <Badge bg="secondary">Операций в журнале: {network.operationCount}</Badge>
              <Button
                variant="primary"
                onClick={startOpenStore}
                disabled={!growth.chain.canOpenStore}
                title={
                  growth.chain.canOpenStore
                    ? undefined
                    : growth.chain.blockers.join('; ') || 'Открытие пока недоступно'
                }
              >
                ➕ Открыть магазин
              </Button>
            </div>
          </div>

          <Row className="g-2 mb-3">
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Деньги сети</div>
                  <div className="fw-semibold">{formatMoney(network.totalCash)}</div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Склад по себестоимости</div>
                  <div className="fw-semibold">{formatMoney(network.inventoryValue)}</div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Товаров на складах</div>
                  <div className="fw-semibold">
                    {network.totalStock} / {network.totalCapacity} шт.
                  </div>
                </Card.Body>
              </Card>
            </Col>
            <Col xs={6} md={3}>
              <Card className="border-0 bg-light h-100">
                <Card.Body className="py-2">
                  <div className="small text-secondary">Бизнес + забрано игроком</div>
                  <div className="fw-semibold">
                    {formatMoney(network.businessValue + game.player.cashWithdrawn)}
                  </div>
                </Card.Body>
              </Card>
            </Col>
          </Row>

          <Table responsive hover size="sm" className="align-middle mb-0">
            <thead>
              <tr>
                <th>Магазин</th>
                <th>Этап</th>
                <th className="text-end text-nowrap">Касса</th>
                <th className="text-end text-nowrap">Склад</th>
                <th className="text-end text-nowrap">Склад по себестоимости</th>
                <th className="text-end text-nowrap">Операции</th>
                <th className="text-end text-nowrap">Правила</th>
                <th className="text-end text-nowrap">Открыт</th>
                <th aria-label="Действия" />
              </tr>
            </thead>
            <tbody>
              {networkRows.map((row) => (
                <tr key={row.store.id}>
                  <td>
                    <div className="fw-semibold">
                      {row.store.name}{' '}
                      {row.isPrimary ? (
                        <Badge bg="secondary" className="ms-1">
                          основной
                        </Badge>
                      ) : null}
                    </div>
                    <div className="small text-secondary font-monospace">{row.store.id}</div>
                  </td>
                  <td className="text-nowrap">
                    {STAGES[row.store.stage].emoji} {STAGES[row.store.stage].title}
                  </td>
                  <td
                    className={`text-end text-nowrap ${row.store.cash < 0 ? 'text-danger' : ''}`}
                  >
                    {formatMoney(row.store.cash)}
                  </td>
                  <td className="text-end text-nowrap">
                    {row.stock} / {row.store.capacity} шт.
                  </td>
                  <td className="text-end text-nowrap">{formatMoney(row.inventoryValue)}</td>
                  <td className="text-end">{row.operationCount}</td>
                  <td className="text-end">{row.ruleCount}</td>
                  <td className="text-end text-nowrap">
                    {row.store.openedDay === 0
                      ? 'старт'
                      : `${row.store.openedDay} ${pluralRu(row.store.openedDay, 'день', 'дня', 'дней')}`}
                  </td>
                  <td className="text-end">
                    <Button
                      size="sm"
                      variant="outline-primary"
                      onClick={() => onManageStore(row.store.id)}
                    >
                      Управлять
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>

          {growth.chain.blockers.length > 0 ? (
            <div className="small text-secondary mt-2">
              {growth.chain.blockers.join('; ')}.
            </div>
          ) : null}
        </Card.Body>
      </Card>

      <Modal
        show={upgradeOpen}
        onHide={upgradeBusy ? () => undefined : () => setUpgradeOpen(false)}
        centered
      >
        <Modal.Header closeButton={!upgradeBusy}>
          <Modal.Title>
            Перейти в «{growth.nextTitle ?? currentCfg.title}»?
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="d-grid gap-2 small">
            <div className="d-flex justify-content-between border-bottom py-1">
              <span className="text-secondary">Стоимость расширения</span>
              <span className="fw-semibold">{formatMoney(upgradeCost)}</span>
            </div>
            <div className="d-flex justify-content-between border-bottom py-1">
              <span className="text-secondary">В кассе сейчас</span>
              <span className="fw-semibold">{formatMoney(growth.primaryStoreCash)}</span>
            </div>
            <div className="d-flex justify-content-between py-1">
              <span className="text-secondary">Останется в кассе</span>
              <span
                className={`fw-semibold ${
                  growth.primaryStoreCash - upgradeCost < 0 ? 'text-danger' : ''
                }`}
              >
                {formatMoney(growth.primaryStoreCash - upgradeCost)}
              </span>
            </div>
          </div>
          <Alert variant="warning" className="py-2 mt-3 mb-0 small">
            Оплата спишется одной операцией расширения и войдёт в расходы периода. Журнал, остатки
            и уже проведённые операции не пересчитываются.
          </Alert>
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="outline-secondary"
            onClick={() => setUpgradeOpen(false)}
            disabled={upgradeBusy}
          >
            Отмена
          </Button>
          <Button variant="success" onClick={() => void doUpgrade()} disabled={upgradeBusy}>
            {upgradeBusy ? (
              <>
                <Spinner animation="border" size="sm" className="me-2" />
                Переходим…
              </>
            ) : (
              `Перейти за ${formatMoney(upgradeCost)}`
            )}
          </Button>
        </Modal.Footer>
      </Modal>

      <Modal
        show={openStoreOpen}
        onHide={openStoreBusy ? () => undefined : () => setOpenStoreOpen(false)}
        centered
      >
        <Modal.Header closeButton={!openStoreBusy}>
          <Modal.Title>➕ Открыть новый магазин</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Form.Group className="mb-3" controlId="new-store-name">
            <Form.Label>Название магазина</Form.Label>
            <Form.Control
              value={newStoreName}
              maxLength={40}
              placeholder={`Магазин №${growth.chain.storeCount + 1}`}
              onChange={(event) => setNewStoreName(event.target.value)}
              disabled={openStoreBusy}
            />
            <Form.Text>Необязательно. Если оставить пустым, название придумается само.</Form.Text>
          </Form.Group>

          <div className="d-grid gap-2 small">
            <div className="d-flex justify-content-between border-bottom py-1">
              <span className="text-secondary">Стоимость открытия</span>
              <span className="fw-semibold">{formatMoney(openStoreCost)}</span>
            </div>
            <div className="d-flex justify-content-between border-bottom py-1">
              <span className="text-secondary">В кассе основного магазина</span>
              <span className="fw-semibold">{formatMoney(growth.primaryStoreCash)}</span>
            </div>
            <div className="d-flex justify-content-between py-1">
              <span className="text-secondary">Останется в основной кассе</span>
              <span
                className={`fw-semibold ${
                  growth.primaryStoreCash - openStoreCost < 0 ? 'text-danger' : ''
                }`}
              >
                {formatMoney(growth.primaryStoreCash - openStoreCost)}
              </span>
            </div>
          </div>

          <Alert variant="info" className="py-2 mt-3 mb-0 small">
            Деньги не исчезают из бизнеса: они переводятся из основной кассы в кассу нового
            магазина. Новый магазин получит полную вместимость этапа «Сеть» и пустой склад.
          </Alert>
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="outline-secondary"
            onClick={() => setOpenStoreOpen(false)}
            disabled={openStoreBusy}
          >
            Отмена
          </Button>
          <Button
            variant="primary"
            onClick={() => void confirmOpenStore()}
            disabled={openStoreBusy}
          >
            {openStoreBusy ? (
              <>
                <Spinner animation="border" size="sm" className="me-2" />
                Открываем…
              </>
            ) : (
              `Открыть за ${formatMoney(openStoreCost)}`
            )}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
