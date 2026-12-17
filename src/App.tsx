import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Container, Nav, Navbar, Spinner } from 'react-bootstrap';
import { STAGES, PRIMARY_STORE_ID } from './domain';
import { useGameStore } from './store/gameStore';
import { ToastProvider } from './ui/ToastProvider';
import { JournalTab } from './ui/tabs/JournalTab';
import { ProductsTab } from './ui/tabs/ProductsTab';
import { ReportTab } from './ui/tabs/ReportTab';
import { WorldTab } from './ui/tabs/WorldTab';
import { AutomationTab } from './ui/tabs/AutomationTab';
import { AdaptationTab } from './ui/tabs/AdaptationTab';
import { GrowthTab } from './ui/tabs/GrowthTab';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { NewGameModal } from './ui/components/NewGameModal';
import { TABS, type TabKey } from './ui/navigation';

function LoadingScreen() {
  return (
    <div className="d-flex flex-column align-items-center justify-content-center vh-100 gap-3 bg-light">
      <Spinner animation="border" role="status" variant="success" />
      <div className="text-center">
        <div className="fw-semibold">Загружаем журнал операций…</div>
        <div className="text-secondary small">IndexedDB · база shop-game · store operations</div>
      </div>
    </div>
  );
}

function GameApp() {
  const ledger = useGameStore((state) => state.persistence.ledger);
  const error = useGameStore((state) => state.persistence.error);
  const warning = useGameStore((state) => state.persistence.warning);
  const notice = useGameStore((state) => state.persistence.notice);
  const hydrate = useGameStore((state) => state.hydrate);
  const retryLoad = useGameStore((state) => state.retryLoad);
  const dismissNotice = useGameStore((state) => state.dismissNotice);
  const day = useGameStore((state) => state.day);
  const stores = useGameStore((state) => state.stores);
  const [tab, setTab] = useState<TabKey>('world');
  const [selectedStoreId, setSelectedStoreId] = useState(PRIMARY_STORE_ID);
  const [showNewGame, setShowNewGame] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (stores.length === 0) return;
    if (!stores.some((store) => store.id === selectedStoreId)) {
      setSelectedStoreId(stores[0]!.id);
    }
  }, [stores, selectedStoreId]);

  if (ledger === 'loading') return <LoadingScreen />;

  const store = stores.find((item) => item.id === selectedStoreId) ?? stores[0];
  const manageStore = (storeId: string) => {
    setSelectedStoreId(storeId);
    setTab('world');
  };

  return (
    <>
      <Navbar bg="dark" data-bs-theme="dark" className="mb-3 shadow-sm sticky-top">
        <Container fluid="xl" className="gap-2 flex-nowrap">
          <Navbar.Brand className="fw-semibold me-auto text-truncate">
            <span aria-hidden="true">🛒</span>{' '}
            <span className="d-none d-sm-inline">От ларька до торговой сети</span>
            <span className="d-sm-none">Ларёк → сеть</span>
          </Navbar.Brand>
          <div className="d-flex align-items-center gap-2 text-white-50 small text-nowrap">
            {store ? (
              <span className="d-none d-md-inline">
                {STAGES[store.stage].emoji} {store.name}
              </span>
            ) : null}
            {stores.length > 1 ? (
              <span className="d-none d-lg-inline">· магазинов: {stores.length}</span>
            ) : null}
            <span>День {day}</span>
            <Button
              variant="outline-light"
              size="sm"
              aria-label="Новая игра"
              title="Новая игра / полный сброс"
              onClick={() => setShowNewGame(true)}
            >
              <span aria-hidden="true">🔄</span>
              <span className="d-none d-lg-inline ms-1">Новая игра</span>
            </Button>
          </div>
        </Container>
      </Navbar>

      <Container fluid="xl" className="app-content">
        {ledger === 'unavailable' ? (
          <Alert variant="danger" className="d-flex flex-wrap justify-content-between gap-2">
            <div>
              <div className="fw-semibold">IndexedDB недоступна — журнал не сохраняется</div>
              <div className="small">
                Игра продолжает работать, но операции могут потеряться после перезагрузки.
                Попробуйте открыть игру в обычном (не приватном) окне.
              </div>
              {error ? <div className="small font-monospace mt-1">{error}</div> : null}
            </div>
            <Button variant="outline-danger" size="sm" onClick={() => void retryLoad()}>
              Повторить
            </Button>
          </Alert>
        ) : warning ? (
          <Alert variant="warning">
            <div className="fw-semibold">Внимание</div>
            <div className="small">{warning}</div>
          </Alert>
        ) : null}

        {notice ? (
          <Alert variant="info" dismissible onClose={dismissNotice}>
            {notice}
          </Alert>
        ) : null}

        <Nav
          variant="pills"
          activeKey={tab}
          onSelect={(key) => {
            if (key) setTab(key as TabKey);
          }}
          aria-label="Разделы игры"
          className="game-nav d-none d-md-flex mb-3 flex-nowrap overflow-auto"
        >
          {TABS.map((item) => (
            <Nav.Item key={item.key}>
              <Nav.Link eventKey={item.key}>
                <span aria-hidden="true">{item.icon}</span> {item.label}
              </Nav.Link>
            </Nav.Item>
          ))}
        </Nav>

        <div key={tab} className="tab-panel">
          {tab === 'world' ? (
            <WorldTab storeId={selectedStoreId} onStoreChange={setSelectedStoreId} />
          ) : null}
          {tab === 'products' ? (
            <ProductsTab storeId={selectedStoreId} onStoreChange={setSelectedStoreId} />
          ) : null}
          {tab === 'journal' ? <JournalTab /> : null}
          {tab === 'report' ? <ReportTab /> : null}
          {tab === 'automation' ? <AutomationTab /> : null}
          {tab === 'adaptation' ? <AdaptationTab /> : null}
          {tab === 'growth' ? <GrowthTab onManageStore={manageStore} /> : null}
        </div>

        <footer className="text-secondary small text-center mt-4">
          Журнал операций: IndexedDB (база shop-game) · Снимок: localStorage
        </footer>
      </Container>

      <Nav
        variant="pills"
        activeKey={tab}
        onSelect={(key) => {
          if (key) setTab(key as TabKey);
        }}
        aria-label="Разделы игры"
        className="game-nav-bottom d-md-none"
      >
        {TABS.map((item) => (
          <Nav.Item key={item.key}>
            <Nav.Link eventKey={item.key}>
              <span className="nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span>{item.shortLabel}</span>
            </Nav.Link>
          </Nav.Item>
        ))}
      </Nav>

      <NewGameModal
        show={showNewGame}
        onHide={() => setShowNewGame(false)}
        onDone={() => {
          setSelectedStoreId(PRIMARY_STORE_ID);
          setTab('world');
        }}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <GameApp />
      </ToastProvider>
    </ErrorBoundary>
  );
}
