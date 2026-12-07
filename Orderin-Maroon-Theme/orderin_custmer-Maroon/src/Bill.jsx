import React, { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useCart } from "./context/CartContext";
import { useTableNumber } from "./hooks/useTableNumber";
// html2pdf.js (and its jsPDF/html2canvas dependencies, ~250KB+ gzipped) is
// loaded on demand in downloadBill() below, not imported here — it was
// previously a static import, which meant every visitor downloaded the PDF
// library on page load even though it's only needed if they tap "Download".
import "./Bill.css";
import "./components/ComboBuilder/ComboBuilder.css";
import { db } from "./firebaseConfig";
import { parseOrderTimestamp } from "./utils/orderDateTime";
import { calculateBilling } from "./utils/billing";
import { safeGetUser } from "./utils/userStorage";
import WhatsAppBillPrompt from "./components/WhatsAppBill/WhatsAppBillPrompt";
import notify from "./utils/notify";
import InvoiceHeader from "./components/Invoice/InvoiceHeader";
import useAppBranding from "./brand/useAppBranding";
import TabBill from "./tab/TabBill";

/** /bill?tab=1: the pay-later table's bill (made by the server). Otherwise the order's bill. */
function Bill(props) {
  const [params] = useSearchParams();
  if (params.get("tab") === "1") return <TabBill />;
  return <OrderBill {...props} />;
}

