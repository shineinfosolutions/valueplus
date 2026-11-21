/**
 * The WhatsApp payment reminder for a customer's pending due (owner, 2026-11-21): the dashboard's dues list has a
 * "Remind" button that opens WhatsApp to the customer with this message typed in. Days are India days ("YYYY-MM-DD").
 * No imports: used on the screen and in tests.
 */

const dayText = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ymd;
  return `${d} ${new Date(Date.UTC(y, m - 1, d)).toLocaleString("en-IN", { month: "short", timeZone: "UTC" })} ${y}`;
};
const daysBetween = (a: string, b: string) => {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
};
const ymdOf = (v: any) => String(v || "").slice(0, 10);

export function dueReminderMessage(inv: { customerName?: any; invoiceNumber?: any; date?: any; dueDate?: any; balanceAmount?: any }, today: string): string {
  const due = ymdOf(inv.dueDate);
  const bill = ymdOf(inv.date);
  const amount = Math.round(Number(inv.balanceAmount) || 0).toLocaleString("en-IN");
  let dueLine = "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(due)) {
    const late = daysBetween(due, today);
    dueLine = late > 0 ? `Promised date: ${dayText(due)} (${late} day${late === 1 ? "" : "s"} late).` : late === 0 ? `Promised date: today, ${dayText(due)}.` : `Please pay by ${dayText(due)}.`;
  }
  return [
    `🔔 *VALUE PLUS - Payment Reminder*`,
    ``,
    `Dear ${String(inv.customerName || "Customer").trim()},`,
    `₹${amount} is still pending on your bill ${inv.invoiceNumber}${bill ? ` (${dayText(bill)})` : ""}.`,
    ...(dueLine ? [dueLine] : []),
    ``,
    `Please pay urgently at the showroom counter or by UPI.`,
    `Thank you!`,
    `— VALUE PLUS (रिश्ता विश्वास का)`,
  ].join("\n");
}

/** "Reminded today" / "Reminded 2 days ago" for the last reminder; "" when never reminded. */
export function remindedLabel(at: any, today: string, toIndiaDay: (v: any) => string): string {
  if (!at) return "";
  const day = toIndiaDay(at);
  if (!day) return "";
  const ago = daysBetween(day, today);
  return ago <= 0 ? "Reminded today" : ago === 1 ? "Reminded yesterday" : `Reminded ${ago} days ago`;
}
