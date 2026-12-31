import { Icon } from './Icon';
import { addMonthsToMonth } from '../lib/format';

export function MonthControls({
  bulan,
  onChange,
  label = 'Pilih bulan',
}: {
  bulan: string;
  onChange: (bulan: string) => void;
  label?: string;
}) {
  return (
    <div className="month-controls">
      <button
        type="button"
        className="icon-btn bordered"
        onClick={() => onChange(addMonthsToMonth(bulan, -1))}
        aria-label="Bulan sebelumnya"
      >
        <Icon name="chevronLeft" size={19} />
      </button>
      <label className="month-field">
        <Icon name="calendar" size={17} />
        <input
          type="month"
          value={bulan}
          onChange={(event) => {
            if (event.target.value) onChange(event.target.value);
          }}
          aria-label={label}
        />
      </label>
      <button
        type="button"
        className="icon-btn bordered"
        onClick={() => onChange(addMonthsToMonth(bulan, 1))}
        aria-label="Bulan berikutnya"
      >
        <Icon name="chevronRight" size={19} />
      </button>
    </div>
  );
}
