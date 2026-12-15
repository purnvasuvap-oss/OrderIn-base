import { X } from 'lucide-react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export const Modal = ({ isOpen, onClose, title, children }: ModalProps) => {
  // While open, the page behind can't be clicked or focused, and gets a class
  // so CSS can keep every page layer under the overlay (index.css, #root).
  useEffect(() => {
    if (!isOpen) return undefined;
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    document.body.classList.add('modal-open');
    return () => {
      root?.removeAttribute('inert');
      document.body.classList.remove('modal-open');
    };
  }, [isOpen]);

  if (!isOpen) return null;

  // On <body>, above everything: rendered in place, the page cards'
  // backdrop-filter made stacking contexts and their buttons painted over the
  // overlay (PR #9 rectification, item 8b).
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} data-testid="modal-overlay" style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0, 0, 0, 0.7)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 10000,
      // Its own compositing layer: GPU browsers (Safari most of all) could
      // paint page buttons inside blurred cards above a plain fixed overlay.
      isolation: 'isolate',
      transform: 'translateZ(0)',
      animation: 'fadeIn 0.3s ease',
    }}>
      <div style={{
        background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(45, 27, 105, 0.8) 100%)',
        borderRadius: '1rem',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
        maxWidth: '600px',
        width: '90%',
        maxHeight: '90vh',
        overflowY: 'auto',
        border: '1px solid rgba(6, 182, 212, 0.3)',
        animation: 'scaleIn 0.3s ease',
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          position: 'sticky',
          top: 0,
          background: 'linear-gradient(135deg, rgba(30, 27, 75, 0.5) 0%, rgba(45, 27, 105, 0.5) 100%)',
          borderBottom: '1px solid rgba(6, 182, 212, 0.2)',
          padding: '1.5rem',
          zIndex: 1,
        }}>
          <h2 style={{
            fontSize: '1.25rem',
            fontWeight: '700',
            color: '#f1f5f9',
          }}>{title}</h2>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              padding: '0.25rem',
              borderRadius: '0.5rem',
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.background = 'rgba(6, 182, 212, 0.1)';
              (e.currentTarget as HTMLElement).style.color = '#06b6d4';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.background = 'none';
              (e.currentTarget as HTMLElement).style.color = '#94a3b8';
            }}
          >
            <X size={24} />
          </button>
        </div>
        <div style={{ padding: '1.5rem' }}>{children}</div>
      </div>
    </div>,
    document.body,
  );
};
