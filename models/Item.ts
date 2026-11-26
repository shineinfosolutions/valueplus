import mongoose, { Schema, Document, Model } from "mongoose";
import { allowedGstRate } from "@/lib/gst-rate";

export interface IWarrantyPlan {
  planName: string;
  durationMonths: number;
  price: number;
}

export interface IItem extends Document {
  code: string;
  vpCode?: string;
  /** Supplier item codes this product is billed under (e.g. "VP0012023" on a
   *  Value Plus Retail invoice), learned at purchase entry so the next bill
   *  matches the product by code instead of by name. */
  supplierCodes?: string[];
  name: string;
  description?: string;
  category: string;
  /** Optional sub-category under the category, e.g. Air Conditioners > Split AC (owner, 2026-11-21). */
  subCategory?: string;
  brand: string;
  unit: string;
  hsnCode: string;
  gstRate: number;
  purchasePrice: number;
  /** True when `purchasePrice` already has GST in it; profit then does not add GST on top. */
  purchaseIncludesGst?: boolean;
  sellingPrice: number;
  /** Value Plus Selling Price — the price Value Plus suggests this item be
   *  sold at. Reference only: billing can still charge any amount, this
   *  doesn't constrain it (unlike minSellingPrice). Defaults to sellingPrice
   *  when not explicitly set, but is independently editable from there. */
  vsp?: number;
  /** When the VSP was last changed from a price-list sheet, by whom, and from which file. */
  vspUpdatedAt?: Date;
  vspUpdatedBy?: string;
  vspUpdatedFrom?: string;
  /** From the brand price sheet (owner, 2026-11-26): the store's landing cost "New V+NLC" and the "MOP". Shown to the
   *  Admin / Manager only; the salesman sees V+NLC + 25% (lib/sales-price.ts). Not the purchase price. */
  vNlc?: number;
  mop?: number;
  /** Which of the store's two billing names this product is sold under. Set when
   *  the product is purchased; absent on older products, which are Value Plus. */
  billingEntity?: "valueplus" | "ashoka";
  minSellingPrice?: number;
  /** Locked minimum price set by Admin / Manager. Estimates may not go below it without the price-unlock PIN. 0 = no lock. */
  lockedMinPrice?: number;
  priceLockedBy?: string;
  priceLockedAt?: Date;
  maxDiscountPercent?: number;
  maxDiscountAmount?: number;
  incentiveTargetAmount?: number;
  incentiveAmount?: number;
  incentiveType?: "none" | "fixed" | "percentage";
  incentiveValue?: number;
  /** Every incentive rule on the product (₹ per piece and/or % rules, each with an optional minimum price and
   *  dates); they add together. See lib/incentive-rules.ts. The flat incentive* fields above mirror the first. */
  incentives?: Array<{ type: "fixed" | "percentage"; value: number; minPrice?: number; label?: string; startDate?: string; endDate?: string; active?: boolean }>;
  mrp: number;
  openingStock: number;
  /** currentStock/showroomStock/godownStock are derived aggregates, recomputed
   *  from stockByWarehouse by lib/stock.ts on every stock movement — never write
   *  them directly outside that helper, or they will drift from the real source
   *  of truth below. */
  currentStock: number;
  showroomStock?: number;
  godownStock?: number;
  /** The real source of truth: how much of this item sits at each specific
   *  warehouse. Replaces the old showroom/godown binary, which silently merged
   *  multiple real warehouses of the same type into one shared number. */
  stockByWarehouse?: Array<{ warehouseId: mongoose.Types.ObjectId; qty: number }>;
  reorderLevel: number;
  warehouse: string;
  /** Set only on an item that was folded into another during the per-warehouse
   *  stock migration (a historical duplicate created by stock-transfer's old
   *  "new Item per destination warehouse" workaround) — excluded from normal
   *  pickers/search going forward via `status: "inactive"`. */
  mergedIntoItemId?: mongoose.Types.ObjectId;
  status: "active" | "inactive";
  imageUrl?: string;
  isSerialized?: boolean;
  isBatchTracked?: boolean;
  batchNumber?: string;
  warrantyPlans?: IWarrantyPlan[];
}

