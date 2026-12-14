import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { Sidebar } from '../components/Sidebar';
import { Topbar } from '../components/Topbar';

interface AppLayoutProps {
  children: React.ReactNode;
}

/**
 * On phones (768 px and below) the sidebar is off-screen; the menu button
 * in the top bar slides it in, and tapping outside it or choosing a page
 * closes it. On wider screens the button is hidden and nothing changes.
 */
export const AppLayout = ({ children }: AppLayoutProps) => {
  const { pathname } = useLocation();
  // The page the menu was opened on: moving to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const menuOpen = openOn === pathname;
  const setMenuOpen = (open: boolean) => setOpenOn(open ? pathname : null);

  return (
    <div className="app-layout">
      <div className={`sidebar-container${menuOpen ? ' open' : ''}`} id="admin-sidebar">
        <Sidebar />
      </div>
      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
      <div className="main-content">
        <div className="topbar">
          <button
            type="button"
            className="mobile-menu-btn"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="admin-sidebar"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <Topbar />
        </div>
        <div className="page-content">{children}</div>
      </div>
    </div>
  );
};
