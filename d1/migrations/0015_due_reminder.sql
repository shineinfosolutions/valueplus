-- The last WhatsApp payment reminder sent from the dues list (memory.md, 2026-11-21): when and by whom.
ALTER TABLE invoices ADD COLUMN dueReminderAt TEXT;
ALTER TABLE invoices ADD COLUMN dueReminderBy TEXT;
