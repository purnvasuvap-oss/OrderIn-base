// GENERATED from shared/staff/inventoryActivity.js by scripts/sync-shared.js. Do not edit this copy.

// cspell:ignore addd taked
// Plain-English line for an inventory add/take, used by the Inventory page's
// activity list and the notifications. Source: shared/staff/inventoryActivity.js.
// It used to append "d" to the action type, giving "addd" and "taked".
export const ACTION_LABELS = { add: 'added to', take: 'taken from' };

/** "5 kg of Rice (Grains) added to Store". */
export function inventoryActionMessage(item, type, quantity) {
  const verb = ACTION_LABELS[type] || type || 'updated in';
  const amount = [quantity, item?.unit].filter((v) => v !== undefined && v !== null && v !== '').join(' ');
  const category = item?.itemCategory ? ` (${item.itemCategory})` : '';
  const where = item?.locationOfStorage || 'storage';
  return `${amount ? `${amount} of ` : ''}${item?.name || 'Item'}${category} ${verb} ${where}`;
}
