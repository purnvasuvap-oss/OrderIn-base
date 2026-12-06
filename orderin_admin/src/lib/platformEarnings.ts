/**
 * What OrderIn keeps from its platform charge on one order.
 *
 * Live setting (owner decision 2026-12-07): 18% GST is ADDED ON TOP of the
 * 5% charge as its own bill line, and the bill records it (platformFeeTax);
 * platformFee then includes it. Orders without a recorded tax are treated
 * as GST-inclusive (5 -> 0.76 GST). Online
 * payments also pay Razorpay 2% + 18% GST on that (2.36%) on everything the
 * diner paid; the restaurant still gets its full share through Route, so
 * the platform charge absorbs it. Cash and card at the counter have no
 * Razorpay fee.
 *
 * Example, ₹100 food, online: GST on top -> diner pays 105.90, kept ≈ 2.50;
 * inclusive -> diner pays 105, kept ≈ 1.76.
 */
export const RAZORPAY_RATE = 0.02 * 1.18;
export const FEE_GST_RATE = 0.18;

export function platformEarnings({ paymentMethod, paidTotal, platformFee, recordedFeeTax }: {
  paymentMethod: string;
  paidTotal: number;
  platformFee: number;
  /** The GST on the charge the bill recorded, if a tax was set in Admin. */
  recordedFeeTax?: number;
}): { razorpayFee: number; gst: number; earnings: number } {
  const razorpayFee = paymentMethod === 'Online' ? paidTotal * RAZORPAY_RATE : 0;
  const gst = recordedFeeTax != null && recordedFeeTax > 0 ? recordedFeeTax : platformFee - platformFee / (1 + FEE_GST_RATE);
  return { razorpayFee, gst, earnings: platformFee - gst - razorpayFee };
}