function OrderBill() {
  const brand = useAppBranding(); // name on the bill (TODO F9)
  const navigate = useNavigate();
  const { orderHistory } = useCart();
  const { getPathWithTable } = useTableNumber();


  // Resolve order data dynamically: prefer pending order id, then orderHistory last item, then fallback
  const resolveOrder = () => {
    try {
      const pendingFromSession = sessionStorage.getItem('pendingOrderId');
      const pendingFromLocal = localStorage.getItem('orderin_countercode_orderId') || localStorage.getItem('orderin_orderId');
      const orderId = pendingFromSession || pendingFromLocal || null;

      let history = Array.isArray(orderHistory) ? orderHistory : [];
      if (!history.length) {
        try {
          const storedHistory = JSON.parse(localStorage.getItem('orderHistory') || '[]');
          history = Array.isArray(storedHistory) ? storedHistory : [];
        } catch (parseErr) {
          history = [];
        }
      }

      let found = null;
      if (orderId && history.length) {
        found = history.find(o => String(o.id) === String(orderId));
      }
      if (!found && history.length) {
        found = history[history.length - 1];
      }

      if (found) return found;

      return null;
    } catch (e) {
      console.warn('resolveOrder error', e);
      return null;
    }
  };

  const order = resolveOrder();
  if (!order) {
    return (
      <div className="bill-container">
        <div className="bill-empty">
          <h2>Receipt Not Available</h2>
          <p>We could not find a completed order for this receipt.</p>
          <button className="btn btn-primary" onClick={() => navigate(getPathWithTable('/menu'))}>Back to Menu</button>
        </div>
      </div>
    );
  }

  const id = order.id || localStorage.getItem('orderin_countercode_orderId') || localStorage.getItem('orderin_orderId') || 'unknown-order';
  const tableNo = order.tableNo || localStorage.getItem('tableNumber') || 1;
  const items = Array.isArray(order.items) ? order.items : [];
  // What the diner saved with combos (already inside the combo prices above).
  const comboSavings = Number(order.comboSavings) > 0
    ? Number(order.comboSavings)
    : items.reduce((acc, it) => acc + (it?.kind === "combo" ? (Number(it.combo?.discountUnit) || 0) * (parseInt(it.quantity ?? 1, 10) || 1) : 0), 0);
  const subtotal = order.subtotal ?? order.sub_total ?? order.subtotalAmount ?? null;
  const taxes = order.taxes ?? order.tax ?? order.taxesAmount ?? '0.00';
  const total = order.total ?? order.amount ?? order.totalAmount ?? '0.00';
  const paymentMethod = order.paymentMethod || order.payment || 'Cash';
  const orderDate = parseOrderTimestamp(order);

  // Ensure numeric parsing and compute subtotal from items if missing
  const parsedTaxes = parseFloat(taxes);
  const parsedTotal = parseFloat(total) || 0;
  const computedSubtotal = items.reduce((acc, it) => {
    const unit = parseFloat(it.price) || 0;
    const qty = parseInt(it.quantity ?? it.qty ?? 1, 10) || 1;
    return acc + unit * qty;
  }, 0);
  const safeSubtotal = subtotal != null ? (parseFloat(subtotal) || computedSubtotal) : computedSubtotal;
  const computedBilling = calculateBilling(items.length ? items : safeSubtotal, paymentMethod);
  const safeTaxes = (parsedTaxes || parsedTaxes === 0) ? parsedTaxes : computedBilling.taxes;
  const safeTotal = parsedTotal || computedBilling.total;
  // Orders placed since the billing engine store their exact bill lines.
  const billLines = Array.isArray(order.bill?.lines) ? order.bill.lines.filter((l) => l.code !== 'total') : null;

  // Transaction ID: persist a unique transaction id per order in localStorage map so it's stable forever
  const getOrCreateTransactionId = (orderId, method) => {
    try {
      const key = 'orderin_txns';
      const raw = localStorage.getItem(key);
      const map = raw ? JSON.parse(raw) : {};
      if (map && map[orderId]) return map[orderId];
      // create new id - prefer crypto.randomUUID when available
      const prefix = (method || 'TX').toString().toUpperCase().replace(/\s+/g, '')
        .replace(/[^A-Z0-9]/g, '') || 'TX';
      let uid = null;
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        uid = crypto.randomUUID();
      } else {
        uid = Date.now().toString(36) + Math.floor(Math.random() * 900000 + 100000).toString(36);
      }
      const txn = `${prefix}-${uid}`;
      map[orderId] = txn;
      try {
        localStorage.setItem(key, JSON.stringify(map));
      } catch (e) {
        console.warn('Could not persist transaction map', e);
      }
      return txn;
    } catch (e) {
      console.warn('getOrCreateTransactionId failed', e);
      return `${(paymentMethod||'TX').toUpperCase().replace(/\s+/g,'')}-${Date.now()}`;
    }
  };

  const transactionId = order.transactionId || getOrCreateTransactionId(id, paymentMethod);

  const handleBackClick = () => {
    navigate(getPathWithTable('/menu'));
  };

  const downloadBill = async () => {
    const element = document.getElementById("bill-content");
    if (!element) return;
    // Clone element and remove action buttons so they don't appear in PDF
    const clone = element.cloneNode(true);
    const actions = clone.querySelector('.actions');
    if (actions) actions.remove();

    // Create a temporary container for html2pdf
    const temp = document.createElement('div');
    temp.style.position = 'fixed';
    temp.style.left = '-10000px';
    temp.appendChild(clone);
    document.body.appendChild(temp);

    const opt = {
      margin: 0.2,
      filename: `receipt-${transactionId}.pdf`,
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: "in", format: "a4", orientation: "portrait" },
    };

    const { default: html2pdf } = await import("html2pdf.js");

    html2pdf().set(opt).from(clone).save().then(() => {
      // cleanup
      document.body.removeChild(temp);
    }).catch((e) => {
      console.error('Error generating PDF', e);
      document.body.removeChild(temp);
    });
  };

  const printReceipt = () => {
    const content = document.getElementById('bill-content');
    if (!content) return;
    // Clone and remove actions so buttons aren't printed
    const clone = content.cloneNode(true);
    const actions = clone.querySelector('.actions');
    if (actions) actions.remove();

    const styles = document.getElementById('bill-styles') ? document.getElementById('bill-styles').innerText : '';
    const css = `<style>${styles}</style>`;
    const newWin = window.open('', '_blank', 'toolbar=0,location=0,menubar=0');
    if (!newWin) {
      notify('Popup blocked. Allow popups for this site to print the bill.');
      return;
    }
    newWin.document.open();
    newWin.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Receipt</title>${css}</head><body>${clone.outerHTML}</body></html>`);
    newWin.document.close();
    setTimeout(() => {
      newWin.focus();
      newWin.print();
    }, 300);
  };

  return (
    <div className="bill-container">
      <div id="bill-styles" style={{display: 'none'}}>
{`.receipt { width: 320px; max-width: 88vw; margin: 20px auto; font-family: 'Courier New', Courier, monospace; color: #111; background: #fff; padding: 14px 18px; }
.receipt .business { text-align: center; font-weight: 700; font-size: 18px; letter-spacing: 1px; }
.receipt .address { text-align: center; font-size: 12px; margin-top: 6px; color: #333 }
.receipt .dotted { border-top: 2px dotted #444; margin: 10px 0; }
.receipt .items { font-size: 13px; margin-top: 6px; }
.receipt .item-row { display: flex; justify-content: space-between; gap: 8px; }
.receipt .item-name { flex: 1 1 auto; }
.receipt .item-price { width: 70px; text-align: right; }
.receipt .leaders { flex: 0 1 8px; text-align: center; color: #666 }
.receipt .summary { margin-top: 8px; font-size: 13px; }
.receipt .summary .row { display:flex; justify-content:space-between; margin:4px 0; }
.receipt .total { font-weight: 700; font-size: 16px; margin-top: 6px; display:flex; justify-content:space-between }
.receipt .paid-by { margin-top: 8px; display:flex; justify-content:space-between; font-size:13px }
.receipt .meta { font-size:11px; color:#333; margin-top:10px }
.receipt .thankyou { text-align:center; font-weight:700; margin-top:12px }
.receipt .small { font-size:11px }
.receipt .actions { display:flex; gap:8px; margin-top:12px }
.receipt .btn { flex:1; padding:8px 10px; border-radius:6px; border:1px solid #111; background:transparent; cursor:pointer; font-weight:600 }
.receipt .btn-primary { background:#111; color:#fff }
`}
      </div>

      <div className="bill-card" id="bill-content">
        <div className="receipt">
          <InvoiceHeader invoice={order.invoice} name={brand.displayName} />
          <div className="dotted" />

          <div className="items">
            {items.length > 0 ? items.map((item, idx) => {
              const unit = parseFloat(String(item.price || '').replace(/[^0-9.\-]/g, '')) || 0;
              const qty = parseInt(item.quantity ?? item.qty ?? 1, 10) || 1;
              const lineTotal = (unit * qty).toFixed(2);
              return (
                <React.Fragment key={idx}>
                  <div className="item-row">
                    <div className="item-name">{item.name}</div>
                    <div className="item-qty">{qty} x ₹{unit.toFixed(2)}</div>
                    <div className="item-price">₹{lineTotal}</div>
                  </div>
                  {item.kind === "combo" && Array.isArray(item.combo?.items) && (
                    <ul className="combo-subitems" aria-label={`In ${item.name}`}>
                      {item.combo.items.map((sub, sIdx) => (
                        <li key={sIdx}>
                          {Number(sub.quantity) > 1 ? `${sub.quantity} × ` : ""}{sub.name}
                          {Array.isArray(sub.selectedOptions) && sub.selectedOptions.length > 0 && ` (${sub.selectedOptions.map((o) => o.label).join(", ")})`}
                        </li>
                      ))}
                    </ul>
                  )}
                </React.Fragment>
              );
            }) : (
              <div className="item-row item-row-empty">
                <div className="item-name">No items recorded</div>
              </div>
            )}
          </div>

          <div className="dotted" />

          <div className="summary">
            {billLines ? (
              billLines.map((line) => (
                <div className="row" key={line.code}>
                  <span>{line.label}</span>
                  <span>{line.amount < 0 ? "-" : ""}₹{Math.abs(line.amount).toFixed(2)}</span>
                </div>
              ))
            ) : (
              <>
                <div className="row"><span>Items subtotal</span><span>₹{safeSubtotal.toFixed(2)}</span></div>
                <div className="row"><span>Charges &amp; fees</span><span>₹{safeTaxes.toFixed(2)}</span></div>
              </>
            )}
            <div className="total"><span>TOTAL</span><span>₹{safeTotal.toFixed(2)}</span></div>
            {comboSavings > 0 && (
              <div className="row combo-saving"><span>Combo savings</span><span>₹{comboSavings.toFixed(2)}</span></div>
            )}
          </div>

          <div className="dotted" />

          <div className="paid-by"><span>Paid By:</span><span>{paymentMethod}</span></div>

          <div className="meta small">
            <div>{`${orderDate.toLocaleDateString()} ${orderDate.toLocaleTimeString()}`}</div>
            <div>Transaction ID: {transactionId}</div>
            <div>Order ID: {id}</div>
          </div>

          <div className="dotted" />
          <div className="thankyou">Thank You For Supporting Local Business!</div>

          <div className="actions">
            <button className="btn" onClick={() => navigate(getPathWithTable('/menu'))}>Done</button>
            <button className="btn" onClick={printReceipt}>Print</button>
            <button className="btn btn-primary download-btn" onClick={downloadBill}>Download</button>
          </div>
        </div>
      </div>

     
      {/* Outside #bill-content so it is not printed or put in the PDF */}
      <WhatsAppBillPrompt
        bill={{
          orderId: id,
          date: orderDate,
          tableNo,
          items: items.map((it) => ({
            name: it.name,
            qty: parseInt(it.quantity ?? it.qty ?? 1, 10) || 1,
            unitPrice: parseFloat(String(it.price || "").replace(/[^0-9.\-]/g, "")) || 0,
          })),
          subtotal: safeSubtotal,
          taxes: safeTaxes,
          total: safeTotal,
          paymentMethod,
        }}
      />
    </div>
  );
}

export default Bill;
