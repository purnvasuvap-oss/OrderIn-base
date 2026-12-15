// GENERATED from shared/customer/legal/legalText.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Privacy policy, terms and refund policy (TODO F7).
 *
 * TEMPLATES for the buyer's lawyer, not legal advice. They are filled in
 * from the restaurant's own profile (Restaurant/{id}: Restaurant_name,
 * address, city, phone, email) and an optional `legal` map on the same
 * document:
 *   legal: { businessName, contactEmail, grievanceOfficer, jurisdiction,
 *            refundDays, reviewed }
 * Until legal.reviewed is true the pages show a "template" notice.
 * Country-neutral: names a law only as an example.
 */

export const LEGAL_KINDS = ["privacy", "terms", "refunds"];

export const LEGAL_TITLES = {
  privacy: "Privacy policy",
  terms: "Terms of use",
  refunds: "Cancellations and refunds",
};

const val = (v, fallback) => (typeof v === "string" && v.trim() ? v.trim() : fallback);

/** What the pages need from the restaurant document. */
export function legalInfo(restaurant = {}, platformName = "OrderIn") {
  const legal = restaurant.legal && typeof restaurant.legal === "object" ? restaurant.legal : {};
  const name = val(restaurant.Restaurant_name || restaurant.name, "the restaurant");
  return {
    name,
    businessName: val(legal.businessName, name),
    // Missing details are left out of the text, never printed as "[...]"
    // placeholders (Fix 9). `contact` is whichever of email/phone is set.
    address: [val(restaurant.address, ""), val(restaurant.city, "")].filter(Boolean).join(", "),
    email: val(legal.contactEmail, val(restaurant.email, "")),
    phone: val(restaurant.phone, ""),
    officer: val(legal.grievanceOfficer, "the restaurant's manager"),
    jurisdiction: val(legal.jurisdiction, "the place where the restaurant is located"),
    refundDays: Number(legal.refundDays) > 0 ? Number(legal.refundDays) : 7,
    reviewed: legal.reviewed === true,
    platform: val(platformName, "OrderIn"),
  };
}

/** The page as sections: [{ heading, paragraphs: [] }]. */
export function legalSections(kind, i) {
  if (kind === "privacy") {
    return [
      { heading: "Who we are", paragraphs: [
        `This policy explains how ${i.businessName} ("we")${i.address ? `, ${i.address},` : ""} handles your information when you order through this website. The ordering system is provided by ${i.platform}, which processes the data for us.`,
      ] },
      { heading: "What we collect", paragraphs: [
        "Your name and mobile number, to log you in, keep your orders together and contact you about an order.",
        "Your orders: items, prices, table number, time, and how you paid.",
        "Reviews and ratings you choose to leave, and requests such as calling a waiter.",
        "Payment details are entered on the payment provider's page (Razorpay). We receive only a payment reference and its status, never your card or bank details.",
        "Technical data needed to run the site safely: your device's IP address and browser, kept in security logs and to stop abuse.",
      ] },
      { heading: "Why we use it", paragraphs: [
        "To take, prepare and bill your order; to log you in (a one-time SMS code, then your password); to prevent fraud and abuse; to keep the accounts and tax records the law requires; and, if you agree, to show you offers.",
      ] },
      { heading: "Who we share it with", paragraphs: [
        `Only with the services that run this site: ${i.platform} (ordering system), Google Firebase (hosting, database, sign-in and SMS codes) and Razorpay (payments). We do not sell your information.`,
        "We share it with authorities only when the law requires.",
      ] },
      { heading: "How long we keep it", paragraphs: [
        "Your profile and order history are kept while you use the service. Bills and payment records are kept for as long as tax and accounting law requires, even after you ask us to delete your data; everything else is deleted or made anonymous.",
        "Security logs and sign-in counters are deleted automatically after a short time.",
      ] },
      { heading: "Your rights", paragraphs: [
        "You can see and correct your name in your profile. You can ask for a copy of your data, or for it to be deleted: use \"Delete my data\" in your profile, or write to us. We answer within 30 days.",
        "Depending on where you live, data protection law (for example India's Digital Personal Data Protection Act, 2023, or the GDPR in Europe) may give you more rights, and you may complain to the regulator.",
      ] },
      { heading: "Contact", paragraphs: [
        `Questions or complaints: ${[i.officer, i.email, i.phone].filter(Boolean).join(", ")}${i.email || i.phone ? "" : ", in person at the restaurant"}.`,
      ] },
    ];
  }
  if (kind === "terms") {
    return [
      { heading: "About these terms", paragraphs: [
        `These terms apply when you order from ${i.businessName} through this website. By placing an order you agree to them.`,
      ] },
      { heading: "Your account", paragraphs: [
        "You log in with your mobile number: a one-time SMS code the first time, then a password you choose. Keep your password to yourself. You are responsible for orders placed from your account.",
      ] },
      { heading: "Orders and prices", paragraphs: [
        "Prices are shown on the menu. Taxes and any service or platform charge are listed separately on your bill before you pay. Items depend on availability; if something is unavailable we will tell you and you will not be charged for it.",
        "Offers apply only as described and only while they run.",
      ] },
      { heading: "Paying", paragraphs: [
        "You can pay online (through Razorpay) or at the counter where the restaurant allows it. An order paid online is confirmed once the payment provider confirms the payment.",
      ] },
      { heading: "Fair use", paragraphs: [
        "Do not misuse the site: no fake orders, no attempts to break in or to overload it, no reviews that are false, abusive or not about your own visit. We may limit or close accounts that do.",
      ] },
      { heading: "Liability", paragraphs: [
        "We prepare food with care. Tell the staff about allergies before you order; the menu notes are a guide, not a guarantee. To the extent the law allows, our liability for an order is limited to what you paid for it.",
      ] },
      { heading: "Law and disputes", paragraphs: [
        `These terms are governed by the law of ${i.jurisdiction}. Please contact us first${i.email || i.phone ? ` (${i.email || i.phone})` : ""}; we try to resolve every complaint quickly.`,
      ] },
    ];
  }
  return [
    { heading: "Cancelling an order", paragraphs: [
      "You can cancel an order until the kitchen starts preparing it: ask the staff, or use the order screen if it shows a cancel option. Orders already being prepared cannot be cancelled.",
    ] },
    { heading: "Refunds for online payments", paragraphs: [
      `If an order paid online is cancelled before preparation, or the restaurant cannot serve it, the full amount is refunded to the same card, UPI or account. Refunds are started within 2 working days and usually reach you within ${i.refundDays} working days, depending on your bank.`,
      "If you were charged twice for one order, the extra payment is refunded automatically; you do not need to ask.",
    ] },
    { heading: "Paid at the counter", paragraphs: [
      "Payments made in cash or by card at the counter are refunded at the counter.",
    ] },
    { heading: "Problems with your food", paragraphs: [
      "Tell the staff straight away. We will replace the item or refund it at our discretion.",
    ] },
    { heading: "Contact", paragraphs: [
      `${[i.businessName, i.address].filter(Boolean).join(", ")}.${i.email || i.phone ? ` ${[i.email, i.phone].filter(Boolean).join(", ")}.` : ""}`,
    ] },
  ];
}
