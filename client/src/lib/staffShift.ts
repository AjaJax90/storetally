import type { AttendanceRecord, StaffStatusLog } from "@/lib/supabase";

export function workedMilliseconds(
  date: string,
  attendance: AttendanceRecord | undefined,
  events: StaffStatusLog[],
) {
  const startOfDay = new Date(`${date}T00:00:00.000Z`).getTime();
  const endOfDay = startOfDay + 24 * 60 * 60 * 1000;
  const startTime = attendance?.check_in_at ? new Date(attendance.check_in_at).getTime() : undefined;
  const endTime = attendance?.check_out_at ? new Date(attendance.check_out_at).getTime() : Date.now();
  let activeFrom: number | undefined = startTime;
  let total = 0;

  for (const event of [...events].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const time = new Date(event.created_at).getTime();
    if (event.status === "on_duty") {
      if (activeFrom === undefined) activeFrom = time;
      continue;
    }
    if ((event.status === "on_break" || event.status === "off_duty") && activeFrom !== undefined) {
      total += Math.max(0, time - activeFrom);
      activeFrom = undefined;
    }
  }

  if (activeFrom !== undefined) {
    total += Math.max(0, Math.min(endTime, endOfDay) - Math.max(activeFrom, startOfDay));
  }
  return total;
}
