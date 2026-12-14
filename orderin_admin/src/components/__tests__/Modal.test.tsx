import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from '../Modal';

describe('Modal', () => {
  it('renders nothing when isOpen is false', () => {
    // Arrange & Act
    const { container } = render(
      <Modal isOpen={false} onClose={vi.fn()} title="Hidden">
        <p>Body</p>
      </Modal>,
    );

    // Assert
    expect(container).toBeEmptyDOMElement();
  });

  it('opens on document.body, above the page (PR #9 rectification, item 8b)', () => {
    const { container } = render(
      <div style={{ backdropFilter: 'blur(4px)' }}>
        <Modal isOpen onClose={vi.fn()} title="Mark as settled"><p>Body</p></Modal>
      </div>,
    );
    const overlay = screen.getByRole('dialog', { name: 'Mark as settled' });
    expect(overlay.parentElement).toBe(document.body);
    expect(container).not.toContainElement(overlay);
    expect(Number(overlay.style.zIndex)).toBeGreaterThanOrEqual(10000);
  });

  it('makes the page behind inert while open, and restores it on close', () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    const { rerender, unmount } = render(
      <Modal isOpen onClose={vi.fn()} title="Mark as settled"><p>Body</p></Modal>,
    );
    expect(root.hasAttribute('inert')).toBe(true);
    expect(document.body.classList.contains('modal-open')).toBe(true);
    const overlay = screen.getByRole('dialog', { name: 'Mark as settled' });
    expect(overlay.style.isolation).toBe('isolate');

    rerender(<Modal isOpen={false} onClose={vi.fn()} title="Mark as settled"><p>Body</p></Modal>);
    expect(root.hasAttribute('inert')).toBe(false);
    expect(document.body.classList.contains('modal-open')).toBe(false);
    unmount();
    root.remove();
  });

  it('matches the snapshot when open', () => {
    render(
      <Modal isOpen onClose={vi.fn()} title="Edit Restaurant">
        <p>Body content</p>
      </Modal>,
    );
    // The modal renders on document.body, not in the render container.
    expect(screen.getByRole('dialog', { name: 'Edit Restaurant' })).toMatchSnapshot();
  });

  it('renders the title and children when open', () => {
    // Arrange & Act
    render(
      <Modal isOpen onClose={vi.fn()} title="Edit Restaurant">
        <p>Body content</p>
      </Modal>,
    );

    // Assert
    expect(screen.getByRole('heading', { name: 'Edit Restaurant' })).toBeInTheDocument();
    expect(screen.getByText('Body content')).toBeInTheDocument();
  });

  it('calls onClose when the close button is clicked', async () => {
    // Arrange
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal isOpen onClose={onClose} title="Closable">
        <p>Body</p>
      </Modal>,
    );

    // Act
    await user.click(screen.getByRole('button'));

    // Assert
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
