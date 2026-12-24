'use strict';
/**
 * Four SEPARATE state machines (blueprint §6): commercial, payment,
 * kitchen and delivery. An order can be CONFIRMED while payment is
 * PENDING (cash), or PREPARING while delivery is unassigned.
 */
const { conflict } = require('../../util');

const TRANSITIONS = {
  commercial: {
    CREATED: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
    CONFIRMED: ['PREPARING', 'CANCELLED'],
    PREPARING: ['READY', 'CANCELLED'],
    READY: ['DISPATCHED', 'COMPLETED'], // DISPATCHED only for delivery; COMPLETED for dine-in/pickup
    DISPATCHED: ['COMPLETED', 'DELIVERY_FAILED'],
    COMPLETED: [], REJECTED: [], CANCELLED: [], DELIVERY_FAILED: [],
  },
  payment: {
    PENDING: ['PAID', 'FAILED', 'REFUND_PENDING'],
    PAID: ['REFUND_PENDING'],
    REFUND_PENDING: ['REFUNDED'],
    FAILED: ['PENDING'],
    REFUNDED: [],
  },
  kitchen: {
    QUEUED: ['PREPARING', 'CANCELLED'],
    PREPARING: ['READY', 'CANCELLED'],
    READY: ['SERVED'],
    SERVED: [], CANCELLED: [],
  },
  delivery: {
    UNASSIGNED: ['ASSIGNED'],
    ASSIGNED: ['PICKED_UP', 'UNASSIGNED'],
    PICKED_UP: ['DELIVERED', 'FAILED'],
    DELIVERED: [], FAILED: [],
  },
};

const TERMINAL_COMMERCIAL = ['COMPLETED', 'REJECTED', 'CANCELLED', 'DELIVERY_FAILED'];

function transition(machine, current, next) {
  const allowed = TRANSITIONS[machine][current] || [];
  if (!allowed.includes(next)) {
    throw conflict(`Invalid ${machine} transition: ${current} -> ${next}`, { allowed });
  }
  return next;
}

function isTerminal(machine, state) {
  return (TRANSITIONS[machine][state] || []).length === 0;
}

module.exports = { TRANSITIONS, TERMINAL_COMMERCIAL, transition, isTerminal };
