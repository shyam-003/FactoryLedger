const MAX_IMPORT_ID_LENGTH = 128;

function extractImportId(req) {
  const headerVal =
    typeof req?.get === 'function'
      ? req.get('Idempotency-Key')
      : req?.headers?.['idempotency-key'];
  const raw = headerVal !== undefined && headerVal !== null && String(headerVal).trim() !== ''
    ? headerVal
    : req?.body?.import_id;

  if (raw === undefined || raw === null) {
    return { importId: null };
  }
  const trimmed = String(raw).trim();
  if (!trimmed) {
    return { importId: null };
  }
  if (trimmed.length > MAX_IMPORT_ID_LENGTH) {
    return { error: `Import ID must be at most ${MAX_IMPORT_ID_LENGTH} characters` };
  }
  return { importId: trimmed };
}

/**
 * Executes an account bulk import atomically inside a single database transaction.
 * When importId is provided, uses AccountImportRun's unique constraint on
 * (company_id, account_id, import_id) so sequential retries and simultaneous races
 * never save rows twice and always return the original import result.
 */
async function executeIdempotentBulkImport(
  prisma,
  { companyId, accountId, importId = null, prepared = [], totalCredit = 0, totalDebit = 0 }
) {
  if (!importId) {
    const created = await prisma.$transaction(async (tx) => {
      return tx.employeeAccountEntry.createMany({ data: prepared });
    });
    return {
      duplicate: false,
      importedCount: created.count,
      totalCredit,
      totalDebit
    };
  }

  const uniqueKey = {
    company_id_account_id_import_id: {
      company_id: companyId,
      account_id: accountId,
      import_id: importId
    }
  };

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.accountImportRun.findUnique({ where: uniqueKey });
      if (existing) {
        return {
          duplicate: true,
          importedCount: existing.imported_count,
          totalCredit: existing.total_credit,
          totalDebit: existing.total_debit
        };
      }

      // Claim the unique (company_id, account_id, import_id) lock first so a racing
      // concurrent request blocks and fails with P2002 before inserting any entries.
      await tx.accountImportRun.create({
        data: {
          company_id: companyId,
          account_id: accountId,
          import_id: importId,
          imported_count: prepared.length,
          total_credit: totalCredit,
          total_debit: totalDebit
        }
      });

      const created = await tx.employeeAccountEntry.createMany({
        data: prepared
      });

      return {
        duplicate: false,
        importedCount: created.count,
        totalCredit,
        totalDebit
      };
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      const existing = await prisma.accountImportRun.findUnique({ where: uniqueKey });
      if (existing) {
        return {
          duplicate: true,
          importedCount: existing.imported_count,
          totalCredit: existing.total_credit,
          totalDebit: existing.total_debit
        };
      }
    }
    throw err;
  }
}

module.exports = {
  extractImportId,
  executeIdempotentBulkImport
};
