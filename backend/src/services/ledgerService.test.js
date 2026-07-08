const { createIncomeEntry, createOutgoingEntry } = require('./ledgerService');

function makeMockTx() {
  return {
    ledgerEntry: {
      create: jest.fn(({ data }) => Promise.resolve({ id: 'entry-1', ...data })),
    },
  };
}

describe('ledgerService', () => {
  test('createIncomeEntry records an INCOME entry with the given amount', async () => {
    const tx = makeMockTx();
    const result = await createIncomeEntry(tx, {
      company_id: 'company-1',
      amount: 500,
      reference_type: 'Sale',
      reference_id: 'sale-1',
      description: 'Payment received',
    });

    expect(tx.ledgerEntry.create).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      transaction_type: 'INCOME',
      category: 'Revenue',
      amount: 500,
      reference_type: 'Sale',
      reference_id: 'sale-1',
    });
  });

  test('createOutgoingEntry records an OUTGOING entry with the given amount', async () => {
    const tx = makeMockTx();
    const result = await createOutgoingEntry(tx, {
      company_id: 'company-1',
      amount: 250,
      reference_type: 'Expense',
      reference_id: 'expense-1',
      description: 'Rent payment',
    });

    expect(result).toMatchObject({
      transaction_type: 'OUTGOING',
      category: 'Expense',
      amount: 250,
      reference_type: 'Expense',
      reference_id: 'expense-1',
    });
  });

  test('uses provided category instead of the default when given', async () => {
    const tx = makeMockTx();
    const result = await createOutgoingEntry(tx, {
      company_id: 'company-1',
      amount: 100,
      reference_type: 'Purchase',
      description: 'Raw materials',
      category: 'Materials',
    });

    expect(result.category).toBe('Materials');
  });

  test('defaults transaction_date to now when not provided', async () => {
    const tx = makeMockTx();
    const before = Date.now();
    const result = await createIncomeEntry(tx, {
      company_id: 'company-1',
      amount: 100,
      reference_type: 'Sale',
      description: 'Test',
    });
    const after = Date.now();

    expect(result.transaction_date.getTime()).toBeGreaterThanOrEqual(before);
    expect(result.transaction_date.getTime()).toBeLessThanOrEqual(after);
  });
});
