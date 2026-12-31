
## Explicit XML classifications — 2026-12-31

Unmatched expense descriptions remain unclassified and keep their full amount in
source totals. They require a category before combined XML export. The “Other”
category remains available as an explicit staff choice. New expenses and splits
also start without a category. Existing client-specific remembered choices remain
available.

Revenue classification no longer defaults to C210: choose the income type, or
provide its explicit assignment in the completed Schedule D workbook. Missing
revenue assignments block export in both legacy and current workbook readers.
The app requires a review of unread P&L source lines (add any missing expenses)
and confirmation of the payroll split. Invalid edited payroll amounts cannot use
the suggested allocation silently. These changes preserve version-specific
Schedule O zeros, reporting periods, source controls, rounding and billing.

Validation: all 15 test suites, plus full V6/V7 XSD validation of generated XML.
No client financial statements or live NMLS submissions were used in these tests.
