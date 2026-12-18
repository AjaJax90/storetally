import { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, Plus, UserCheck, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { createNotification, getAttendanceSettings, getDailyReport, listAttendanceRecords, listEodReconciliations, listNotifications, listStaff, listStaffStatusLogs, loadCloudRows, saveAttendanceSettings, saveDailyReport, saveStaff, setStaffActive, type AttendanceRecord, type EodReconciliation, type InAppNotification, type StaffStatusLog, type StoreStaff } from "@/lib/supabase";
import StaffShiftReport, { workedMilliseconds } from "@/components/StaffShiftReport";

type SaleLike = { amount: number; payment: string; item: string; quantity: number };
type ProductLike = { name: string; quantity: number };
type InquiryLike = { status: string; customer_name: string; what_asked: string; phone: string };
type Props = { storeId: string; storeName: string; ownerUserId?: string; sales: SaleLike[]; products: ProductLike[]; inquiries?: InquiryLike[]; owner: boolean };
const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#39;",
}[character] || character));
const objectRows = (value: unknown): Record<string, unknown>[] => Array.isArray(value)
  ? value.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null)
  : [];

export default function StaffReportsPanel({ storeId, storeName, ownerUserId, sales, products, inquiries = [], owner }: Props) {
  const [staff, setStaff] = useState<StoreStaff[]>([]); const [attendance, setAttendance] = useState<AttendanceRecord[]>([]); const [statusLogs, setStatusLogs] = useState<StaffStatusLog[]>([]); const [eod, setEod] = useState<EodReconciliation[]>([]); const [reportInquiries, setReportInquiries] = useState<InquiryLike[]>(inquiries); const [notifications, setNotifications] = useState<InAppNotification[]>([]); const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [phone, setPhone] = useState(""); const [opening, setOpening] = useState("09:00"); const [closing, setClosing] = useState("18:00"); const [reportTime, setReportTime] = useState("18:30"); const [lateThreshold, setLateThreshold] = useState(15); const [method, setMethod] = useState<"shared_device" | "individual_login" | "both">("shared_device"); const [report, setReport] = useState<Record<string, unknown> | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!owner) return; void Promise.all([listStaff(storeId), listAttendanceRecords(storeId, new Date(Date.now() - 31 * 86400000).toISOString().slice(0, 10)), listStaffStatusLogs(storeId), listEodReconciliations(storeId), loadCloudRows<InquiryLike>("inquiries", storeId), getAttendanceSettings(storeId), ownerUserId ? listNotifications(storeId, ownerUserId) : Promise.resolve([] as InAppNotification[])]).then(([people, rows, logs, reconciliations, inquiryRows, settings, savedNotifications]) => { setStaff(people); setAttendance(rows); setStatusLogs(logs); setEod(reconciliations); setReportInquiries(inquiryRows); setNotifications(savedNotifications); if (settings) { setOpening(settings.opening_time); setClosing(settings.closing_time); setReportTime(settings.report_time); setLateThreshold(settings.late_threshold_minutes); setMethod(settings.attendance_method); } }).catch((error) => toast.error("Could not load attendance report data", { description: error instanceof Error ? error.message : "Try refreshing." })); }, [owner, ownerUserId, storeId]);
  const today = new Date().toISOString().slice(0, 10);
  const totals = useMemo<any>(() => sales.reduce((acc: any, sale) => { acc.total += sale.amount; acc[sale.payment] = (acc[sale.payment] || 0) + sale.amount; acc.items[sale.item] = (acc.items[sale.item] || 0) + sale.quantity; return acc; }, { total: 0, items: {} as Record<string, number>, Cash: 0, Transfer: 0, POS: 0, Debt: 0 } as Record<string, any>), [sales]);
  if (!owner) return null;
  const add = async () => { if (!name.trim()) return toast.error("Enter the employee name"); setBusy(true); try { const created = await saveStaff({ store_id: storeId, name: name.trim(), email: email.trim() || null, phone: phone.trim() || null }); setStaff((rows) => [...rows, created]); setName(""); setEmail(""); setPhone(""); toast.success(`Staff ID ${created.staff_code} created`); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not add employee"); } finally { setBusy(false); } };
  const saveSettings = async () => { try { await saveAttendanceSettings({ store_id: storeId, opening_time: opening, closing_time: closing, report_time: reportTime, late_threshold_minutes: lateThreshold, attendance_method: method, report_email: false, report_whatsapp: false }); toast.success("Attendance settings saved"); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save settings"); } };
  const generate = async () => {
    setBusy(true);
    try {
      const existing = await getDailyReport(storeId, today);
      const [latestStaff, latestAttendance, latestLogs, latestEod, latestInquiries] = await Promise.all([
        listStaff(storeId),
        listAttendanceRecords(storeId, new Date(Date.now() - 31 * 86400000).toISOString().slice(0, 10)),
        listStaffStatusLogs(storeId),
        listEodReconciliations(storeId),
        loadCloudRows<InquiryLike>("inquiries", storeId),
      ]);
      const inquiryRows = latestInquiries.length || !reportInquiries.length ? latestInquiries : reportInquiries;
      setStaff(latestStaff);
      setAttendance(latestAttendance);
      setStatusLogs(latestLogs);
      setEod(latestEod);
      setReportInquiries(latestInquiries);
      const bestSelling = Object.entries(totals.items).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 5).map(([item, quantity]) => ({ item, quantity }));
      const dailyLogs = latestLogs.filter((log) => new Date(log.created_at).toISOString().slice(0, 10) === today);
      const payload = {
        storeName,
        date: today,
        salesTotal: totals.total,
        paymentBreakdown: { Cash: totals.Cash, Transfer: totals.Transfer, POS: totals.POS, Debt: totals.Debt },
        bestSelling,
        inventory: products.map((product) => ({ name: product.name, quantity: product.quantity })),
        lowStock: products.filter((product) => product.quantity <= 2).map((product) => ({ name: product.name, quantity: product.quantity })),
        attendance: latestStaff.map((person) => {
          const row = latestAttendance.find((entry) => entry.staff_id === person.id && entry.work_date === today);
          const personLogs = dailyLogs.filter((log) => log.staff_id === person.id);
          return {
            staffId: person.staff_code,
            name: person.name,
            status: row?.status || (person.active ? "absent" : "deactivated"),
            checkIn: row?.check_in_at || null,
            checkInSelfie: row?.check_in_proof_path || null,
            checkOut: row?.check_out_at || null,
            checkOutSelfie: row?.check_out_proof_path || null,
            hoursWorked: Math.round(workedMilliseconds(today, row, personLogs) / 60000),
            events: personLogs.map((log) => ({ status: log.status, timestamp: log.created_at, selfie: log.proof_path || null })),
          };
        }),
        disputes: [
          ...inquiryRows.filter((inquiry) => inquiry.status !== "Sold").map((inquiry) => ({
          type: "unresolved_inquiry",
          customer: inquiry.customer_name,
          details: inquiry.what_asked,
          status: inquiry.status,
          })),
          ...latestEod.filter((entry) => entry.date === today && Number(entry.variance) !== 0).map((entry) => ({
            type: "cash_variance",
            customer: "",
            details: entry.notes || `Reconciliation variance: ${entry.variance}`,
            status: "needs review",
            amount: entry.variance,
          })),
        ],
        attentionItems: [
          ...products.filter((product) => product.quantity <= 0).map((product) => `${product.name} is out of stock`),
          ...inquiryRows.filter((inquiry) => inquiry.status !== "Sold").map((inquiry) => `${inquiry.status} inquiry: ${inquiry.what_asked}`),
          ...latestEod.filter((entry) => entry.date === today && Number(entry.variance) !== 0).map((entry) => `Cash variance: ${entry.variance}`),
        ],
      };
      await saveDailyReport({ store_id: storeId, report_date: today, payload });
      if (ownerUserId) {
        const notification = await createNotification({ store_id: storeId, user_id: ownerUserId, title: "Daily business report ready", body: `${storeName}'s report for ${today} is saved in StoreTally.` });
        setNotifications((rows) => [notification, ...rows].slice(0, 20));
      }
      setReport(payload);
      toast.success(existing ? "Daily business report updated" : "Daily business report saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not generate report");
    } finally {
      setBusy(false);
    }
  };
  const print = () => {
    if (!report) return;
    const popup = window.open("", "_blank", "noopener,noreferrer");
    if (!popup) return toast.error("Allow pop-ups to download the report");
    const payment = typeof report.paymentBreakdown === "object" && report.paymentBreakdown !== null
      ? report.paymentBreakdown as Record<string, unknown>
      : {};
    const attendanceRows = objectRows(report.attendance);
    const inventoryRows = objectRows(report.inventory);
    const disputeRows = objectRows(report.disputes);
    const attentionItems = Array.isArray(report.attentionItems) ? report.attentionItems : [];
    const formatMinutes = (value: unknown) => {
      const minutes = Math.max(0, Number(value || 0));
      return `${Math.floor(minutes / 60)}h ${Math.floor(minutes % 60)}m`;
    };
    const attendanceHtml = attendanceRows.map((row) => {
      const events = objectRows(row.events).map((event) => {
        const selfie = typeof event.selfie === "string" ? event.selfie : "";
        return `<li>${escapeHtml(event.status)} · ${escapeHtml(event.timestamp)}${selfie ? ` · <a href="${escapeHtml(selfie)}">View selfie</a><br><img src="${escapeHtml(selfie)}" alt="Shift selfie" style="width:90px;height:90px;object-fit:cover">` : ""}</li>`;
      }).join("");
      return `<article><strong>${escapeHtml(row.name)} (${escapeHtml(row.staffId)})</strong><p>Status: ${escapeHtml(row.status)} · Hours worked: ${formatMinutes(row.hoursWorked)}</p><ul>${events || "<li>No selfie events recorded</li>"}</ul></article>`;
    }).join("");
    popup.document.write(`<html><head><title>${escapeHtml(storeName)} report ${today}</title><style>body{font-family:Arial;color:#2f2723;padding:32px}h1{color:#b56550}section{margin:20px 0;padding:14px;border:1px solid #eadcd4;border-radius:8px}li{margin:6px 0}article{padding:10px 0;border-bottom:1px solid #eadcd4}img{margin:6px}</style></head><body><h1>${escapeHtml(storeName)} — Daily Business Report</h1><p>${today}</p><section><h2>Sales</h2><p>Total: ₦${Number(report.salesTotal || 0).toLocaleString()}</p><p>Cash ₦${Number(payment.Cash || 0).toLocaleString()} · Transfer ₦${Number(payment.Transfer || 0).toLocaleString()} · POS ₦${Number(payment.POS || 0).toLocaleString()} · Debt ₦${Number(payment.Debt || 0).toLocaleString()}</p></section><section><h2>Inventory snapshot</h2><ul>${inventoryRows.map((row) => `<li>${escapeHtml(row.name)}: ${escapeHtml(row.quantity)} units</li>`).join("") || "<li>No inventory data</li>"}</ul></section><section><h2>Disputes &amp; exceptions</h2><ul>${disputeRows.map((row) => `<li>${escapeHtml(row.type)} · ${escapeHtml(row.customer)} · ${escapeHtml(row.details)} · ${escapeHtml(row.status)}</li>`).join("") || "<li>No unresolved disputes recorded</li>"}</ul></section><section><h2>Staff hours &amp; selfie timeline</h2>${attendanceHtml || "<p>No attendance records</p>"}</section><section><h2>Attention items</h2><ul>${attentionItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("") || "<li>None recorded</li>"}</ul></section><script>window.print()</script></body></html>`);
    popup.document.close();
  };
  return <section className="staff-reports-panel"><div className="section-title-row"><div><p className="eyebrow">OWNER ADMIN</p><h2>Staff &amp; daily reports</h2></div><button className="outline-button" onClick={() => void generate()} disabled={busy}><BarChart3 size={14} /> Generate today</button></div><div className="attendance-settings"><p className="settings-section-label">Attendance &amp; report settings</p><div className="settings-inline"><label>Opening<input type="time" value={opening} onChange={(e) => setOpening(e.target.value)} /></label><label>Closing<input type="time" value={closing} onChange={(e) => setClosing(e.target.value)} /></label><label>Report time<input type="time" value={reportTime} onChange={(e) => setReportTime(e.target.value)} /></label><label>Late after (min)<input type="number" min="0" value={lateThreshold} onChange={(e) => setLateThreshold(Number(e.target.value))} /></label></div><select className="attendance-method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}><option value="shared_device">Shared business device</option><option value="individual_login">Individual staff login</option><option value="both">Both methods</option></select><button className="outline-button" onClick={() => void saveSettings()}>Save settings</button></div><div className="staff-form"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Employee name" /><input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Login email (optional)" type="email" /><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" /><button className="primary-button" onClick={() => void add()} disabled={busy}><Plus size={15} /> Add staff</button></div><div className="staff-list">{staff.map((person) => <div className="staff-row" key={person.id}><UserCheck size={16} /><div><strong>{person.name}</strong><small>{person.staff_code} · {person.active ? "Active" : "Deactivated"}</small></div><button className="icon-button" title={person.active ? "Deactivate" : "Reactivate"} onClick={() => void setStaffActive(person.id, !person.active).then((next) => setStaff((rows) => rows.map((row) => row.id === next.id ? next : row)))}>{person.active ? <UserMinus size={15} /> : <UserCheck size={15} />}</button></div>)}{!staff.length && <p className="muted">Add employees to enable shared-device name selection and individual attendance histories.</p>}</div>{notifications.length > 0 && <div className="notification-list"><p className="settings-section-label">In-app notifications</p>{notifications.slice(0, 3).map((notification) => <div className="notification-row" key={notification.id}><strong>{notification.title}</strong><small>{notification.body}</small></div>)}</div>}<StaffShiftReport staff={staff} attendance={attendance} statusLogs={statusLogs} />{report && <div className="report-card"><div><strong>Today's report is saved</strong><small>Sales, inventory, disputes, attendance hours, and shift selfies are included.</small></div><button className="outline-button" onClick={print}><Download size={14} /> Print / PDF</button></div>}</section>;
}
