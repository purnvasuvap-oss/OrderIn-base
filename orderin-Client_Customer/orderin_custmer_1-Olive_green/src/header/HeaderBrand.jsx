// GENERATED from shared/customer/HeaderBrand.jsx by scripts/sync-shared.js. Do not edit this copy.

import useRestaurantProfile from "../hooks/useRestaurantProfile";

/**
 * The left of the diner header: the restaurant's own name
 * (branding.displayName, else Restaurant_name). The OrderIn logo only when the
 * restaurant has no name; nothing while it loads, so no logo flashes first.
 * Source: shared/customer/HeaderBrand.jsx.
 */
export default function HeaderBrand() {
  const { profile, loading } = useRestaurantProfile();
  if (loading) return <span className="header-brand-name" aria-hidden="true" />;
  if (profile.name) {
    return <span className="header-brand-name" title={profile.name}>{profile.name}</span>;
  }
  return <img src="/OrderIn.png" alt="OrderIn" className="orderin-logo-header" />;
}
