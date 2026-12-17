import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { PasscodeHistory } from '../PasscodeHistory';
import type { RestaurantAccessCredential } from '../../types';

const saved: RestaurantAccessCredential[] = [
  { id: 'section__menuAccess__passcode', role: 'menuAccess', secret: '2468', configured: true, legacy: false, updatedAt: Date.UTC(2026, 11, 16, 9, 30) },
  { id: 'section__menuAccess__night', role: 'menuAccess', secret: '1357', configured: true, legacy: false, updatedAt: null },
  { id: 'section__menuAccess__old', role: 'menuAccess', secret: '', configured: true, legacy: true, updatedAt: null },
];

describe('PasscodeHistory', () => {
  it('masks readable passcodes until shown', () => {
    render(<PasscodeHistory credentials={saved} onDelete={() => {}} />);
    expect(screen.queryByText('2468')).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Passcode hidden')).toHaveLength(2);
    expect(screen.getByText('2 readable · 1 protected')).toBeInTheDocument();
  });

  it('Show passcodes reveals every readable one, and Hide passcodes masks them again', () => {
    render(<PasscodeHistory credentials={saved} onDelete={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show passcodes' }));
    expect(screen.getByText('2468')).toBeInTheDocument();
    expect(screen.getByText('1357')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide passcodes' }));
    expect(screen.queryByText('2468')).not.toBeInTheDocument();
  });

  it('one row can be shown on its own', () => {
    render(<PasscodeHistory credentials={saved} onDelete={() => {}} />);
    const [first] = screen.getAllByTestId('passcode-row');
    fireEvent.click(within(first).getByRole('button', { name: 'Show this passcode' }));
    expect(screen.getByText('2468')).toBeInTheDocument();
    expect(screen.queryByText('1357')).not.toBeInTheDocument();
  });

  it('labels a hash-only passcode as protected, with no show button', () => {
    render(<PasscodeHistory credentials={saved} onDelete={() => {}} />);
    const legacy = screen.getAllByTestId('passcode-row')[2];
    expect(within(legacy).getByText(/Protected \(older passcode\)/)).toBeInTheDocument();
    expect(within(legacy).getByText(/cannot be shown\. Set it again/)).toBeInTheDocument();
    expect(within(legacy).queryByRole('button', { name: /Show this passcode/ })).not.toBeInTheDocument();
  });

  it('disables the toggle when nothing is readable', () => {
    render(<PasscodeHistory credentials={[saved[2]]} onDelete={() => {}} />);
    expect(screen.getByRole('button', { name: 'Show passcodes' })).toBeDisabled();
  });

  it('deletes through the callback', () => {
    const onDelete = vi.fn();
    render(<PasscodeHistory credentials={saved} onDelete={onDelete} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete old passcode' })[1]);
    expect(onDelete).toHaveBeenCalledWith(saved[1]);
  });

  it('says so when there is nothing saved', () => {
    render(<PasscodeHistory credentials={[]} onDelete={() => {}} />);
    expect(screen.getByText('No old passcodes configured.')).toBeInTheDocument();
  });
});
