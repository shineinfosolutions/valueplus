/**
 * Who does the cashier's evening duties (tonight's cash audit, the audits before checkout, the 8:50 PM reminders,
 * the daily cash count): everyone with the cashier role, and anyone whose designation says "Cashier" whatever their
 * role (owner, 2026-11-17: Ansh Gaur is a Manager by role, for the access, and "Biller / Cashier" by designation).
 * No imports, so screens can use it too.
 */
export function hasCashierDuties(role: any, designation?: any): boolean {
  return String(role || "").toLowerCase() === "cashier" || /cashier/i.test(String(designation || ""));
}
