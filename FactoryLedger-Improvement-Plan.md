# FactoryLedger Improvement Plan

Keep customer receipts, vendor payouts, and their allocation history. Start by bringing the database migrations up to date, then improve employee and payment records. Build voice commands on top of the same sales and client workflows.

## 1. Bring database migrations up to date

- Add a forward migration for the missing employee status column and status history table. Backfill existing employees using reliable records and account for profiles with incomplete history.
- Add the missing vendor payment columns and allocation table. Backfill vendor ownership and allocations from legacy purchase links, and make the legacy purchase link optional for vendor-level payments.
- Verify both a fresh installation and an upgrade using representative legacy data. Check migration drift in CI so future schema changes ship with their SQL migrations.

## 2. Improve employee records

- **Preserve employment history.** Use effective-dated status events to determine whether an employee was active, on leave, or terminated on a given day. If the employee profile also stores a current status, update it in the same transaction as the history record.
- **Protect payroll details.** The employee and salary routes require the owner role. Apply that rule consistently to individual salary amounts, employee names, and notes in the daybook and its export.
- **Record attendance once per day.** Define the attendance day using the company’s business timezone and store it as a date. Resolve existing duplicates, enforce one row per employee and day, and make both individual and bulk submissions update that row safely.
- **Save the chosen salary payment method.** The form offers cash, bank transfer, and UPI. Persist the selected method and use it in employee history and reports. Represent older payments with an unknown method when the original method cannot be recovered.

### Employees list UI

Keep this UI update on the Employees list and preserve the current Attendance workflow.

- **Open the profile from the employee name.** Make the name a clickable link to the existing employee profile. Keep the chevron as a visual cue.
- **Move Remove employee into a row actions menu.** Keep the existing confirmation when someone chooses Remove employee.
- **Add a status filter beside search.** Offer All statuses, Active, On leave, and Terminated. Apply the status filter and search together.
- **Improve the Active badge contrast.** Keep the “Active” label and use dark green text on a pale green background in light mode. Use an equally readable color pair in dark mode.

## 3. Make payment balances and reporting reliable

- **Use exact money values.** Move monetary amounts to fixed-precision decimals or integer paise. Replace the one-paisa tolerance with exact comparisons, and reconcile existing totals during migration.
- **Prevent overlapping payment allocations.** Serialize changes to the same outstanding balance. Use one path to recalculate received, paid, and pending amounts whenever a payment or invoice changes.
- **Preserve posted activity.** When a settled bill is voided, keep the original payment visible and record what happened to the money. It may be reassigned, credited, or refunded. Apply the same treatment in the dashboard, daybook, and statements.
- **Enforce company ownership in the database.** Ensure that clients, vendors, documents, payments, and allocations belong to the same company and that allocations match the correct counterparty.
- **Measure query performance.** Check plans for company-and-date reports and for finding open bills by client or vendor. Add indexes where those queries need them.

## 4. Add voice commands

- **Start with typed commands.** Support “Add a sales bill for this client” and “Give me a summary of this client.” Use the same command flow for typed and spoken requests.
- **Draft and confirm a sale.** Extract the client name, description, date, and amount. Resolve the client within the signed-in company. Ask about missing details or similar client names, show an editable draft, and save through the existing sales flow after confirmation. Make retries safe against duplicate saves.
- **Answer summaries from the records.** Report the amount billed, the amount still owed, the number of open bills, and the latest payment when available. Use invoice records for what is owed and payment records for when money arrived.
- **Add tap-to-talk.** Send a short recording for transcription and let users correct the transcript or any extracted field. Test client names, rupee amounts, relative dates, background noise, and the languages people use before choosing a transcription provider.
