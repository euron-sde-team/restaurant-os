'use strict';
/**
 * Finance (blueprint §10): append-only ledger, GST invoices, expenses,
 * and the daily P&L summary. Ledger entries are created by the M6 hook
 * (order completion) and by expense recording. Never by editing.
 */
const { newId, nowIso, requireFields, badRequest, paginate, notFound } = require('../../util');
const money = require('../../money');

const ok = (body, status = 200) => ({ status, body });

function registerFinanceRoutes(router, { store, auth }) {
  router.get('/api/v1/finance/ledger', (req) => {
    const actor = auth.requirePermission(req, 'finance.read');
    let entries = store.filter('ledgerEntries', (e) => e.tenantId === actor.tenantId);
    if (req.query.account) entries = entries.filter((e) => e.account === req.query.account);
    return ok(paginate(entries, req.query));
  });

  router.post('/api/v1/finance/expenses', (req, ctx) => {
    const actor = auth.requirePermission(req, 'finance.write');
    requireFields(ctx.body, ['branchId', 'category', 'amountPaise']);
    auth.owned('branches', ctx.body.branchId, actor.tenantId, 'Branch');
    const expense = store.insert('expenses', {
      id: newId('expense'), tenantId: actor.tenantId, branchId: ctx.body.branchId,
      category: ctx.body.category, amountPaise: money.assertPaise(ctx.body.amountPaise),
      note: ctx.body.note || null, createdAt: nowIso(),
    });
    store.insert('ledgerEntries', {
      id: newId('ledger'), tenantId: actor.tenantId, orderId: null,
      account: 'EXPENSE', kind: 'expense', amountPaise: -expense.amountPaise,
      taxPaise: 0, refId: expense.id, createdAt: nowIso(),
    });
    store.save();
    return ok({ expense }, 201);
  });

  router.get('/api/v1/finance/pnl', (req) => {
    const actor = auth.requirePermission(req, 'finance.read');
    const entries = store.filter('ledgerEntries', (e) => e.tenantId === actor.tenantId);
    const revenue = entries.filter((e) => e.account === 'REVENUE').reduce((s, e) => s + e.amountPaise, 0);
    const taxCollected = entries.filter((e) => e.account === 'REVENUE').reduce((s, e) => s + (e.taxPaise || 0), 0);
    const expenses = entries.filter((e) => e.account === 'EXPENSE').reduce((s, e) => s - e.amountPaise, 0);
    return ok({ revenuePaise: revenue, taxCollectedPaise: taxCollected, expensesPaise: expenses, netPaise: revenue - expenses });
  });

  // GST invoice: immutable snapshot from the order's frozen prices,
  // grouped by HSN code (items default to 996332, restaurant services).
  router.get('/api/v1/invoices/:orderId', (req, ctx) => {
    const actor = auth.requirePermission(req, 'finance.read');
    const order = auth.owned('orders', ctx.params.orderId, actor.tenantId, 'Order');
    const tenant = store.findById('tenants', order.tenantId);
    const byHsn = {};
    for (const line of order.lines) {
      const hsn = line.hsnCode || '996332';
      (byHsn[hsn] ||= []).push(line);
    }
    const groups = Object.entries(byHsn).map(([hsn, lines]) => ({
      hsnCode: hsn, lines,
      amountPaise: lines.reduce((s, l) => s + l.lineTotalPaise, 0),
    }));
    const taxPercent = order.taxPercent;
    return ok({
      invoice: {
        invoiceId: `INV-${order.id.slice(-8).toUpperCase()}`,
        orderId: order.id, tenantId: order.tenantId,
        sellerName: tenant?.name || '', sellerGstin: tenant?.gstin || null,
        branchId: order.branchId, issuedAt: order.createdAt,
        groups, subtotalPaise: order.subtotalPaise, discountPaise: order.discountPaise,
        taxBreakdown: { cgstPaise: money.percent(order.taxPaise, 50), sgstPaise: order.taxPaise - money.percent(order.taxPaise, 50) },
        taxPercent, taxPaise: order.taxPaise, deliveryFeePaise: order.deliveryFeePaise,
        totalPaise: order.totalPaise, status: order.status,
      },
    });
  });
}

module.exports = { registerFinanceRoutes };
