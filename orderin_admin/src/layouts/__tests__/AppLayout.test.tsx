import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Link, Route, Routes } from 'react-router-dom';
import { AppLayout } from '../AppLayout';

vi.mock('../../components/Sidebar', () => ({
  Sidebar: () => <nav aria-label="Main"><Link to="/ledger">Ledger</Link></nav>,
}));
vi.mock('../../components/Topbar', () => ({ Topbar: () => <div>top bar</div> }));

const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="*" element={<AppLayout><p>page</p></AppLayout>} />
    </Routes>
  </MemoryRouter>,
);

describe('AppLayout phone menu', () => {
  it('opens the sidebar from the menu button and closes it from the backdrop', async () => {
    const { container } = renderAt('/dashboard');
    const sidebar = container.querySelector('#admin-sidebar')!;
    const button = screen.getByRole('button', { name: 'Open menu' });

    expect(sidebar).not.toHaveClass('open');
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(button);
    expect(sidebar).toHaveClass('open');
    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');

    await userEvent.click(container.querySelector('.sidebar-backdrop')!);
    expect(sidebar).not.toHaveClass('open');
  });

  it('closes the sidebar after choosing a page', async () => {
    const { container } = renderAt('/dashboard');
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    await userEvent.click(screen.getByRole('link', { name: 'Ledger' }));
    expect(container.querySelector('#admin-sidebar')).not.toHaveClass('open');
    expect(container.querySelector('.sidebar-backdrop')).toBeNull();
  });
});
