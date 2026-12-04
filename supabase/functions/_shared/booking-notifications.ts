import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export async function notifyAdminBookingFailure(admin: SupabaseClient) {
  const { error } = await admin.rpc("notify_admins_booking_error", {
    p_error_code: "BOOKING_FAILED",
  });
  if (error) {
    console.error("BUSNET booking failure notification could not be created", {
      errorCode: error.code,
    });
  }
}
