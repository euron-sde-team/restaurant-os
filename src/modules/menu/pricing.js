'use strict';
/**
 * Pricing engine. Pure functions, integer paise throughout.
 *
 * Line total = (variant price + selected add-ons) × qty − line discount.
 * Cart total = Σ lines − cart discount + GST + delivery fee.
 * Price snapshots are frozen at order creation (see orders module), so
 * later menu edits never rewrite history.
 */
const money = require('../../money');
const { badRequest } = require('../../util');

function priceLine(item, { variantId = null, addOnIds = [], qty = 1, discountPercent = 0 } = {}) {
  money.assertPaise(item.pricePaise, 'item price');
  const variant = variantId
    ? (item.variants || []).find((v) => v.id === variantId)
    : (item.variants || []).find((v) => v.isDefault) || item.variants?.[0] || null;
  if (variantId && !variant) throw badRequest(`Variant ${variantId} not found for item ${item.id}`);
  const basePrice = variant ? variant.pricePaise : item.pricePaise;

  let addOnTotal = 0;
  for (const id of addOnIds) {
    const addOn = (item.addOns || []).find((a) => a.id === id);
    if (!addOn) throw badRequest(`Add-on ${id} not found for item ${item.id}`);
    addOnTotal += money.assertPaise(addOn.pricePaise, 'add-on price');
  }

  const unitPrice = basePrice + addOnTotal;
  const gross = money.mul(unitPrice, qty);
  const discount = discountPercent ? money.percent(gross, discountPercent, 'discountPercent') : 0;
  return {
    menuItemId: item.id, name: item.name, variantId: variant ? variant.id : null,
    variantName: variant ? variant.name : null, addOnIds, qty, unitPrice,
    grossPaise: gross, discountPaise: discount, totalPaise: gross - discount,
  };
}

function priceCart(lines, { discountPercent = 0, taxPercent = 5, deliveryFeePaise = 0, freeDeliveryAbovePaise = null } = {}) {
  if (!Array.isArray(lines) || lines.length === 0) throw badRequest('Cart must have at least one line');
  const subtotal = lines.reduce((s, l) => s + l.totalPaise, 0);
  const cartDiscount = discountPercent ? money.percent(subtotal, discountPercent, 'discountPercent') : 0;
  const taxable = subtotal - cartDiscount;
  const tax = money.percent(taxable, taxPercent, 'taxPercent');
  const deliveryFee = freeDeliveryAbovePaise !== null && taxable >= freeDeliveryAbovePaise
    ? 0
    : money.assertPaise(deliveryFeePaise, 'deliveryFeePaise');
  return {
    lines, subtotalPaise: subtotal, discountPaise: cartDiscount,
    taxablePaise: taxable, taxPercent, taxPaise: tax, deliveryFeePaise: deliveryFee,
    totalPaise: taxable + tax + deliveryFee,
  };
}

module.exports = { priceLine, priceCart };
