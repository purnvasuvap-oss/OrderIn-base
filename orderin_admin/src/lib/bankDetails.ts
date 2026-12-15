/**
 * A restaurant's bank details live in Restaurant/{id}/private/bank, which
 * Firestore rules let only admins read. The public restaurant document only
 * says whether they are set (bankDetailsSet). Older documents may still hold
 * account/IFSC at the top level until scripts/migrations/move-bank-details.js
 * has been run; callers fall back to those.
 */
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';

export interface BankDetails {
  account: string;
  IFSC: string;
}

export async function loadBankDetails(restaurantId: string): Promise<BankDetails | null> {
  try {
    const snap = await getDoc(doc(db, 'Restaurant', restaurantId, 'private', 'bank'));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return { account: String(d.account ?? ''), IFSC: String(d.IFSC ?? '') };
  } catch {
    return null; // not signed in as admin yet, or offline
  }
}
