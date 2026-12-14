import React, { useState, useEffect, useRef } from "react";
import { ChevronLeft, Minus, Plus, Edit3, Trash2 } from "lucide-react";
import Footer from "../Footer/Footer";
import { useCart } from "../context/CartContext";
import { useNavigate } from "react-router-dom";
import { useTableNumber } from "../hooks/useTableNumber";
import { doc, getDoc, setDoc, onSnapshot, serverTimestamp, collection, getDocs } from "firebase/firestore";
import { app, db, subscribeAcceptingOrders } from "../firebaseConfig";
import { CLIENT_CAPS, TAB_CLIENT_CAPS } from "../config/clientCaps";
import { readTab, onPostpaidTab } from "../tab/tabSession";
import { serverOrdersEnabled, placeOrderOnServer } from "../utils/serverOrders";
import "./Cart.css";
import { getPlaceholder } from "../utils/placeholder";
import resolveImageUrl from "../utils/storageResolver";
import { parseOrderTimestamp, createOrderTimestamp } from "../utils/orderDateTime";
import { generateDisplayOrderId } from "../utils/displayOrderIdGenerator";
import { safeGetUser } from "../utils/userStorage";
import Loading from "../Loading";
import { calculateBilling, billRows, billForOrder } from "../utils/billing";
import useBillingConfig from "../hooks/useBillingConfig";
import { HiOutlineShoppingCart } from "react-icons/hi2";
import {
  parsePriceValue,
  getCustomizationGroups,
  buildSelectedOptions,
  normalizeGroupOptions,
} from "../utils/pricing";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import notify from "../utils/notify";
import { activateOnKey } from "../utils/a11y";
import { ComboEditSheet } from "../components/ComboBuilder/ComboBuilder";
import "../components/ComboBuilder/ComboBuilder.css";
import { trackStatus } from "../utils/trackStatus";
function Cart({ onBackClick }) {
  const [activeTab, setActiveTab] = useState("Current Order");
  const { cartItems, updateQuantity, updateInstructions, updateSelectedOptions, removeFromCart, clearCart, getTotalPrice, saveOrderTempState, addCombo } = useCart();
  const [editingOptionsKey, setEditingOptionsKey] = useState(null);
  // The combo line being re-picked (Maroon combos): { cartKey, comboId, picks, quantity }.
  const [editingCombo, setEditingCombo] = useState(null);
  const [tempCustomSelections, setTempCustomSelections] = useState({});
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  // On a pay-later table tab the button says so (and the order goes on the tab).
  const payLater = serverOrdersEnabled() && onPostpaidTab(readTab());

  const handleClearCart = () => {
    clearCart();
    setShowClearConfirm(false);
  };

  const handleStartEditOptions = (item, groups) => {
    const initial = {};
    groups.forEach((g) => {
      const match = (item.selectedOptions || []).find((o) => o.group === g.label);
      if (match) initial[g.id] = match.label;
    });
    setTempCustomSelections(initial);
    setEditingOptionsKey(item.cartKey);
  };

  const handleSaveOptions = (item, groups) => {
    const newSelectedOptions = buildSelectedOptions(groups, tempCustomSelections);
    updateSelectedOptions(item.cartKey, newSelectedOptions);
    setEditingOptionsKey(null);
  };

  const handleCancelEditOptions = () => {
    setEditingOptionsKey(null);
  };
  // Live Firestore order-tracking list for the "Order Track" tab — deliberately
  // named differently from CartContext's `orderHistory` (a separate, unrelated
  // piece of state) so the two are never confused with one another.
  const [orderTrackList, setOrderTrackList] = useState([]);
  const deliveredTimers = useRef({});
  const [editingInstructions, setEditingInstructions] = useState(null);
  const [tempInstructions, setTempInstructions] = useState("");
  const [resolvedImages, setResolvedImages] = useState({});
  const [isSavingCart, setIsSavingCart] = useState(false);
  // setIsSavingCart(true) doesn't take effect until the next render, so a
  // double-tap on a slow connection can slip two calls through before the
  // Checkout button actually disables. This ref is checked/set synchronously.
  const isSavingCartRef = useRef(false);
  const [acceptingOrders, setAcceptingOrders] = useState(true);
  const [checkoutBlockedMessage, setCheckoutBlockedMessage] = useState("");
  const navigate = useNavigate();
  const { getPathWithTable } = useTableNumber();

  // Live "is the restaurant accepting new orders" flag, read off the same
  // Restaurant/{id}.acceptingOrders field the admin dashboard toggle writes.
  useEffect(() => {
    const unsub = subscribeAcceptingOrders((value) => {
      setAcceptingOrders(value);
      if (value) setCheckoutBlockedMessage("");
    });
    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, []);

  useEffect(() => {
    let unsub = null;
    const stored = localStorage.getItem("user");
    if (!stored) return;

    const u = JSON.parse(stored);
    if (!u || !u.phone) return;

    const customerRef = doc(db, "Restaurant", APP_RESTAURANT_ID, "customers", u.phone);
    unsub = onSnapshot(customerRef, (snap) => {
      if (!snap.exists()) {
        setOrderTrackList([]);
        return;
      }

      const data = snap.data();
      const arr = Array.isArray(data.pastOrders) ? data.pastOrders : [];
      // Filter out rejected/cancelled/declined orders
      const rejectedStatuses = new Set(["rejected", "cancelled", "canceled", "declined"]);
      const filteredArr = arr.filter((order) => {
        const status = (order.status || order.paymentStatus || "").toLowerCase().trim();
        return !rejectedStatuses.has(status);
      });
      const now = Date.now();
      const mapped = filteredArr
        .map((order, idx) => {
          const { status: displayStatus, label: statusLabel } = trackStatus(order);

          const ts = parseOrderTimestamp(order);
          // Stable fallback identity for orders without an `id` — derived from
          // content that doesn't shift if this array gets filtered/re-sorted,
          // unlike the raw array index (which would point the delivered-timer
          // at the wrong order once the list changes shape).
          const orderKey = order.id || `notime-${order.time || order.createdAt || order.createdAtMs || ""}-${order.username || ""}`;
          if (displayStatus === "Delivered") {
            const deliveredAt = parseOrderTimestamp({
              deliveredAt: order.deliveredAt,
              createdAt: order.createdAt,
              createdAtMs: order.createdAtMs,
              time: order.time,
            });
            const msSinceDelivered = now - deliveredAt.getTime();
            if (msSinceDelivered < 5 * 60 * 1000) {
              if (!deliveredTimers.current[orderKey]) {
                deliveredTimers.current[orderKey] = setTimeout(() => {
                  setOrderTrackList((prev) => prev.filter((o) => (o.id || o._idx) !== orderKey));
                  delete deliveredTimers.current[orderKey];
                }, Math.max(2 * 60 * 1000, 5 * 60 * 1000 - msSinceDelivered));
              }
              return { ...order, id: orderKey, status: displayStatus, statusLabel, timestamp: ts, _idx: idx };
            }
            return null;
          }

          return { ...order, id: orderKey, status: displayStatus, statusLabel, timestamp: ts, _idx: idx };
        })
        .filter(Boolean);

      mapped.sort((a, b) => b.timestamp - a.timestamp);
      setOrderTrackList(mapped);
    });

    return () => {
      if (unsub) unsub();
      Object.values(deliveredTimers.current).forEach(clearTimeout);
      deliveredTimers.current = {};
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const resolve = async () => {
      try {
        const entries = await Promise.all(
          cartItems.map(async (it) => {
            const key = it.name || it.id || JSON.stringify(it);
            const img = it.image || it.imageURL || it.imageUrl || it.image_url || it.img || "";
            if (!img) return [key, ""];
            try {
              if (img.startsWith("gs://")) {
                const r = await resolveImageUrl(img);
                if (r) return [key, r];
                console.warn("Cart: resolveImageUrl returned no URL for", img, "item=", it.name || it.id);
                return [key, ""];
              }
              if (!img.startsWith("http://") && !img.startsWith("https://") && !img.startsWith("data:") && !img.startsWith("blob:")) {
                const r = await resolveImageUrl(img);
                if (r) return [key, r];
              }
              return [key, img];
            } catch (e) {
              console.warn("Cart: error resolving image", img, e);
              return [key, ""];
            }
          })
        );
        if (cancelled) return;
        const map = Object.fromEntries(entries.filter(Boolean));
        setResolvedImages(map);
      } catch (e) {
        /* ignore */
      }
    };

    if (cartItems && cartItems.length) resolve();
    return () => {
      cancelled = true;
    };
  }, [cartItems]);

  const handleContinueShopping = () => {
    navigate(getPathWithTable("/menu"));
  };

  const handleEditInstructions = (cartKey, currentInstructions) => {
    setEditingInstructions(cartKey);
    setTempInstructions(currentInstructions);
  };

  const handleSaveInstructions = (cartKey) => {
    updateInstructions(cartKey, tempInstructions);
    setEditingInstructions(null);
  };

  const handleCancelEdit = () => {
    setEditingInstructions(null);
    setTempInstructions("");
  };

  const handleCheckout = async () => {
    if (cartItems.length === 0) {
      notify("Your cart is empty");
      return;
    }

    // Gate on the restaurant's live "accepting orders" toggle before doing
    // any work — do not create/write the pending order if it's off.
    if (!acceptingOrders) {
      setCheckoutBlockedMessage(
        "This restaurant is not accepting orders right now. Please try again later."
      );
      return;
    }
    if (isSavingCartRef.current) return;
    isSavingCartRef.current = true;
    setCheckoutBlockedMessage("");

    // Re-validate against the live menu before writing an order — a cart
    // can sit around for a while (saved to localStorage, restored after a
    // refresh) and nothing else guarantees an item that got deleted or
    // marked unavailable in the meantime is caught before checkout.
    try {
      const menuSnap = await getDocs(collection(db, "Restaurant", APP_RESTAURANT_ID, "menu"));
      const liveItemsByName = new Map(
        menuSnap.docs.map((d) => [String(d.data().name || "").trim().toLowerCase(), d.data()])
      );
      const unavailableNames = cartItems
        // Combos are checked by the server, sub-dish by sub-dish.
        .filter((ci) => ci.kind !== "combo")
        .filter((ci) => {
          const live = liveItemsByName.get(String(ci.name || "").trim().toLowerCase());
          return !live || live.availability === "No";
        })
        .map((ci) => ci.name);
      if (unavailableNames.length > 0) {
        setCheckoutBlockedMessage(
          `No longer available: ${unavailableNames.join(", ")}. Please remove ${unavailableNames.length > 1 ? "these items" : "this item"} from your cart to continue.`
        );
        isSavingCartRef.current = false;
        return;
      }
    } catch (err) {
      // Don't block checkout on a failed availability check itself (e.g.
      // transient network issue) — only on a confirmed unavailable item.
      console.warn("Cart: menu availability check failed, proceeding without it", err);
    }

    setIsSavingCart(true);
    let orderId = null;

    // A pay-later table: the round goes on the table's tab, no payment now.
    const tab = readTab();
    if (serverOrdersEnabled() && onPostpaidTab(tab)) {
      try {
        await placeOrderOnServer({
          app, rid: APP_RESTAURANT_ID, cartItems, tableNo: tab.tableNo, sessionId: tab.sessionId, clientCaps: [...TAB_CLIENT_CAPS],
        });
        clearCart();
        notify("Order placed. You pay at the end.", "success");
        navigate("/tab");
      } catch (err) {
        setCheckoutBlockedMessage(err?.message || "Couldn't place your order. Please try again.");
      } finally {
        setIsSavingCart(false);
        isSavingCartRef.current = false;
      }
      return;
    }

    try {
      const user = safeGetUser();
      const tableNumber = localStorage.getItem("tableNumber") || "1";
      if (!user || !user.phone) {
        throw new Error("User not logged in or phone number missing");
      }
      const phoneNumber = user.phone;
      let orderForFirestore;
      let billing;

      if (serverOrdersEnabled()) {
        // The server prices the dishes and numbers the order; the diner picks
        // how to pay once staff confirm it (Payments.jsx). Nothing is written
        // from the browser.
        orderForFirestore = await placeOrderOnServer({
          app, rid: APP_RESTAURANT_ID, cartItems, tableNo: tableNumber, confirmFirst: true, clientCaps: [...CLIENT_CAPS],
        });
        orderId = orderForFirestore.id;
        billing = {
          subtotal: orderForFirestore.subtotal,
          taxes: orderForFirestore.taxes,
          packing: 0,
          discount: 0,
          total: orderForFirestore.total,
        };
      } else {
      const customerRef = doc(db, "Restaurant", APP_RESTAURANT_ID, "customers", phoneNumber);
      const customerSnap = await getDoc(customerRef);
      let pastOrders = [];
      if (customerSnap.exists()) {
        const data = customerSnap.data();
        pastOrders = Array.isArray(data.pastOrders) ? data.pastOrders : [];
      }

      // Garbage-collect stale unpaid orders (abandoned mid-checkout by a
      // crash/refresh/closed tab, which skips the explicit back-navigation
      // cleanup) so they don't accumulate in Firestore forever. Only orders
      // still unpaid after a full hour are dropped — anything newer is left
      // alone in case it's a payment still genuinely in progress.
      const ONE_HOUR_MS = 60 * 60 * 1000;
      const now = Date.now();
      pastOrders = pastOrders.filter((o) => {
        if (o.paymentStatus !== "unpaid") return true;
        const createdMs = o.createdAtMs || (o.createdAt ? new Date(o.createdAt).getTime() : null) || (o.time ? new Date(o.time).getTime() : null);
        if (!createdMs || Number.isNaN(createdMs)) return true;
        return now - createdMs < ONE_HOUR_MS;
      });

      // Generate order ID
      try {
        orderId = await generateDisplayOrderId();
        if (!orderId) {
          throw new Error("generateDisplayOrderId returned empty value");
        }
        console.log("Generated order ID:", orderId);
      } catch (displayIdErr) {
        console.warn("Failed to generate order ID, creating fallback:", displayIdErr);
        orderId = `ORD-${Date.now()}`;
      }

      if (!orderId) {
        throw new Error("Failed to generate order ID");
      }

      const orderTimestamp = createOrderTimestamp();

      // Same bill as the on-screen summary, so what the customer sees is what's recorded.
      const orderBilling = calculateBilling(cartItems, null);
      const orderPacking = orderBilling.bill.charges;
      const orderDiscount = orderBilling.bill.discount;
      const orderTotal = orderBilling.total;

      // Create order object without payment method
      orderForFirestore = {
        id: orderId,
        items: cartItems.map(({ name, price, quantity, instructions, effectivePrice, selectedOptions }) => ({
          name,
          price,
          quantity,
          instructions: instructions || "",
          effectivePrice: effectivePrice ?? parsePriceValue(price),
          customizations: (selectedOptions || []).map((o) => ({ label: o.group, option: o.label, price: o.price })),
        })),
        subtotal: orderBilling.subtotal,
        taxes: orderBilling.taxes,
        packing: orderPacking,
        discount: orderDiscount,
        total: orderTotal,
        platformFee: orderBilling.platformFee,
        restaurantAmount: orderBilling.restaurantAmount,
        bill: billForOrder(orderBilling),
        paymentMethod: "", // No payment method yet — will be set after confirmation
        status: "Pending",
        tableNo: tableNumber,
        time: orderTimestamp.time,
        createdAt: orderTimestamp.createdAt,
        createdAtMs: orderTimestamp.createdAtMs,
        paymentStatus: "unpaid",
        verificationCode: null,
        OnlinePayMethod: "",
        // Mark this as awaiting restaurant confirmation
        awaitingConfirmation: true,
      };

      console.log("Sending order to restaurant for confirmation:", orderForFirestore);

      // Save to Firestore
      pastOrders.push(orderForFirestore);
      await setDoc(customerRef, { pastOrders, lastOrderAt: serverTimestamp() }, { merge: true });
      console.log("Order saved to Firestore — awaiting restaurant confirmation");
      billing = {
        subtotal: orderBilling.subtotal,
        taxes: orderBilling.taxes,
        packing: orderPacking,
        discount: orderDiscount,
        total: orderTotal,
      };
      } // end of the in-browser order flow (VITE_ORDER_API not "server")

      // Store pending order ID for AwaitingConfirmation page
      sessionStorage.setItem("pendingOrderId", orderId);
      localStorage.setItem("orderin_awaiting_orderId", orderId);

      // Store a backup for recovery
      const pendingOrderBackup = {
        phoneNumber,
        restaurantId: APP_RESTAURANT_ID,
        order: orderForFirestore,
      };
      sessionStorage.setItem("pendingOrderForFirestore", JSON.stringify(pendingOrderBackup));
      localStorage.setItem("pendingOrderForFirestore", JSON.stringify(pendingOrderBackup));

      // Save temp state for recovery on page refresh
      saveOrderTempState(orderId, cartItems, billing, "unpaid");

      // Keep isSavingCart=true until navigation completes to prevent duplicate orders.
      // Use replace:true to prevent going back to checkout state
      setTimeout(() => {
        navigate(getPathWithTable("/awaiting-confirmation"), { replace: true });
        setTimeout(() => {
          setIsSavingCart(false);
          isSavingCartRef.current = false;
        }, 100);
      }, 100);
    } catch (err) {
      setIsSavingCart(false);
      isSavingCartRef.current = false;
      console.error("Error sending order to restaurant:", err);
      notify("Failed to send order: " + err.message);
    }
  };

  const formatPrice = (price) => `₹${price.toFixed(2)}`;

  const getCartItemImage = (item) => {
    const key = item.name || item.id || JSON.stringify(item);
    const resolved = resolvedImages[key];
    const image = item.image || "";

    if (resolved) return resolved;
    if (typeof image === "string" && image && !image.startsWith("gs://")) return image;
    return getPlaceholder("No Image");
  };

  const subtotal = cartItems.reduce(
    (sum, item) => sum + (item.effectivePrice ?? parsePriceValue(item.price)) * (Number(item.quantity) || 0),
    0
  );
  const { loaded: billingLoaded } = useBillingConfig(); // re-render when the restaurant's billing settings load
  // Payment method isn't chosen yet; Cash may round the total at checkout.
  const billing = calculateBilling(cartItems, null);
  const grandTotal = billing.total;

  return (
    <div className="cart-container">
      <Loading isLoading={isSavingCart} />
      <header className="cart-header">
        <div role="button" tabIndex={0} onKeyDown={activateOnKey} className="back-icon" onClick={() => { if (onBackClick) onBackClick(); else navigate(getPathWithTable("/menu")); }}>
          <ChevronLeft size={20} />
        </div>
        <div>
          <p className="cart-eyebrow">Premium checkout</p>
          <h1 className="cart-title">Your Cart</h1>
        </div>
      </header>

      <div className="cart-tabs">
        <div role="button" tabIndex={0} onKeyDown={activateOnKey} className={`tab-item ${activeTab === "Current Order" ? "active" : ""}`} onClick={() => setActiveTab("Current Order")}>
          Current Order
        </div>
        <div role="button" tabIndex={0} onKeyDown={activateOnKey} className={`tab-item ${activeTab === "Order Track" ? "active" : ""}`} onClick={() => setActiveTab("Order Track")}>
          Order Track
        </div>
      </div>

      <div className="divider" />

      {activeTab === "Current Order" ? (
        cartItems.length === 0 ? (
           <div className="empty-cart">
    <div className="empty-cart-icon">
        <HiOutlineShoppingCart />
    </div>

    <h2>Your cart is empty</h2>

    <p>
        Looks like you haven't added
        <br />
        anything yet.
    </p>

    <button
        className="continue-shopping-btn"
        onClick={handleContinueShopping}
    >
        Continue Shopping
    </button>
</div>
        ) : (
          <div className="cart-content">
            <div className="cart-list">
              {cartItems.map((item, index) => {
                const itemPrice = item.effectivePrice ?? parsePriceValue(item.price);
                const quantity = Number(item.quantity) || 0;
                const itemTotal = itemPrice * quantity;
                const cartKey = item.cartKey || item.name;
                const isCombo = item.kind === "combo";
                const customizationGroups = isCombo ? [] : getCustomizationGroups(item);
                const isEditingOptions = editingOptionsKey === cartKey;

                return (
                  <article key={cartKey || index} className="cart-item">
                    <div className="cart-item-media">
                      <img
                        src={getCartItemImage(item)}
                        alt={item.name}
                        className="cart-item-image"
                        onError={(e) => {
                          console.warn("Cart image load failed", e.currentTarget.src, "item=", item && (item.id || item.name));
                          e.currentTarget.src = getPlaceholder("No Image");
                        }}
                      />
                    </div>

                    <div className="cart-item-details">
                      <div className="cart-item-main">
                        <div className="cart-item-copy">
                          <div className="item-title-row">
                            <h3 className="cart-item-name">{item.name}</h3>
                          </div>
                          <div className="price-row">
                            <p className="cart-item-price">{formatPrice(itemPrice)}</p>
                            <span className="price-meta">each</span>
                          </div>
                          {isCombo && (
                            <>
                              <ul className="combo-subitems" aria-label={`In ${item.name}`}>
                                {(item.combo?.items || []).map((sub, sIdx) => (
                                  <li key={sIdx}>
                                    {Number(sub.quantity) > 1 ? `${sub.quantity} × ` : ""}{sub.name}
                                    {Array.isArray(sub.selectedOptions) && sub.selectedOptions.length > 0 && ` (${sub.selectedOptions.map((o) => o.label).join(", ")})`}
                                  </li>
                                ))}
                              </ul>
                              {Number(item.combo?.discountUnit) > 0 && (
                                <p className="combo-saving">You save {formatPrice(Number(item.combo.discountUnit) * quantity)}</p>
                              )}
                            </>
                          )}
                          {!isEditingOptions && Array.isArray(item.selectedOptions) && item.selectedOptions.length > 0 && (
                            <div className="cart-item-options">
                              {item.selectedOptions.map((opt, oIdx) => (
                                <span key={oIdx} className="cart-item-option-chip">
                                  {opt.group ? `${opt.group}: ${opt.label}` : opt.label}
                                  {opt.price > 0 && <span className="cart-item-option-chip-price"> +₹{opt.price}</span>}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="cart-item-subtotal">
                          <span>Item total</span>
                          <strong>{formatPrice(itemTotal)}</strong>
                        </div>
                      </div>

                      <div className="cart-item-actions">
                        <div className="quantity-controls" aria-label={`${item.name} quantity`}>
                          <button
                            className="qty-btn"
                            aria-label={`Decrease ${item.name} quantity`}
                            disabled={item.quantity <= 1}
                            onClick={() => updateQuantity(cartKey, item.quantity - 1)}
                          >
                            <Minus size={16} />
                          </button>
                          <span className="qty-value">{quantity}</span>
                          <button className="qty-btn" aria-label={`Increase ${item.name} quantity`} onClick={() => updateQuantity(cartKey, item.quantity + 1)}>
                            <Plus size={16} />
                          </button>
                        </div>

                        <div className="action-buttons">
                          {customizationGroups.length > 0 && (
                            <button
                              className="edit-instructions-btn"
                              onClick={() =>
                                isEditingOptions
                                  ? handleCancelEditOptions()
                                  : handleStartEditOptions(item, customizationGroups)
                              }
                            >
                              <Edit3 size={14} />
                              <span>{isEditingOptions ? "Cancel options" : "Edit options"}</span>
                            </button>
                          )}
                          {isCombo && (
                            <button
                              className="edit-instructions-btn"
                              onClick={() => setEditingCombo({ cartKey, comboId: item.comboId || item.id, picks: item.picks || [], quantity })}
                            >
                              <Edit3 size={14} />
                              <span>Edit</span>
                            </button>
                          )}
                          <button className="edit-instructions-btn" onClick={() => handleEditInstructions(cartKey, item.instructions || "")}>
                            <Edit3 size={14} />
                            <span>{item.instructions ? "Edit notes" : "Add notes"}</span>
                          </button>
                          <button className="remove-btn" aria-label={`Remove ${item.name}`} onClick={() => removeFromCart(cartKey)}>
                            <Trash2 size={16} />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>

                      {isEditingOptions && (
                        <div className="cart-customize-section">
                          {customizationGroups.map((group) => {
                            const options = normalizeGroupOptions(group.options);
                            return (
                              <div className="cart-customize-group" key={group.id || group.label}>
                                <p className="cart-customize-label">{group.label}</p>
                                <div className="cart-chip-row">
                                  {options.map((opt) => {
                                    const isActive = tempCustomSelections[group.id] === opt.label;
                                    return (
                                      <button
                                        type="button"
                                        key={opt.label}
                                        className={`cart-option-chip ${isActive ? "active" : ""}`}
                                        onClick={() =>
                                          setTempCustomSelections((prev) => ({ ...prev, [group.id]: opt.label }))
                                        }
                                      >
                                        {opt.label}
                                        {opt.price > 0 && <span className="cart-option-chip-price"> +₹{opt.price}</span>}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                          <div className="cart-customize-actions">
                            <button
                              className="cart-customize-save"
                              onClick={() => handleSaveOptions(item, customizationGroups)}
                            >
                              Save Options
                            </button>
                            <button className="cart-customize-cancel" onClick={handleCancelEditOptions}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="instructions-section">
                        {editingInstructions === cartKey ? (
                          <div className="edit-instructions">
                            <textarea
                              value={tempInstructions}
                              onChange={(e) => setTempInstructions(e.target.value)}
                              placeholder="Add instructions..."
                              rows={2}
                            />
                            <div className="edit-buttons">
                              <button onClick={() => handleSaveInstructions(cartKey)}>Save</button>
                              <button onClick={handleCancelEdit}>Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <div className="instructions-display">
                            {item.instructions ? (
                              <span className="notes-chip">Notes: {item.instructions}</span>
                            ) : (
                              <span className="notes-chip notes-placeholder">Add notes for the kitchen</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* In the page, not floating: as a fixed button it covered the order
                summary and Checkout on phones (final-ready audit). */}
            <div className="clear-cart-row">
              <button
                type="button"
                className="clear-cart-fab"
                aria-label="Clear cart"
                onClick={() => setShowClearConfirm(true)}
              >
                <Trash2 size={16} />
                <span>Clear Cart</span>
              </button>
            </div>

            <section className="summary-card">
              <div className="summary-heading">
                <h3>Order summary</h3>
                <p>Enjoy your meal with a premium checkout experience.</p>
              </div>
              <div className="summary-list">
                {billingLoaded && billRows(billing).map((line) => (
                  <div className="summary-row" key={line.code}>
                    <span>{line.label}</span>
                    <strong>{line.amount < 0 ? "-" : ""}{formatPrice(Math.abs(line.amount))}</strong>
                  </div>
                ))}
                <div className="summary-divider" />
                <div className="summary-row grand-total">
                  <span>Grand total</span>
                  <strong>{billingLoaded ? formatPrice(grandTotal) : "Calculating…"}</strong>
                </div>
              </div>
              {!acceptingOrders && (
                <div className="checkout-blocked-banner" role="alert">
                  This restaurant is not accepting orders right now. Please try again later.
                </div>
              )}
              {acceptingOrders && checkoutBlockedMessage && (
                <div className="checkout-blocked-banner" role="alert">
                  {checkoutBlockedMessage}
                </div>
              )}
              <div className="checkout-panel">
                <button
                  className="checkout-btn"
                  onClick={handleCheckout}
                  disabled={!acceptingOrders || isSavingCart}
                  title={!acceptingOrders ? "Restaurant is not accepting orders right now" : undefined}
                >
                  {isSavingCart ? "Placing Order…" : payLater ? "Place order, pay later" : "Checkout"}
                </button>
              </div>
            </section>
          </div>
        )
      ) : (
        <div className="order-track-content">
          <div className="order-track-list">
            {orderTrackList.length === 0 ? (
              <p className="empty-text">No orders to track</p>
            ) : (
              orderTrackList.map((order) => (
                <div key={order.id} className="order-track-item">
                  <div className="track-status">
                    <div className={`status-indicator ${order.status.toLowerCase()}`}>
                      {order.status === "Pending" && "⏳"}
                      {order.status === "Preparing" && "👨‍🍳"}
                      {order.status === "Ready" && "✅"}
                      {order.status === "Delivered" && "🚚"}
                      {order.status === "Paid" && "💳"}
                    </div>
                    <div className="status-details">
                      <h4>Order #{order.id}</h4>
                      <p className="status-text">{order.statusLabel || order.status}</p>
                      <p className="timestamp">{order.timestamp.toLocaleString()}</p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {showClearConfirm && (
        <div className="clear-cart-overlay" onClick={() => setShowClearConfirm(false)}>
          <div className="clear-cart-card" onClick={(e) => e.stopPropagation()}>
            <h3>Clear your cart?</h3>
            <p>This will remove all {cartItems.length} item{cartItems.length > 1 ? "s" : ""} from your cart.</p>
            <div className="clear-cart-actions">
              <button className="clear-cart-cancel" onClick={() => setShowClearConfirm(false)}>Cancel</button>
              <button className="clear-cart-confirm" onClick={handleClearCart}>Clear Cart</button>
            </div>
          </div>
        </div>
      )}

      {editingCombo && (
        <ComboEditSheet
          comboId={editingCombo.comboId}
          initialPicks={editingCombo.picks}
          onClose={() => setEditingCombo(null)}
          onSave={(line) => {
            addCombo({ ...line, quantity: editingCombo.quantity }, { replaceKey: editingCombo.cartKey });
            setEditingCombo(null);
          }}
        />
      )}
      <Footer onCartClick={() => navigate(getPathWithTable("/cart"))} onHomeClick={() => navigate(getPathWithTable("/menu"))} onProfileClick={() => navigate(getPathWithTable("/profile"))} />
    </div>
  );
}

export default Cart;
