import { istDateOf, istTimeLabel } from "@/lib/ist";
import { NextResponse } from "next/server";
import { checkInStatus, checkoutIsHalfDay, lateMeansHalfDay } from "@/lib/attendance-rules";
import connectToDatabase from "@/lib/db";
import Attendance from "@/models/Attendance";
import User from "@/models/User";
import ShiftSetting from "@/models/ShiftSetting";
import { getActor } from "@/lib/requirePermission";
import { checkAtStore } from "@/lib/store-location";
import { notifyRoles } from "@/lib/notify";
import { getShift } from "@/lib/shift-settings";
import { closeAwayAtCheckout } from "@/lib/presence";
import { readStaff } from "@/lib/repo/staff/shadow-read";
import { CASHIER_ROLES, checkoutPending } from "@/lib/cashier-checkout";
import { hasCashierDuties } from "@/lib/cashier-duty";
import AuditLog from "@/models/AuditLog";

// Helper: Get IST Date string (YYYY-MM-DD)
function getISTDate(d = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch (e) {
    return istDateOf(d); // still the India date, never the UTC one
  }
}

// Helper: Get IST Time formatted (e.g., "10:15 AM")
function getISTTime(d = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch (e) {
    return istTimeLabel(d); // still India time, never UTC
  }
}

// Helper: Convert time string (12-hr or 24-hr) to minutes from midnight
function timeStringToMinutes(timeStr: string): number {
  if (!timeStr || timeStr === "--") return 0;
  
  // Try 12-hour format: "10:15 AM" or "06:30 PM"
  const match12 = timeStr.match(/(\d+):(\d+)\s*(AM|PM)?/i);
  if (match12) {
    let hours = parseInt(match12[1], 10);
    const minutes = parseInt(match12[2], 10);
    const meridiem = match12[3]?.toUpperCase();

    if (meridiem === "PM" && hours < 12) hours += 12;
    if (meridiem === "AM" && hours === 12) hours = 0;
    return hours * 60 + minutes;
  }

  // Try 24-hour format: "18:00"
  const match24 = timeStr.match(/(\d+):(\d+)/);
  if (match24) {
    const hours = parseInt(match24[1], 10);
    const minutes = parseInt(match24[2], 10);
    return hours * 60 + minutes;
  }

  return 0;
}

// GET Attendance Records
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date");
    const staffName = searchParams.get("staff");
    const staffId = searchParams.get("staffId");
    const month = searchParams.get("month"); // e.g. "2026-08"
    
    // Through the read:staff switch (lib/repo/staff/shadow-read.ts): MongoDB, MongoDB compared with D1, or D1.
    // attendance.list builds the same filter as before: one date (default: today in IST), or a month prefix, one
    // staff member by name and / or id; newest date first.
    const records = await readStaff("attendance.list", { dateParam, staffName, staffId, month, today: getISTDate() });
    return NextResponse.json({ success: true, data: records });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// Check-in / Check-out / Leave / Manual / Bulk Attendance
