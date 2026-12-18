import { useMemo } from "react";
import type { AttendanceRecord, StaffStatusLog, StoreStaff } from "@/lib/supabase";
import { workedMilliseconds } from "@/lib/staffShift";

export { workedMilliseconds } from "@/lib/staffShift";

type Props = {
  staff: StoreStaff[];
  attendance: AttendanceRecord[];
  statusLogs: StaffStatusLog[];
  staffId?: string;
};

type ShiftEvent = {
  id: string;
  timestamp: string;
  label: string;
  photo?: string | null;
};

const dayOf = (value: string) => new Date(value).toISOString().slice(0, 10);
const clockTime = (value: string) => new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const durationLabel = (milliseconds: number) => {
  const minutes = Math.max(0, Math.floor(milliseconds / 60000));
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

export default function StaffShiftReport({ staff, attendance, statusLogs, staffId }: Props) {
  const shifts = useMemo(() => {
    const people = staffId ? staff.filter((person) => person.id === staffId) : staff;
    return people.flatMap((person) => {
      const personAttendance = attendance.filter((record) => record.staff_id === person.id);
      const personLogs = statusLogs.filter((log) => log.staff_id === person.id);
      const dates = new Set([
        ...personAttendance.map((record) => record.work_date),
        ...personLogs.map((log) => dayOf(log.created_at)),
      ]);
      return [...dates].sort().reverse().map((date) => {
        const record = personAttendance.find((row) => row.work_date === date);
        const logs = personLogs.filter((log) => dayOf(log.created_at) === date)
          .sort((a, b) => a.created_at.localeCompare(b.created_at));
        const timeline: ShiftEvent[] = logs.map((log) => ({
          id: log.id,
          timestamp: log.created_at,
          label: log.status.replace("_", " "),
          photo: log.proof_path,
        }));

        if (record?.check_in_at && !timeline.some((event) => event.label === "on duty")) {
          timeline.unshift({ id: `${record.id}-check-in`, timestamp: record.check_in_at, label: "check in", photo: record.check_in_proof_path });
        } else if (record?.check_in_proof_path) {
          const firstDuty = timeline.find((event) => event.label === "on duty");
          if (firstDuty && !firstDuty.photo) firstDuty.photo = record.check_in_proof_path;
        }
        if (record?.check_out_at && !timeline.some((event) => event.label === "off duty")) {
          timeline.push({ id: `${record.id}-check-out`, timestamp: record.check_out_at, label: "check out", photo: record.check_out_proof_path });
        } else if (record?.check_out_proof_path) {
          const lastOffDuty = [...timeline].reverse().find((event) => event.label === "off duty");
          if (lastOffDuty && !lastOffDuty.photo) lastOffDuty.photo = record.check_out_proof_path;
        }

        const duration = workedMilliseconds(date, record, logs);
        return {
          id: `${person.id}-${date}`,
          name: person.name,
          date,
          duration,
          timeline: timeline.sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
        };
      });
    });
  }, [attendance, staff, staffId, statusLogs]);

  return <section className="panel staff-shift-report">
    <div className="panel-head"><h2>{staffId ? "My shift hours & selfies" : "Staff hours & selfie timeline"}</h2><span>{shifts.length} shifts</span></div>
    {shifts.map((shift) => <article className="staff-shift-card" key={shift.id}>
      <div className="staff-shift-summary"><strong>{shift.name}</strong><span>{shift.date} · {durationLabel(shift.duration)}</span></div>
      {shift.timeline.length ? <div className="staff-shift-timeline">
        {shift.timeline.map((event) => <div className="staff-shift-event" key={event.id}>
          {event.photo && <a href={event.photo} target="_blank" rel="noreferrer" aria-label={`${event.label} selfie for ${shift.name}`}>
            <img src={event.photo} alt={`${event.label} selfie`} />
          </a>}
          <div><strong>{event.label}</strong><small>{clockTime(event.timestamp)}</small></div>
        </div>)}
      </div> : <p className="muted">No shift events were recorded.</p>}
    </article>)}
    {!shifts.length && <p className="muted">No staff shift records are available.</p>}
  </section>;
}
