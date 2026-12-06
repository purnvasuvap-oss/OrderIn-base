import React, { useState, useEffect } from "react";
import useDiscountSettings from "../utils/discountSettings";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { collection, getDocs, doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { useCart } from "../context/CartContext";
import { useTableNumber } from "../hooks/useTableNumber";
import Footer from "../Footer/Footer";
import "./ItemDetails.css";
import { getPlaceholder } from "../utils/placeholder";
import { resolveImageUrl } from "../utils/storageResolver";
import {
  FiHeart,
  FiShoppingCart,
  FiCheck,
  FiMinus,
  FiPlus,
  FiArrowLeft
} from "react-icons/fi";

import { FaHeart } from "react-icons/fa";
import { settleOfferPrice, settleMenuItems, getPriceDisplay } from "../utils/offerPricing";
import "../utils/offerPricing.css";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import notify from "../utils/notify";
import { activateOnKey } from "../utils/a11y";
function ItemDetails() {
  const location = useLocation();
  const navigate = useNavigate();
  useDiscountSettings(); // re-render when the restaurant changes its discount switches
  const { id } = useParams();
  const { addToCart, cartItems, updateQuantity, updateInstructions } = useCart();
  const { getPathWithTable } = useTableNumber();

  const [item, setItem] = useState(location.state?.item ? settleOfferPrice(location.state.item) : null);
  const [loading, setLoading] = useState(!item);
  const [error, setError] = useState(null);

  const [quantity, setQuantity] = useState(1);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);
  const [isFavorited, setIsFavorited] = useState(false);
  const [resolvedImage, setResolvedImage] = useState(item ? (item.image || item.imageURL || item.image_url || '') : '');

  // helper: normalize string for matching
  const normalizeString = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  const cartItemForCurrentItem = cartItems.find((cartItem) => {
    if (!item || !cartItem) return false;
    const itemId = item.id || item.productId || item.itemId;
    const cartId = cartItem.id || cartItem.productId || cartItem.itemId;
    if (itemId && cartId && String(itemId) === String(cartId)) return true;
    return normalizeString(cartItem.name) === normalizeString(item.name);
  });

  const cartQuantity = Number(cartItemForCurrentItem?.quantity) || 0;
  const savedInstructions = cartItemForCurrentItem?.instructions || "";
  const instructionDraft = instructions.trim();
  const isCurrentSelectionAdded =
    Boolean(cartItemForCurrentItem) &&
    quantity === cartQuantity &&
    instructionDraft === savedInstructions;
  const actionLabel = (() => {
    if (isCurrentSelectionAdded) return "Added";
    if (!cartItemForCurrentItem) return "Add to Cart";
    return quantity > cartQuantity ? "Add Again" : "Update Cart";
  })();

  useEffect(() => {
    let mounted = true;
    const resolve = async () => {
      try {
        const field = item && (item.image || item.imageURL || item.image_url || '');
        if (!field) { if (mounted) setResolvedImage(''); return; }
        if (field.startsWith('gs://')) {
          const r = await resolveImageUrl(field);
          if (mounted) setResolvedImage(r || field);
        } else {
          if (mounted) setResolvedImage(field);
        }
      } catch (e) { if (mounted) setResolvedImage(item.image || item.image_url || ''); }
    };
    resolve();
    return () => { mounted = false; };
  }, [item]);

  useEffect(() => {
    if (!item) return;
    if (cartItemForCurrentItem) {
      setQuantity(Math.max(1, Number(cartItemForCurrentItem.quantity) || 1));
      setInstructions(cartItemForCurrentItem.instructions || "");
    } else {
      setQuantity(1);
      setInstructions("");
    }
  }, [
    item,
    cartItemForCurrentItem?.quantity,
    cartItemForCurrentItem?.instructions,
    cartItemForCurrentItem?.name
  ]);

  // initialize favorite state from Firestore (if user logged in)
  useEffect(() => {
    let mounted = true;
    const initFav = async () => {
      try {
        const stored = localStorage.getItem('user');
        if (!stored) return;
        const u = JSON.parse(stored);
        if (!u || !u.phone) return;
        const customerRef = doc(db, 'Restaurant', APP_RESTAURANT_ID, 'customers', u.phone);
        const snap = await getDoc(customerRef);
        if (!mounted) return;
        if (!snap.exists()) {
          setIsFavorited(false);
          return;
        }
        const data = snap.data();
        const liked = Array.isArray(data.likedItems) ? data.likedItems : [];
        // consider match by id or name
        const match = liked.find(li => (li.id && item.id && String(li.id) === String(item.id)) || normalizeString(li.name) === normalizeString(item.name));
        setIsFavorited(Boolean(match));
      } catch (err) {
        console.error('Error initializing favorite state', err);
      }
    };
    initFav();
    return () => { mounted = false; };
  }, [item]);

  useEffect(() => {
    if (!item && id) {
      const fetchItem = async () => {
        try {
          const querySnapshot = await getDocs(collection(db, "Restaurant", APP_RESTAURANT_ID, "menu"));
          const productsData = settleMenuItems(querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
          const foundItem = productsData.find(product => product.name.replace(/\s+/g, '-').toLowerCase() === id);
          if (foundItem) {
            setItem(foundItem);
          } else {
            setError('Item not found');
          }
          setLoading(false);
        } catch (err) {
          setError(err.message);
          setLoading(false);
        }
      };
      fetchItem();
    }
  }, [item, id]);

  if (loading) return <div className="itemdetails-loading">Loading item details...</div>;
  if (error) return <div className="itemdetails-error">{error}</div>;
  if (!item) return <div className="itemdetails-error">No item data found.</div>;

  // Find current item index and next/previous items
  // Note: For swipe functionality, we would need to fetch all products or use a context.
  // For now, disable swipe or implement later.
  const nextItem = null;
  const prevItem = null;

  // Swipe handlers
  const minSwipeDistance = 50;

  const onTouchStart = (e) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e) => setTouchEnd(e.targetTouches[0].clientX);

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;

    if (isLeftSwipe && nextItem) {
      // Swipe left - next item
      navigate(getPathWithTable(`/item/${nextItem.name.replace(/\s+/g, '-').toLowerCase()}`), { state: { item: nextItem } });
    }
    if (isRightSwipe && prevItem) {
      // Swipe right - previous item
      navigate(getPathWithTable(`/item/${prevItem.name.replace(/\s+/g, '-').toLowerCase()}`), { state: { item: prevItem } });
    }
  };

  const handleBack = (e) => {
    e.stopPropagation();
    navigate(getPathWithTable('/menu'));
  };

  const handleQuantityChange = (delta) => {
    setQuantity(prev => Math.max(1, prev + delta));
  };

  const handleAddToCart = () => {
    if (isCurrentSelectionAdded) return;
    setIsModalOpen(true);
  };

  const completeAddToCart = (instructionText = "", shouldSaveInstructions = false) => {
    const cleanedInstructions = instructionText.trim();
    if (cartItemForCurrentItem) {
      updateQuantity(cartItemForCurrentItem.name, quantity);
      if (shouldSaveInstructions) {
        updateInstructions(cartItemForCurrentItem.name, cleanedInstructions);
      }
    } else {
      addToCart(item, quantity, shouldSaveInstructions ? cleanedInstructions : "");
    }
    setIsModalOpen(false);
    setInstructions(shouldSaveInstructions ? cleanedInstructions : (cartItemForCurrentItem?.instructions || ""));
  };

  const handleSaveInstructions = () => {
    completeAddToCart(instructions, true);
  };

  const handleCancelInstructions = () => {
    completeAddToCart("", false);
  };

  const handleFavoriteToggle = async () => {
    // toggle and persist to Firestore under customers/<phone>.likedItems
    try {
      const stored = localStorage.getItem('user');
      if (!stored) {
        // Not logged in - optionally navigate to login or show toast
        notify('Please login to save favorites');
        return;
      }
      const u = JSON.parse(stored);
      if (!u || !u.phone) {
        notify('Please login to save favorites');
        return;
      }

      const customerRef = doc(db, 'Restaurant', APP_RESTAURANT_ID, 'customers', u.phone);
      const snap = await getDoc(customerRef);
      const existing = snap.exists() ? (Array.isArray(snap.data().likedItems) ? snap.data().likedItems : []) : [];

      if (!isFavorited) {
        // add
        const payload = {
          id: item.id || item.productId || item.name,
          name: item.name,
          image: item.image || '',
          price: item.price || '',
          addedAt: new Date().toISOString()
        };
        // prepend so newest appear first
        const newArr = [payload, ...existing.filter(Boolean)];
        await setDoc(customerRef, { likedItems: newArr }, { merge: true });
        setIsFavorited(true);
      } else {
        // remove by id or name
        const newArr = existing.filter(li => !( (li.id && item.id && String(li.id) === String(item.id)) || normalizeString(li.name) === normalizeString(item.name) ));
        await setDoc(customerRef, { likedItems: newArr }, { merge: true });
        setIsFavorited(false);
      }
    } catch (err) {
      console.error('Error toggling favorite', err);
    }
  };

  const totalPrice = (parseFloat(String(item.price || '').replace(/[^0-9.\-]/g, '')) * quantity).toFixed(2);

  return (
    <div
      className="itemdetails-overlay"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      {/* HEADER */}
      <div className="itemdetails-header">
        <button className="bac-button" onClick={handleBack} aria-label="Go back">
          <FiArrowLeft size={22} />
        </button>
      </div>

      {/* IMAGE */}
      <div className="itemdetails-image-container">
        {item.videos ? (
          <video
            src={item.videos}
            poster={resolvedImage || item.image || getPlaceholder('No Image')}
            autoPlay
            loop
            muted
            className="itemdetails-image"
            onError={(e) => {              console.warn('Media poster failed', e.target.poster, 'item', item && (item.id || item.name));              e.target.poster = getPlaceholder('No Image');
            }}
          />
        ) : (
          <img src={resolvedImage || item.image || getPlaceholder('No Image')} alt={item.name} className="itemdetails-image" onError={(e) => { console.warn('Image load failed', e.target.src, 'item', item && (item.id || item.name)); e.target.src = getPlaceholder('No Image'); }} />
        )}
      </div>

      {/* swipe indicator removed per design request */}

      {/* INFO SECTION */}
      <div className="itemdetails-info">
        <div className="itemdetails-header-row">
          <h1 className="itemdetails-title">{item.name}</h1>
<div role="button" tabIndex={0} onKeyDown={activateOnKey}
    className="favorite-btn"
    onClick={handleFavoriteToggle}
>

    {isFavorited ? (
        <FaHeart className="favorite-active" size={24}/>
    ) : (
        <FiHeart className="favorite-default" size={24} />
    )}

</div>
        </div>



        <p className="itemdetails-description">{item.description}</p>

        {/* Quantity Controls */}
        <div className="quantity-section">
          <button
            className="qty-btn"
            onClick={() => handleQuantityChange(-1)}
          >
            <FiMinus/>
          </button>
          <span className="qty-value">{quantity}</span>
          <button className="qty-btn" onClick={() => handleQuantityChange(1)}>
            <FiPlus/>
          </button>
        </div>

        {/* BOTTOM BAR */}
        <div className="bottom-bar">
          <div className="price-section">
            <p className="price-label">Total Price</p>
            <p className="price-value">₹{totalPrice}</p>
          {getPriceDisplay(item).isOffer && (
            <p className="offer-was">
              Offer price · was <s>₹{getPriceDisplay(item).original}</s> each
            </p>
          )}
          </div>
          <button
            className={`add-to-cart-btn ${isCurrentSelectionAdded ? 'added' : cartItemForCurrentItem ? 'needs-update' : ''}`}
            onClick={handleAddToCart}
            disabled={isCurrentSelectionAdded}
          >
            {isCurrentSelectionAdded ? (
              <>
                <FiCheck size={18} /> Added
              </>
            ) : cartItemForCurrentItem ? (
              <>
                <FiShoppingCart size={18} /> {actionLabel}
              </>
            ) : (
              <>
                <FiShoppingCart size={18} /> {actionLabel}
              </>
            )}
          </button>
        </div>

        {/* MODAL */}
        {isModalOpen && (
          <div className="modal-overlay">
            <div className="modal-content">
              <h3>Food Instructions</h3>
              <textarea
                placeholder="Add any special instructions..."
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                rows={4}
              />
              <div className="modal-buttons">
                <button className="cancel-btn" onClick={handleCancelInstructions}>
                  Cancel
                </button>
                <button className="save-btn" onClick={handleSaveInstructions}>
                  Save
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* show global footer inside overlay so footer is visible on item page */}
      <Footer
        onCartClick={() => navigate(getPathWithTable('/cart'))}
        onHomeClick={() => navigate(getPathWithTable('/menu'))}
        onProfileClick={() => navigate(getPathWithTable('/profile'))}
      />

    </div>
  );
}

export default ItemDetails;