export async function POST(req: Request) {
  try {
    const body = await req.json();
    let {
      action,
      staffName,
      staffId,
      staffEmail,
      staffRole,
      userId,
      date,
      checkInTime: customCheckInTime,
      checkOutTime: customCheckOutTime,
      status: customStatus,
      notes,
      leaveType,
      leaveReason,
      advanceRequested,
      branchName,
      records: bulkRecords,
    } = body;
    
    await connectToDatabase();

    // Fetch active shift settings or default
    const shift = await getShift();

    const todayIST = getISTDate();
    const currentISTTime = getISTTime();
    const targetDate = date || todayIST;

    // ─────────────────────────────────────────────────────────────
    // 1. ACTION: CHECK-IN
    // ─────────────────────────────────────────────────────────────
    if (action === "check_in") {
      // A check-in is always for the person who is logged in, and only from inside the store with a selfie
      // (the Admin can check in from anywhere).
      const me = await getActor();
      if (!me) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
      staffName = me.name;
      staffId = me.id;
      userId = me.id;
      staffEmail = me.email;
      staffRole = me.role;
      let atStore: { distance: number | null } = { distance: null };
      let photoKey = "";
      if (!["admin", "superadmin"].includes(me.role)) {
        const at = checkAtStore(body);
        if (!at.ok) return NextResponse.json({ success: false, error: at.error }, { status: 400 });
        atStore = at;
        photoKey = String(body.photoKey || "");
        if (!photoKey.startsWith(`attendance/${me.id}/`)) {
          return NextResponse.json({ success: false, error: "Take your photo first. A check-in needs a selfie." }, { status: 400 });
        }
      }
      if (!staffName) {
        return NextResponse.json({ success: false, error: "Staff name is required for Check-In" }, { status: 400 });
      }

      let record = await Attendance.findOne({ staffName, date: targetDate });
      
      if (record && record.checkInTime && record.checkInTime !== "--") {
        return NextResponse.json({
          success: false,
          error: `${staffName} is already checked in today at ${record.checkInTime}`,
        }, { status: 400 });
      }

      const checkInMinutes = timeStringToMinutes(currentISTTime);
      const shiftStartMinutes = timeStringToMinutes(shift.startTime);
      const graceMinutes = shift.lateGraceMinutes || 15;
      const halfDayCutoffMinutes = timeStringToMinutes(shift.halfDayLateCutoff || "12:00");

      // Minutes after the 10:00 shift start (the Manager and Admin are told, even inside the grace time).
      const lateMinutes = Math.max(0, checkInMinutes - shiftStartMinutes);
      // Past the half-day cutoff is a Half-Day only for the Store Manager and Cashier; others are Late (lib/attendance-rules.ts).
      const calculatedStatus = checkInStatus(staffRole, checkInMinutes, shiftStartMinutes, graceMinutes, halfDayCutoffMinutes);
      const isLate = calculatedStatus !== "Present";

      const statusRemark = calculatedStatus === "Half-Day"
        ? `Checked in past half-day cutoff (${currentISTTime})`
        : checkInMinutes > halfDayCutoffMinutes
        ? `Checked in late at ${currentISTTime}, past the half-day cutoff (no half-day for this role)`
        : calculatedStatus === "Late"
        ? `Checked in late at ${currentISTTime} (Grace: ${shift.startTime} + ${graceMinutes}m)`
        : `Checked in on time at ${currentISTTime}`;

      if (record) {
        record.checkInTime = currentISTTime;
        record.status = calculatedStatus;
        record.isLate = isLate;
        record.notes = notes || statusRemark;
        record.shiftName = shift.shiftName;
        record.lateMinutes = lateMinutes;
        record.checkInPhotoKey = photoKey;
        record.checkInLat = Number(body.lat) || undefined;
        record.checkInLng = Number(body.lng) || undefined;
        record.checkInDistanceM = atStore.distance ?? undefined;
        record.branchName = branchName || record.branchName;
        if (staffRole) record.staffRole = staffRole;
        if (staffEmail) record.staffEmail = staffEmail;
        if (staffId) record.staffId = staffId;
        if (userId) record.userId = userId;
        await record.save();
      } else {
        record = await Attendance.create({
          staffName,
          staffId: staffId || "",
          staffEmail: staffEmail || "",
          staffRole: staffRole || "salesman",
          userId: userId || "",
          branchName: branchName || "Ashoka Enterprises (Kunraghat Showroom)",
          date: targetDate,
          checkInTime: currentISTTime,
          status: calculatedStatus,
          isLate,
          shiftName: shift.shiftName,
          notes: notes || statusRemark,
          lateMinutes,
          checkInPhotoKey: photoKey,
          checkInLat: Number(body.lat) || undefined,
          checkInLng: Number(body.lng) || undefined,
          checkInDistanceM: atStore.distance ?? undefined,
        });
      }

      // The Admin is told of every check-in; the Store Manager only when it was late.
      try {
        const late = lateMinutes > 0;
        const notice = {
          type: "general" as const,
          title: late ? `${lateMinutes} min late: ${staffName}` : `${staffName} checked in`,
          message: `${staffName} checked in at ${currentISTTime}${late ? `, ${lateMinutes} minute${lateMinutes === 1 ? "" : "s"} after the 10:00 start` : ""}.`,
          link: "/staff/directory",
          createdBy: staffName,
        };
        await notifyRoles(["admin", "superadmin"], notice, me.id);
        if (late) await notifyRoles(["manager"], notice, me.id);
      } catch (e) {
        console.warn("Notice: check-in notice:", e);
      }

      return NextResponse.json({
        success: true,
        data: record,
        message: `✅ ${staffName} Checked In at ${currentISTTime} (${calculatedStatus})`,
      });
    }

    // ─────────────────────────────────────────────────────────────
    // ADMIN: let a cashier check out today without the audits (emergency), with a reason.
    // ─────────────────────────────────────────────────────────────
    if (action === "allow_checkout") {
      const me = await getActor();
      if (!me || !["admin", "superadmin"].includes(me.role)) {
        return NextResponse.json({ success: false, error: "Only the Admin can allow this." }, { status: 403 });
      }
      const reason = String(body.reason || "").trim();
      if (reason.length < 3) return NextResponse.json({ success: false, error: "Write the reason." }, { status: 400 });
      const rec: any = await Attendance.findOne({ staffName, date: targetDate });
      if (!rec || !rec.checkInTime || rec.checkInTime === "--") {
        return NextResponse.json({ success: false, error: `${staffName} has not checked in on ${targetDate}.` }, { status: 400 });
      }
      rec.auditCheckoutOverride = { by: me.name, reason: reason.slice(0, 300), at: new Date() };
      rec.markModified("auditCheckoutOverride");
      await rec.save();
      await AuditLog.create({
        action: "attendance.checkout.override",
        entityType: "Attendance",
        entityRef: `${staffName} ${targetDate}`,
        entityId: String(rec._id),
        reason: `Admin allowed checkout without the day's audits: ${reason}`,
        performedBy: me.name,
        performedByUserId: me.id,
        performedByRole: me.role,
        pinVerified: false,
        metadata: { pending: await checkoutPending(targetDate) },
      }).catch(() => {});
      return NextResponse.json({ success: true, message: `${staffName} can now check out today.` });
    }

    // ─────────────────────────────────────────────────────────────
    // 2. ACTION: CHECK-OUT
    // ─────────────────────────────────────────────────────────────
    if (action === "check_out") {
      if (!staffName) {
        return NextResponse.json({ success: false, error: "Staff name is required for Check-Out" }, { status: 400 });
      }

      let record = await Attendance.findOne({ staffName, date: targetDate });
      
      if (!record || !record.checkInTime || record.checkInTime === "--") {
        return NextResponse.json({
          success: false,
          error: `No active Check-In found for ${staffName} on ${targetDate}. Please Check-In first.`,
        }, { status: 400 });
      }

      if (record.checkOutTime && record.checkOutTime !== "--") {
        return NextResponse.json({
          success: false,
          error: `${staffName} has already checked out for today at ${record.checkOutTime}`,
        }, { status: 400 });
      }

      // A cashier checks out only after the day's cash audit and the Electronic and Mobile stock audits are done
      // (lib/cashier-checkout.ts), unless the Admin allowed this checkout.
      const outRole = String((record as any).staffRole || staffRole || "").toLowerCase();
      const outUser: any = await User.findOne({ name: staffName }).select("role designation").lean();
      const cashierDuty = CASHIER_ROLES.includes(outRole) || hasCashierDuties(outUser?.role || outRole, outUser?.designation);
      if (cashierDuty && !(record as any).auditCheckoutOverride?.by) {
        const pendingAudits = await checkoutPending(targetDate);
        if (pendingAudits.length > 0) {
          try {
            await notifyRoles(["admin", "superadmin"], {
              type: "general",
              title: `${staffName} cannot check out yet`,
              message: `${staffName} tried to check out at ${currentISTTime}. Still pending: ${pendingAudits.join(", ")}. You can allow the checkout on Staff Attendance.`,
              link: "/staff/attendance",
              createdBy: staffName,
            });
          } catch (e) {
            console.warn("Notice: checkout blocked notice:", e);
          }
          return NextResponse.json(
            {
              success: false,
              pendingAudits,
              error: `Finish today's ${pendingAudits.join(", ")} before checking out.`,
            },
            { status: 400 }
          );
        }
      }

      record.checkOutTime = currentISTTime;
      // Still outside the store when checking out: that time outside ends here.
      closeAwayAtCheckout(record, new Date());

      // Calculate working minutes
      const inMin = timeStringToMinutes(record.checkInTime);
      const outMin = timeStringToMinutes(currentISTTime);
      const durationMinutes = Math.max(0, outMin - inMin);
      record.workingDurationMinutes = durationMinutes;

      const workedHours = durationMinutes / 60;
      const minFullDayHours = shift.minHoursForFullDay || 7.5;
      const minHalfDayHours = shift.minHoursForHalfDay || 4.0;
      const shiftEndMinutes = timeStringToMinutes(shift.endTime);

      let isEarlyCheckout = false;

      // Check if checkout is before required full-day hours or before shift end.
      // Short hours from coming late make a Half-Day only for the Store Manager and Cashier (lib/attendance-rules.ts).
      const role = (record as any).staffRole || staffRole;
      if (!shift.allowEarlyCheckoutWithoutPenalty && !lateMeansHalfDay(role)) {
        if (checkoutIsHalfDay(role, workedHours, minHalfDayHours, minFullDayHours, outMin, shiftEndMinutes)) {
          record.status = "Half-Day";
          isEarlyCheckout = true;
          record.notes = (record.notes ? record.notes + " | " : "") + `Early Check-Out at ${currentISTTime}, before the shift ends at ${shift.endTime}. Marked as Half-Day.`;
        } else {
          isEarlyCheckout = false;
          if (record.status !== "Late") record.status = "Present";
          record.notes = (record.notes ? record.notes + " | " : "") + `Shift Completed (${workedHours.toFixed(1)} hrs)`;
        }
      } else if (!shift.allowEarlyCheckoutWithoutPenalty) {
        if (workedHours < minHalfDayHours) {
          // Worked less than half-day minimum
          record.status = "Half-Day";
          isEarlyCheckout = true;
          record.notes = (record.notes ? record.notes + " | " : "") + `Early Check-Out at ${currentISTTime} (${workedHours.toFixed(1)} hrs < min ${minHalfDayHours} hrs required)`;
        } else if (workedHours < minFullDayHours || outMin < shiftEndMinutes) {
          // Worked between half-day and full-day minimum -> Half Day
          record.status = "Half-Day";
          isEarlyCheckout = true;
          record.notes = (record.notes ? record.notes + " | " : "") + `Early Check-Out at ${currentISTTime} (${workedHours.toFixed(1)} hrs worked, shift ends ${shift.endTime}). Marked as Half-Day.`;
        } else {
          // Completed full shift
          isEarlyCheckout = false;
          if (record.status !== "Late") {
            record.status = "Present";
          }
          record.notes = (record.notes ? record.notes + " | " : "") + `Shift Completed (${workedHours.toFixed(1)} hrs)`;
        }
      } else {
        if (record.status !== "Late") {
          record.status = "Present";
        }
      }

      record.isEarlyCheckout = isEarlyCheckout;
      await record.save();

      const hoursDisplay = `${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}m`;
      return NextResponse.json({
        success: true,
        data: record,
        message: `🏁 ${staffName} Checked Out at ${currentISTTime} (Worked: ${hoursDisplay}, Status: ${record.status})`,
      });
    }

    // ─────────────────────────────────────────────────────────────
    // 3. ACTION: MANUAL ENTRY / SAVE DAILY ATTENDANCE (ADMIN / HR)
    // ─────────────────────────────────────────────────────────────
    if (action === "manual_entry" || action === "save_daily_attendance") {
      if (!staffName) {
        return NextResponse.json({ success: false, error: "Staff name is required" }, { status: 400 });
      }

      const inTime = customCheckInTime || "--";
      const outTime = customCheckOutTime || "--";
      
      let durationMinutes = 0;
      if (inTime !== "--" && outTime !== "--") {
        const inM = timeStringToMinutes(inTime);
        const outM = timeStringToMinutes(outTime);
        durationMinutes = Math.max(0, outM - inM);
      }

      let statusToSet = customStatus || "Present";
      if (!customStatus && inTime !== "--" && outTime !== "--") {
        const workedHours = durationMinutes / 60;
        statusToSet = workedHours >= (shift.minHoursForFullDay || 7.5) ? "Present" : "Half-Day";
      }

      const record = await Attendance.findOneAndUpdate(
        { staffName, date: targetDate },
        {
          staffName,
          staffId: staffId || "",
          staffEmail: staffEmail || "",
          staffRole: staffRole || "salesman",
          userId: userId || "",
          branchName: branchName || "Ashoka Enterprises (Kunraghat Showroom)",
          date: targetDate,
          checkInTime: inTime,
          checkOutTime: outTime,
          workingDurationMinutes: durationMinutes,
          status: statusToSet,
          shiftName: shift.shiftName,
          notes: notes || `Admin updated attendance for ${targetDate}`,
        },
        { upsert: true, new: true }
      );

      return NextResponse.json({
        success: true,
        data: record,
        message: `Attendance updated for ${staffName} on ${targetDate}`,
      });
    }

    // ─────────────────────────────────────────────────────────────
    // 4. ACTION: BULK MARK PRESENT (ALL STAFF FOR A DATE)
    // ─────────────────────────────────────────────────────────────
    if (action === "bulk_mark_present") {
      const activeUsers = await User.find({ status: "active" }).lean();
      const defaultInTime = shift.startTime ? `${shift.startTime.split(":")[0] > "12" ? Number(shift.startTime.split(":")[0]) - 12 : shift.startTime.split(":")[0]}:${shift.startTime.split(":")[1]} AM` : "10:00 AM";

      const promises = activeUsers.map(async (u) => {
        return Attendance.findOneAndUpdate(
          { staffName: u.name, date: targetDate },
          {
            $setOnInsert: {
              staffName: u.name,
              staffId: u._id.toString(),
              staffEmail: u.email,
              staffRole: u.role,
              userId: u._id.toString(),
              branchName: u.assignedWarehouseName || branchName || "Kunraghat Showroom",
              date: targetDate,
              checkInTime: defaultInTime,
              checkOutTime: "--",
              workingDurationMinutes: 0,
              status: "Present",
              shiftName: shift.shiftName,
              notes: "Bulk marked present by Store Manager",
            },
          },
          { upsert: true, new: true }
        );
      });

      await Promise.all(promises);

      return NextResponse.json({
        success: true,
        message: `Marked ${activeUsers.length} staff members Present for ${targetDate}`,
      });
    }

    // ─────────────────────────────────────────────────────────────
    // 5. ACTION: APPLY LEAVE
    // ─────────────────────────────────────────────────────────────
    if (action === "apply_leave") {
      if (!staffName) {
        return NextResponse.json({ success: false, error: "Staff name is required" }, { status: 400 });
      }

      let record = await Attendance.findOne({ staffName, date: targetDate });
      if (record) {
        record.status = "On Leave";
        record.leaveType = leaveType || "Casual";
        record.leaveStatus = "Pending";
        record.leaveReason = leaveReason || "Personal Leave";
        await record.save();
      } else {
        record = await Attendance.create({
          staffName,
          staffId: staffId || "",
          staffEmail: staffEmail || "",
          staffRole: staffRole || "salesman",
          userId: userId || "",
          date: targetDate,
          checkInTime: "--",
          checkOutTime: "--",
          workingDurationMinutes: 0,
          status: "On Leave",
          leaveType: leaveType || "Casual",
          leaveStatus: "Pending",
          leaveReason: leaveReason || "Personal Leave",
          branchName: branchName || "Kunraghat Showroom",
        });
      }
      return NextResponse.json({ success: true, data: record, message: `Leave application submitted for ${staffName}` });
    }

    // ─────────────────────────────────────────────────────────────
    // 6. ACTION: REQUEST ADVANCE
    // ─────────────────────────────────────────────────────────────
    if (action === "request_advance") {
      const amount = Number(advanceRequested || 0);
      if (amount <= 0) {
        return NextResponse.json({ success: false, error: "Valid advance amount is required" }, { status: 400 });
      }
      await User.findOneAndUpdate(
        { name: staffName },
        { $inc: { advanceBalance: amount } }
      );
      return NextResponse.json({
        success: true,
        message: `Advance loan request of ₹${amount.toLocaleString("en-IN")} submitted for ${staffName}!`,
      });
    }

    return NextResponse.json({ success: false, error: "Invalid action." }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// DELETE Attendance Record
export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Attendance Record ID is required" }, { status: 400 });
    }
    await connectToDatabase();
    await Attendance.findByIdAndDelete(id);
    return NextResponse.json({ success: true, message: "Attendance record deleted successfully" });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
