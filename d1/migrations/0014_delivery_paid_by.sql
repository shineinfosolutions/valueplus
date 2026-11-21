-- Delivery charge asked again when the goods leave the store (memory.md, 2026-11-21): who pays it, what we pay the
-- driver when "us" (never on the bill), and who entered it.
ALTER TABLE invoiceDelivery ADD COLUMN deliveryPaidBy TEXT;
ALTER TABLE invoiceDelivery ADD COLUMN deliveryCostByUs REAL;
ALTER TABLE invoiceDelivery ADD COLUMN deliveryCostBy TEXT;
