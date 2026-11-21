-- A mobile's IMEI number(s) on its bill line, one per phone (memory.md, 2026-11-21).
ALTER TABLE invoiceItems ADD COLUMN imei TEXT;