const WarrantyPlanSchema = new Schema({
  planName: { type: String, required: true },
  durationMonths: { type: Number, required: true },
  price: { type: Number, required: true },
});

const IncentiveRuleSchema = new Schema(
  {
    type: { type: String, enum: ["fixed", "percentage"], default: "fixed" },
    value: { type: Number, default: 0 },
    minPrice: { type: Number, default: 0 },
    label: { type: String, default: "" },
    startDate: { type: String, default: "" },
    endDate: { type: String, default: "" },
    active: { type: Boolean, default: true },
  },
  { _id: false }
);

const ItemSchema = new Schema<IItem>(
  {
    code: { type: String, required: true, unique: true },
    vpCode: { type: String, index: true },
    supplierCodes: { type: [String], default: undefined, index: true },
    name: { type: String, required: true },
    description: { type: String, default: "" },
    category: { type: String, default: "" },
    subCategory: { type: String },
    brand: { type: String, default: "" },
    // New products are counted in NOS unless another unit is chosen.
    unit: { type: String, default: "NOS" },
    hsnCode: { type: String, default: "8528" },
    // Never saved above 18% (see lib/gst-rate.ts).
    gstRate: { type: Number, default: 18, set: (v: any) => allowedGstRate(v) },
    purchasePrice: { type: Number, required: true },
    purchaseIncludesGst: { type: Boolean, default: false },
    sellingPrice: { type: Number, required: true },
    vsp: { type: Number, default: 0 },
    vspUpdatedAt: { type: Date },
    vspUpdatedBy: { type: String, default: "" },
    vspUpdatedFrom: { type: String, default: "" },
    vNlc: { type: Number, default: 0 },
    mop: { type: Number, default: 0 },
    minSellingPrice: { type: Number, default: 0 },
    lockedMinPrice: { type: Number, default: 0 },
    priceLockedBy: { type: String, default: "" },
    priceLockedAt: { type: Date },
    maxDiscountPercent: { type: Number, default: 0 },
    maxDiscountAmount: { type: Number, default: 0 },
    incentiveTargetAmount: { type: Number, default: 0 },
    incentiveAmount: { type: Number, default: 0 },
    incentiveType: { type: String, enum: ["none", "fixed", "percentage"], default: "none" },
    incentiveValue: { type: Number, default: 0 },
    incentives: { type: [IncentiveRuleSchema], default: undefined },
    mrp: { type: Number, required: true },
    openingStock: { type: Number, default: 0 },
    currentStock: { type: Number, default: 0 },
    showroomStock: { type: Number, default: 0 },
    godownStock: { type: Number, default: 0 },
    stockByWarehouse: [
      {
        warehouseId: { type: Schema.Types.ObjectId, ref: "Warehouse", required: true },
        qty: { type: Number, default: 0 },
      },
    ],
    reorderLevel: { type: Number, default: 5 },
    warehouse: { type: String, default: "" },
    mergedIntoItemId: { type: Schema.Types.ObjectId, ref: "Item" },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    billingEntity: { type: String, enum: ["valueplus", "ashoka"], default: "valueplus", index: true },
    imageUrl: { type: String },
    isSerialized: { type: Boolean, default: false },
    isBatchTracked: { type: Boolean, default: false },
    batchNumber: { type: String, default: "" },
    warrantyPlans: [WarrantyPlanSchema],
  },
  { timestamps: true, collection: "items" }
);

ItemSchema.index({ currentStock: -1, name: 1 });
ItemSchema.index({ category: 1, brand: 1 });
ItemSchema.index({ code: 1 });
ItemSchema.index({ vpCode: 1 });
ItemSchema.index({ status: 1, warehouse: 1 });

const Item: Model<IItem> = mongoose.models.Item || mongoose.model<IItem>("Item", ItemSchema);
export default Item;
