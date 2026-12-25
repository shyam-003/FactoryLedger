const { extractImportId, executeIdempotentBulkImport } = require('./accountImportService');

describe('accountImportService', () => {
  test('extractImportId reads Idempotency-Key header or body.import_id and rejects overly long IDs', () => {
    expect(extractImportId({ get: () => 'uuid-from-header', body: { import_id: 'uuid-from-body' } })).toEqual({
      importId: 'uuid-from-header'
    });
    expect(extractImportId({ get: () => '', body: { import_id: '  uuid-body  ' } })).toEqual({
      importId: 'uuid-body'
    });
    expect(extractImportId({ get: () => undefined, body: {} })).toEqual({ importId: null });
    expect(extractImportId({ get: () => 'x'.repeat(129), body: {} }).error).toMatch(/128/);
  });

  test('saves entries and records AccountImportRun on first import, then returns original result on replay', async () => {
    const storedRuns = new Map();
    const createManyMock = jest.fn(({ data }) => Promise.resolve({ count: data.length }));

    const mockPrisma = {
      $transaction: jest.fn(async (fn) => {
        const tx = {
          accountImportRun: {
            findUnique: jest.fn(async ({ where }) => {
              const k = where.company_id_account_id_import_id;
              return storedRuns.get(`${k.company_id}:${k.account_id}:${k.import_id}`) || null;
            }),
            create: jest.fn(async ({ data }) => {
              const key = `${data.company_id}:${data.account_id}:${data.import_id}`;
              if (storedRuns.has(key)) {
                const err = new Error('Unique constraint failed');
                err.code = 'P2002';
                throw err;
              }
              storedRuns.set(key, data);
              return data;
            })
          },
          employeeAccountEntry: {
            createMany: createManyMock
          }
        };
        return fn(tx);
      })
    };

    const prepared = [
      { company_id: 'c1', account_id: 'a1', entry_type: 'CREDIT', amount: 500, description: 'Advance' },
      { company_id: 'c1', account_id: 'a1', entry_type: 'DEBIT', amount: 120, description: 'Auto' }
    ];

    const first = await executeIdempotentBulkImport(mockPrisma, {
      companyId: 'c1',
      accountId: 'a1',
      importId: 'imp-1',
      prepared,
      totalCredit: 500,
      totalDebit: 120
    });

    expect(first).toEqual({
      duplicate: false,
      importedCount: 2,
      totalCredit: 500,
      totalDebit: 120
    });
    expect(createManyMock).toHaveBeenCalledTimes(1);

    // Replay same import ID
    const replay = await executeIdempotentBulkImport(mockPrisma, {
      companyId: 'c1',
      accountId: 'a1',
      importId: 'imp-1',
      prepared,
      totalCredit: 500,
      totalDebit: 120
    });

    expect(replay).toEqual({
      duplicate: true,
      importedCount: 2,
      totalCredit: 500,
      totalDebit: 120
    });
    expect(createManyMock).toHaveBeenCalledTimes(1);

    // Different import ID with identical rows saves normally
    const secondDistinct = await executeIdempotentBulkImport(mockPrisma, {
      companyId: 'c1',
      accountId: 'a1',
      importId: 'imp-2',
      prepared,
      totalCredit: 500,
      totalDebit: 120
    });

    expect(secondDistinct).toEqual({
      duplicate: false,
      importedCount: 2,
      totalCredit: 500,
      totalDebit: 120
    });
    expect(createManyMock).toHaveBeenCalledTimes(2);
  });

  test('recovers cleanly from P2002 unique constraint race and returns winning run result without saving twice', async () => {
    const committedRun = {
      company_id: 'c1',
      account_id: 'a1',
      import_id: 'imp-race',
      imported_count: 3,
      total_credit: 1000,
      total_debit: 250
    };
    const createManyMock = jest.fn();

    const mockPrisma = {
      accountImportRun: {
        findUnique: jest.fn().mockResolvedValue(committedRun)
      },
      $transaction: jest.fn(async (fn) => {
        const tx = {
          accountImportRun: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockRejectedValue(Object.assign(new Error('Unique violation'), { code: 'P2002' }))
          },
          employeeAccountEntry: {
            createMany: createManyMock
          }
        };
        return fn(tx);
      })
    };

    const result = await executeIdempotentBulkImport(mockPrisma, {
      companyId: 'c1',
      accountId: 'a1',
      importId: 'imp-race',
      prepared: [{}, {}, {}],
      totalCredit: 1000,
      totalDebit: 250
    });

    expect(createManyMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      duplicate: true,
      importedCount: 3,
      totalCredit: 1000,
      totalDebit: 250
    });
  });
});
