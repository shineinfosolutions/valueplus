-- The brand price sheet's "New V+NLC" and "MOP" on each product (memory.md, 2026-11-26).
ALTER TABLE items ADD COLUMN vNlc REAL;
ALTER TABLE items ADD COLUMN mop REAL;
-- The price a discount request was measured from (V+NLC + 25%, else the VSP).
ALTER TABLE discountApprovals ADD COLUMN salesPrice REAL;
