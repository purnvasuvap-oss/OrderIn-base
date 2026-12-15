import { CHANNEL_FILTERS, type ChannelFilter } from '../store/selectors';

/** All / Online / Cash & card / POS: which orders the numbers count. */
export const ChannelChips = ({ value, onChange }: { value: ChannelFilter; onChange: (next: ChannelFilter) => void }) => (
  <div role="group" aria-label="Which orders to count" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
    {CHANNEL_FILTERS.map(({ key, label }) => {
      const on = key === value;
      return (
        <button
          key={key}
          type="button"
          aria-pressed={on}
          onClick={() => onChange(key)}
          style={{
            padding: '0.35rem 0.9rem',
            borderRadius: '999px',
            border: `1px solid ${on ? '#06b6d4' : 'rgba(148, 163, 184, 0.4)'}`,
            background: on ? 'rgba(6, 182, 212, 0.18)' : 'transparent',
            color: on ? '#e0f7fb' : '#cbd5e1',
            fontSize: '0.85rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {label}
        </button>
      );
    })}
  </div>
);
