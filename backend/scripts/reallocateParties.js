#!/usr/bin/env node
/**
 * One-time backfill script to reallocate unused client/vendor advance payments
 * FIFO onto active pending invoices/purchases (and clean up stale allocations
 * pointing to soft-deleted invoices/purchases).
 *
 * Usage:
 *   node backend/scripts/reallocateParties.js                # dry-run (default, no DB writes)
 *   node backend/scripts/reallocateParties.js --dry-run      # dry-run (explicit)
 *   node backend/scripts/reallocateParties.js --apply        # execute reallocations in DB
 *   node backend/scripts/reallocateParties.js --company <id> # limit to one company
 *   node backend/scripts/reallocateParties.js --json         # JSON summary output
 */
const loadEnv = require('../src/utils/loadEnv');
if (require.main === module) {
  loadEnv();
}
const {
  previewClientReallocation,
  previewVendorReallocation,
  reallocateClientUnallocatedPayments,
  reallocateVendorUnallocatedPayments
} = require('../src/services/allocationService');
const { round2 } = require('../src/utils/amount');

function parseCliArgs(argv = process.argv.slice(2)) {
  let apply = false;
  let companyId = null;
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--apply') apply = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg === '--json') json = true;
    else if (arg === '--company') {
      companyId = argv[i + 1] || null;
      i++;
    } else if (arg.startsWith('--company=')) {
      companyId = arg.slice('--company='.length) || null;
    } else if (arg === '--help' || arg === '-h') {
      return { help: true };
    }
  }

  return { help: false, dryRun: !apply, apply, companyId, json };
}

async function runPartyReallocation(db, { dryRun = true, companyId = null } = {}) {
  const companies = await db.company.findMany({
    where: companyId ? { id: companyId } : undefined,
    select: { id: true, name: true },
    orderBy: { created_at: 'asc' }
  });

  const report = {
    mode: dryRun ? 'dry-run' : 'apply',
    companiesScanned: companies.length,
    clientsScanned: 0,
    vendorsScanned: 0,
    clientsChanged: [],
    vendorsChanged: [],
    totalClientAmountReallocated: 0,
    totalVendorAmountReallocated: 0
  };

  for (const company of companies) {
    const [clients, vendors] = await Promise.all([
      db.client.findMany({
        where: { company_id: company.id, is_active: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' }
      }),
      db.vendor.findMany({
        where: { company_id: company.id, is_active: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' }
      })
    ]);

    report.clientsScanned += clients.length;
    report.vendorsScanned += vendors.length;

    for (const client of clients) {
      const preview = await previewClientReallocation(db, {
        company_id: company.id,
        client_id: client.id
      });
      if (!preview.hasChanges) continue;

      let appliedAmount = 0;
      if (!dryRun) {
        const res = await reallocateClientUnallocatedPayments(db, {
          company_id: company.id,
          client_id: client.id
        });
        appliedAmount = res.totalReallocated;
      }

      const amount = dryRun ? preview.totalReallocated : appliedAmount;
      report.totalClientAmountReallocated = round2(report.totalClientAmountReallocated + amount);
      report.clientsChanged.push({
        company_id: company.id,
        company_name: company.name,
        client_id: client.id,
        client_name: client.name,
        totalReallocated: amount,
        inactiveAllocationsToDelete: preview.inactiveAllocationsToDelete.length,
        allocations: preview.allocations
      });
    }

    for (const vendor of vendors) {
      const preview = await previewVendorReallocation(db, {
        company_id: company.id,
        vendor_id: vendor.id
      });
      if (!preview.hasChanges) continue;

      let appliedAmount = 0;
      if (!dryRun) {
        const res = await reallocateVendorUnallocatedPayments(db, {
          company_id: company.id,
          vendor_id: vendor.id
        });
        appliedAmount = res.totalReallocated;
      }

      const amount = dryRun ? preview.totalReallocated : appliedAmount;
      report.totalVendorAmountReallocated = round2(report.totalVendorAmountReallocated + amount);
      report.vendorsChanged.push({
        company_id: company.id,
        company_name: company.name,
        vendor_id: vendor.id,
        vendor_name: vendor.name,
        totalReallocated: amount,
        inactiveAllocationsToDelete: preview.inactiveAllocationsToDelete.length,
        allocations: preview.allocations
      });
    }
  }

  return report;
}

function printHumanReport(report) {
  const verb = report.mode === 'dry-run' ? 'Would change' : 'Changed';
  console.log(`\n=== Party Reallocation (${report.mode.toUpperCase()}) ===`);
  console.log(
    `Scanned ${report.companiesScanned} company(ies), ${report.clientsScanned} active client(s), ${report.vendorsScanned} active vendor(s).`
  );

  if (report.clientsChanged.length === 0 && report.vendorsChanged.length === 0) {
    console.log('No clients or vendors require reallocation.');
    return;
  }

  if (report.clientsChanged.length > 0) {
    console.log(
      `\nClients (${verb}: ${report.clientsChanged.length}, Total: ₹${report.totalClientAmountReallocated}):`
    );
    for (const c of report.clientsChanged) {
      console.log(
        `  - [${c.company_name}] ${c.client_name} (${c.client_id}): ₹${c.totalReallocated}` +
          (c.inactiveAllocationsToDelete > 0
            ? `, remove ${c.inactiveAllocationsToDelete} inactive allocation(s)`
            : '')
      );
      for (const a of c.allocations) {
        const ref = a.invoice_number ? `#${a.invoice_number}` : a.sale_id;
        console.log(
          `      ${a.action} payment=${a.payment_id} -> sale=${ref}: +₹${a.allocated_amount} (pending ₹${a.before_pending} -> ₹${a.after_pending}, ${a.after_status})`
        );
      }
    }
  }

  if (report.vendorsChanged.length > 0) {
    console.log(
      `\nVendors (${verb}: ${report.vendorsChanged.length}, Total: ₹${report.totalVendorAmountReallocated}):`
    );
    for (const v of report.vendorsChanged) {
      console.log(
        `  - [${v.company_name}] ${v.vendor_name} (${v.vendor_id}): ₹${v.totalReallocated}` +
          (v.inactiveAllocationsToDelete > 0
            ? `, remove ${v.inactiveAllocationsToDelete} inactive allocation(s)`
            : '')
      );
      for (const a of v.allocations) {
        const ref = a.invoice_number ? `#${a.invoice_number}` : a.purchase_id;
        console.log(
          `      ${a.action} payment=${a.payment_id} -> purchase=${ref}: +₹${a.allocated_amount} (pending ₹${a.before_pending} -> ₹${a.after_pending}, ${a.after_status})`
        );
      }
    }
  }

  if (report.mode === 'dry-run') {
    console.log('\nDry-run complete: no database changes were written. Re-run with --apply to persist.');
  }
}

async function main() {
  const opts = parseCliArgs();
  if (opts.help) {
    console.log(
      'Usage: node backend/scripts/reallocateParties.js [--dry-run | --apply] [--company <id>] [--json]'
    );
    process.exit(0);
  }

  loadEnv();
  const prisma = require('../src/db');
  try {
    const report = await runPartyReallocation(prisma, {
      dryRun: opts.dryRun,
      companyId: opts.companyId
    });
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      printHumanReport(report);
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Reallocation script failed:', err);
    process.exit(1);
  });
}

module.exports = {
  parseCliArgs,
  runPartyReallocation,
  printHumanReport
};
