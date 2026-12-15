import { useEffect, useState } from 'react';
import { onAuthStateChanged, sendPasswordResetEmail } from 'firebase/auth';
import { Lock, User } from 'lucide-react';
import { AppLayout } from '../layouts/AppLayout';
import { auth } from '../config/firebase';
import { PlatformFeesCard, SettlementDetailsCard, SupportContactCard } from '../components/PlatformSettingsCards';

type ResetState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; email: string }
  | { kind: 'error'; message: string };

const cardHeading = {
  fontSize: '1.125rem',
  fontWeight: 700,
  color: '#f1f5f9',
  marginBottom: '1rem',
  display: 'flex',
  alignItems: 'center',
  gap: '0.5rem',
} as const;

export const SettingsPage = () => {
  const [email, setEmail] = useState<string | null>(auth.currentUser?.email ?? null);
  const [reset, setReset] = useState<ResetState>({ kind: 'idle' });

  useEffect(() => onAuthStateChanged(auth, (user) => setEmail(user?.email ?? null)), []);

  const sendReset = async () => {
    if (!email) return;
    setReset({ kind: 'sending' });
    try {
      await sendPasswordResetEmail(auth, email);
      setReset({ kind: 'sent', email });
    } catch (error) {
      console.error('Password reset email failed:', error);
      setReset({ kind: 'error', message: 'Could not send the reset email. Please try again in a minute.' });
    }
  };

  return (
    <AppLayout>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', maxWidth: '1000px' }}>
        <div style={{
          background: 'linear-gradient(135deg, #a855f7 0%, #ec4899 50%, #f97316 100%)',
          borderRadius: '1.5rem',
          padding: '2rem',
          color: 'white',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
          animation: 'slideInUp 0.6s ease',
        }}>
          <h1 style={{ fontSize: '2.25rem', fontWeight: '900' }}>Settings</h1>
          <p style={{ color: 'rgba(255, 255, 255, 0.9)', marginTop: '0.5rem', fontSize: '1.125rem' }}>Platform charges, support contact, settlements and your account</p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          <PlatformFeesCard />
          <SupportContactCard />
          <SettlementDetailsCard />
          <div className="card" style={{ animation: 'slideInUp 0.7s ease' }}>
            <h2 style={cardHeading}><User size={20} />Account</h2>
            <div style={{ fontSize: '0.875rem', fontWeight: 500, color: '#cbd5e1', marginBottom: '0.5rem' }}>Signed in as</div>
            <div data-testid="admin-email" style={{
              padding: '0.75rem 1rem',
              border: '1px solid rgba(6, 182, 212, 0.3)',
              borderRadius: '0.75rem',
              background: 'rgba(30, 27, 75, 0.5)',
              color: '#f1f5f9',
              fontSize: '1rem',
              wordBreak: 'break-all',
            }}>
              {email ?? 'Not signed in'}
            </div>
          </div>

          <div className="card" style={{ animation: 'slideInUp 0.8s ease' }}>
            <h2 style={cardHeading}><Lock size={20} />Security</h2>
            <p style={{ color: '#cbd5e1', marginBottom: '1rem' }}>
              To change your password, we will email you a secure link.
            </p>
            <button
              type="button"
              onClick={sendReset}
              disabled={!email || reset.kind === 'sending'}
              style={{
                padding: '0.75rem 1.5rem',
                background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 100%)',
                color: 'white',
                borderRadius: '0.75rem',
                border: 'none',
                cursor: !email || reset.kind === 'sending' ? 'not-allowed' : 'pointer',
                opacity: !email || reset.kind === 'sending' ? 0.6 : 1,
                fontWeight: 600,
              }}
            >
              {reset.kind === 'sending' ? 'Sending…' : 'Change password'}
            </button>
            {reset.kind === 'sent' && (
              <p role="status" style={{ color: '#4ade80', marginTop: '0.75rem' }}>
                Reset link sent to {reset.email}. Check your inbox.
              </p>
            )}
            {reset.kind === 'error' && (
              <p role="alert" style={{ color: '#f87171', marginTop: '0.75rem' }}>{reset.message}</p>
            )}
          </div>

        </div>
      </div>
    </AppLayout>
  );
};
