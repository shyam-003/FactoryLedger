const { PrismaClient } = require('@prisma/client');

/**
 * Creates an INCOME ledger entry within a Prisma transaction.
 * @param {object} tx - Prisma transaction object
 * @param {object} data - Data for the ledger entry
 * @param {string} data.company_id
 * @param {number} data.amount
 * @param {string} data.reference_type - e.g., 'Sale', 'Manual'
 * @param {string} [data.reference_id]
 * @param {string} data.description
 * @param {string} [data.category]
 * @param {Date} [data.transaction_date]
 */
async function createIncomeEntry(tx, data) {
  return await tx.ledgerEntry.create({
    data: {
      company_id: data.company_id,
      transaction_type: 'INCOME',
      category: data.category || 'Revenue',
      amount: data.amount,
      reference_type: data.reference_type,
      reference_id: data.reference_id,
      description: data.description,
      transaction_date: data.transaction_date || new Date(),
    }
  });
}

/**
 * Creates an OUTGOING ledger entry within a Prisma transaction.
 * @param {object} tx - Prisma transaction object
 * @param {object} data - Data for the ledger entry
 * @param {string} data.company_id
 * @param {number} data.amount
 * @param {string} data.reference_type - e.g., 'Purchase', 'Expense', 'Salary'
 * @param {string} [data.reference_id]
 * @param {string} data.description
 * @param {string} [data.category]
 * @param {Date} [data.transaction_date]
 */
async function createOutgoingEntry(tx, data) {
  return await tx.ledgerEntry.create({
    data: {
      company_id: data.company_id,
      transaction_type: 'OUTGOING',
      category: data.category || 'Expense',
      amount: data.amount,
      reference_type: data.reference_type,
      reference_id: data.reference_id,
      description: data.description,
      transaction_date: data.transaction_date || new Date(),
    }
  });
}

module.exports = {
  createIncomeEntry,
  createOutgoingEntry
};
