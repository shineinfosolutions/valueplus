-- The Admin let a cashier check out without the day's cash / stock audits (memory.md §41): { by, reason, at } as JSON.
ALTER TABLE attendance ADD COLUMN auditCheckoutOverride TEXT;
