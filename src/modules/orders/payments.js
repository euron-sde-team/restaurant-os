'use strict';
/**
 * Payment gateway abstraction. Default: a deterministic mock (no network,
 * safe for tests/demo). Real gateways (Razorpay etc.) implement the same
 * interface: createIntent / verifyWebhook / refund.
 *
 * Rules enforced here:
 * - Payment is confirmed ONLY by a verified webhook signature, never
 *   because a client says "paid".
 * - Webhooks are idempotent: the same gateway event id is processed once.
 * - Refunds are new immutable transactions, never edits to old ones.
 */
const crypto = require('node:crypto');
const { newId, nowIso, badRequest } = require('../../util');
const money = require('../../money');

function createMockGateway(secret) {
  return {
    name: 'mock',
    createIntent({ amountPaise, currency, orderId }) {
      money.assertPaise(amountPaise, 'amountPaise');
      return { intentId: `pi_${newId('mock')}`, orderId, amountPaise, currency, status: 'requires_payment' };
    },
    signEvent(rawBody) {
      return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    },
    verifyWebhook(rawBody, signature) {
      const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      const a = Buffer.from(String(signature || ''));
      const b = Buffer.from(expected);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    },
  };
}

function handleWebhook({ store, gateway, config }, rawBody, signature, req) {
  if (!gateway.verifyWebhook(rawBody, signature)) {
    throw badRequest('Invalid webhook signature');
  }
  let event;
  try { event = JSON.parse(rawBody); } catch { throw badRequest('Webhook body is not valid JSON'); }
  if (!event.id || !event.type || !event.payment) throw badRequest('Malformed webhook event');

  // Idempotency: same gateway event id processed once, ever.
  if (store.find('idempotencyKeys', (k) => k.key === `webhook:${event.id}`)) {
    return { duplicate: true, eventId: event.id };
  }
  store.insert('idempotencyKeys', { id: newId('idem'), key: `webhook:${event.id}`, createdAt: nowIso() });

  const payment = store.find('payments', (p) => p.gatewayIntentId === event.payment.intentId);
  if (!payment) throw badRequest(`No payment for intent ${event.payment.intentId}`);

  if (event.type === 'payment.succeeded' && payment.status === 'PENDING') {
    store.update('payments', payment.id, { status: 'PAID', gatewayReference: event.payment.reference, paidAt: nowIso() });
    store.insert('transactions', {
      id: newId('txn'), tenantId: payment.tenantId, orderId: payment.orderId,
      paymentId: payment.id, kind: 'payment', amountPaise: payment.amountPaise,
      method: payment.method, gatewayReference: event.payment.reference,
      status: 'completed', createdAt: nowIso(),
    });
    const order = store.findById('orders', payment.orderId);
    if (order && order.paymentStatus === 'PENDING') {
      store.update('orders', order.id, { paymentStatus: 'PAID' });
    }
  } else if (event.type === 'payment.failed' && payment.status === 'PENDING') {
    store.update('payments', payment.id, { status: 'FAILED' });
    const order = store.findById('orders', payment.orderId);
    if (order) store.update('orders', order.id, { paymentStatus: 'FAILED' });
  }
  store.save();
  return { processed: true, eventId: event.id, type: event.type };
}

module.exports = { createMockGateway, handleWebhook };
