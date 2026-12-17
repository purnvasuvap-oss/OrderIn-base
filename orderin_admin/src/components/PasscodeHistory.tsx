import { useState } from 'react';
import { Eye, EyeOff, Lock, Trash2 } from 'lucide-react';
import type { RestaurantAccessCredential } from '../types';

interface Props {
  credentials: RestaurantAccessCredential[];
  saving?: boolean;
  onDelete: (credential: RestaurantAccessCredential) => void;
}

const savedOn = (ms?: number | null) => {
  if (!ms) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const iconButton: React.CSSProperties = {
  width: 44,
  height: 44,
  minWidth: 44,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '0.5rem',
  border: '1px solid rgba(148,163,184,0.25)',
  background: 'rgba(15,23,42,0.7)',
  cursor: 'pointer',
};

/**
 * "View old passcodes": every saved passcode for one section. Readable ones
 * are masked until shown (one at a time, or all with the toggle). Ones saved
 * before passcodes were kept readable exist only as a hash, so they are
 * labelled and can never be shown.
 */
export function PasscodeHistory({ credentials, saving = false, onDelete }: Props) {
  const [showAll, setShowAll] = useState(false);
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const readable = credentials.filter((c) => c.secret);
  const isShown = (id: string) => shown[id] ?? showAll;

  if (credentials.length === 0) {
    return <p style={{ color: '#cbd5e1', fontSize: '0.875rem', margin: 0 }}>No old passcodes configured.</p>;
  }

  return (
    <div className="passcode-history" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
        <span style={{ color: '#cbd5e1', fontSize: '0.8125rem' }}>
          {readable.length} readable · {credentials.length - readable.length} protected
        </span>
        <button
          type="button"
          aria-pressed={showAll}
          disabled={readable.length === 0}
          onClick={() => {
            setShowAll((v) => !v);
            setShown({});
          }}
          style={{
            ...iconButton,
            width: 'auto',
            padding: '0 1rem',
            gap: '0.5rem',
            color: readable.length === 0 ? '#64748b' : '#e2e8f0',
            fontSize: '0.875rem',
            fontWeight: 600,
            cursor: readable.length === 0 ? 'not-allowed' : 'pointer',
          }}
        >
          {showAll ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          {showAll ? 'Hide passcodes' : 'Show passcodes'}
        </button>
      </div>

      <div style={{ maxHeight: '55vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {credentials.map((credential) => {
          const when = savedOn(credential.updatedAt);
          const visible = Boolean(credential.secret) && isShown(credential.id);
          return (
            <div
              key={credential.id}
              data-testid="passcode-row"
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) auto',
                gap: '0.5rem',
                alignItems: 'center',
                padding: '0.6rem 0.75rem',
                borderRadius: '0.5rem',
                background: 'rgba(15,23,42,0.6)',
                border: '1px solid rgba(148,163,184,0.15)',
              }}
            >
              <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                {credential.secret ? (
                  <span
                    aria-label={visible ? 'Passcode' : 'Passcode hidden'}
                    style={{
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      fontSize: '1.05rem',
                      letterSpacing: visible ? '0.12em' : '0.2em',
                      color: '#f8fafc',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {visible ? credential.secret : '•'.repeat(Math.min(Math.max(credential.secret.length, 4), 12))}
                  </span>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#fbbf24', fontSize: '0.875rem', fontWeight: 600 }}>
                    <Lock size={14} aria-hidden /> Protected (older passcode)
                  </span>
                )}
                <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>
                  {credential.secret
                    ? when
                      ? `Saved ${when}`
                      : 'Saved'
                    : 'Saved before passcodes were kept readable, so it cannot be shown. Set it again to make it viewable.'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                {credential.secret && (
                  <button
                    type="button"
                    aria-label={visible ? 'Hide this passcode' : 'Show this passcode'}
                    aria-pressed={visible}
                    onClick={() => setShown((v) => ({ ...v, [credential.id]: !visible }))}
                    style={{ ...iconButton, color: '#cbd5e1' }}
                  >
                    {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Delete old passcode"
                  disabled={saving}
                  onClick={() => onDelete(credential)}
                  style={{ ...iconButton, color: '#f87171' }}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
