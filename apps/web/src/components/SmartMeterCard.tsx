import type { SmartMeterItem } from '../services/smartMeterApi';
import { MeterStatusBadge } from './MeterStatusBadge';

export function SmartMeterCard({
  meter,
  onSubmitReading,
  onScheduleMaintenance,
  onEdit,
  onArchive,
}: {
  meter: SmartMeterItem;
  onSubmitReading: (meter: SmartMeterItem) => void;
  onScheduleMaintenance: (meter: SmartMeterItem) => void;
  onEdit: (meter: SmartMeterItem) => void;
  onArchive: (meter: SmartMeterItem) => void;
}) {
  const healthBadgeClass =
    meter.health.status === 'critical'
      ? 'text-rose-300'
      : meter.health.status === 'attention'
        ? 'text-amber-300'
        : 'text-emerald-300';

  return (
    <article className="sm-meter-card" aria-label={meter.name}>
      <div className="sm-card-top">
        <div>
          <span className="sm-code">{meter.internalMeterId}</span>
          <h4>{meter.name}</h4>
          <p className="sm-meta">
            {meter.utility} • {meter.unit}
            {meter.location ? ` • ${meter.location}` : ''}
          </p>
        </div>
        <MeterStatusBadge status={meter.status} isArchived={meter.isArchived} />
      </div>

      <div className="sm-card-stats">
        <div>
          <span>Last Reading</span>
          <strong>
            {meter.lastReadingValue} {meter.unit}
          </strong>
          <small>{meter.lastReadingDate ? meter.lastReadingDate.slice(0, 10) : 'Initial baseline'}</small>
        </div>
        <div>
          <span>Health</span>
          <strong className={healthBadgeClass} style={{ textTransform: 'capitalize' }}>
            {meter.health.status}
          </strong>
          <small>{meter.replacementCount > 0 ? `${meter.replacementCount} replacements` : `${meter.readingCount} readings`}</small>
        </div>
      </div>

      <p className="sm-health-note">{meter.health.reasons[0]}</p>

      <div className="sm-card-actions">
        {!meter.isArchived && (
          <>
            <button type="button" onClick={() => onSubmitReading(meter)} className="sm-btn sm-btn-primary">
              Log Reading
            </button>
            <button type="button" onClick={() => onScheduleMaintenance(meter)} className="sm-btn">
              Maintenance
            </button>
          </>
        )}
        <button type="button" onClick={() => onEdit(meter)} className="sm-btn">
          Edit
        </button>
        {!meter.isArchived && (
          <button type="button" onClick={() => onArchive(meter)} className="sm-btn text-rose-300">
            Archive
          </button>
        )}
      </div>
    </article>
  );
}
