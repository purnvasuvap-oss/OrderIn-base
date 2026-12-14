import React from "react";
import { getPlaceholder } from "../../utils/placeholder";

// Page 1 — always shown (unlike the other shell pages, a cover page is
// never skipped: it just falls back to a plain title if logo/banner fields
// aren't set on the restaurant doc yet). With no logoUrl the cover shows
// only the name: no stock image from another site.
function RestaurantCover({ restaurant, tableNumber }) {
  const bannerStyle = restaurant?.bannerUrl
    ? { backgroundImage: `url(${restaurant.bannerUrl})` }
    : undefined;

  return (
    <div className="pm-page pm-cover-page" style={bannerStyle}>
      <div className="pm-cover-overlay" aria-hidden="true" />
      <div className="pm-cover-content">
        {restaurant?.logoUrl && (
          <img
            src={restaurant.logoUrl}
            alt={`${restaurant.name || "Restaurant"} logo`}
            className="pm-cover-logo"
            loading="lazy"
          />
        )}
        <h1 className="pm-cover-title">{restaurant?.name || "Welcome"}</h1>
        <p className="pm-cover-subtitle">Digital Menu</p>
        {tableNumber && <span className="pm-cover-table">Table {tableNumber}</span>}
        <p className="pm-cover-hint" aria-hidden="true">Flip to explore →</p>
      </div>
    </div>
  );
}

export default RestaurantCover;
