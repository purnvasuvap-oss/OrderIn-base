import React from 'react';
import './About.css';
import { ChevronLeft, Clock, MapPin, Phone, UtensilsCrossed } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTableNumber } from '../hooks/useTableNumber';
import useRestaurantProfile from '../hooks/useRestaurantProfile';

// Shows only what the restaurant has filled in on its profile
// (Restaurant/{id}: Restaurant_name, about, address, phone, openingHours).
// Nothing is made up: a missing field is simply not shown.
export default function About() {
  const navigate = useNavigate();
  const { getPathWithTable } = useTableNumber();
  const { profile, loading } = useRestaurantProfile();
  const { name, about, address, phone, hours } = profile;

  const goToMenu = () => navigate(getPathWithTable('/menu'));
  const hasContact = Boolean(address || phone || hours);
  const isEmpty = !loading && !name && !about && !hasContact;

  return (
    <div className="about-root">
      <header className="about-topbar">
        <button
          className="about-back-button"
          aria-label="Back to Menu"
          onClick={goToMenu}
        >
          <ChevronLeft size={22} />
        </button>
        <span className="about-topbar-title">About Restaurant</span>
      </header>

      <section
        className="about-hero"
        aria-labelledby={name ? 'restaurant-title' : undefined}
        aria-busy={loading}
      >
        <div className="about-hero-content">
          <p className="about-eyebrow">Restaurant Profile</p>
          {name && <h1 id="restaurant-title">{name}</h1>}
          {about && <p className="about-hero-copy">{about}</p>}
          {loading && <p className="about-hero-copy">Loading…</p>}
          {isEmpty && (
            <p className="about-hero-copy">
              This restaurant hasn&apos;t added its details yet. Please ask our staff.
            </p>
          )}
        </div>
      </section>

      <main className="about-main">
        {hasContact && (
          <section className="about-section-shell">
            <div className="about-section-heading">
              <p>Visit us</p>
              <h2>Contact and opening hours</h2>
            </div>

            <div className="about-branch-grid">
              <article className="about-branch-card">
                {address && (
                  <p>
                    <MapPin size={16} />
                    <span>{address}</span>
                  </p>
                )}
                {hours && (
                  <p>
                    <Clock size={16} />
                    <span>{hours}</span>
                  </p>
                )}
                {phone && (
                  <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="about-branch-phone">
                    <Phone size={16} />
                    <span>{phone}</span>
                  </a>
                )}
              </article>
            </div>
          </section>
        )}

        <section className="about-cta">
          <div>
            <p>Ready to order?</p>
            <h2>Go back to the live menu.</h2>
          </div>
          <button className="about-primary-action" onClick={goToMenu}>
            <UtensilsCrossed size={18} />
            <span>View Menu</span>
          </button>
        </section>
      </main>

      {name && (
        <footer className="about-footer">
          <p>© {name}</p>
        </footer>
      )}
    </div>
  );
}
