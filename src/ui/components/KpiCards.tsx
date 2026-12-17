import { Card, Col, Row } from 'react-bootstrap';
import { formatMoney } from '../../domain';
import type { ReportResult } from '../../domain';
import { pluralRu } from '../formatters';

interface KpiCardsProps {
  cash: number;
  withdrawn: number;
  day: number;
  report: ReportResult;
}

interface KpiProps {
  emoji: string;
  label: string;
  value: string;
  hint: string;
  valueClass?: string;
}

function Kpi({ emoji, label, value, hint, valueClass }: KpiProps) {
  return (
    <Card className="kpi-card h-100">
      <Card.Body className="py-3 px-3">
        <div className="kpi-label text-secondary d-flex align-items-center gap-1">
          <span aria-hidden="true">{emoji}</span>
          <span>{label}</span>
        </div>
        <div className={`kpi-value mt-1 ${valueClass ?? ''}`}>{value}</div>
        <div className="text-secondary small mt-1">{hint}</div>
      </Card.Body>
    </Card>
  );
}

/** Крупные KPI на вкладке «Мир»: касса, выручка, расходы, прибыль, изъятия. */
export function KpiCards({ cash, withdrawn, day, report }: KpiCardsProps) {
  const daysLabel = `${day} ${pluralRu(day, 'день', 'дня', 'дней')}`;
  const profitClass = report.result > 0 ? 'text-success' : report.result < 0 ? 'text-danger' : '';
  return (
    <Row className="g-2 g-md-3">
      <Col xs={6} md={4} lg>
        <Kpi
          emoji="💰"
          label="Деньги магазина"
          value={formatMoney(cash)}
          hint="в кассе магазина"
          valueClass={cash < 0 ? 'text-danger' : ''}
        />
      </Col>
      <Col xs={6} md={4} lg>
        <Kpi
          emoji="📈"
          label="Выручка"
          value={formatMoney(report.revenue)}
          hint={`за всё время (${daysLabel})`}
        />
      </Col>
      <Col xs={6} md={4} lg>
        <Kpi
          emoji="🧾"
          label="Расходы"
          value={formatMoney(report.operatingExpenses)}
          hint="аренда, зарплата и прочее"
        />
      </Col>
      <Col xs={6} md={4} lg>
        <Kpi
          emoji="📊"
          label="Прибыль"
          value={formatMoney(report.result)}
          hint="выручка − себестоимость − расходы"
          valueClass={profitClass}
        />
      </Col>
      <Col xs={6} md={4} lg>
        <Kpi
          emoji="👤"
          label="Забрано игроком"
          value={formatMoney(withdrawn)}
          hint="не входит в прибыль"
        />
      </Col>
    </Row>
  );
}
