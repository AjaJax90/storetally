import { createClient, type User as SupabaseAuthUser } from "@supabase/supabase-js";
import type { BusinessRole } from "./roleAccess";

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/$/, "");
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const supabase = supabaseConfigured ? createClient(supabaseUrl!, supabaseAnonKey!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" } }) : null;
export type CloudStore = { id: string; name: string; location: string; business_category?: string; store_phone?: string | null; description?: string; currency_code?: string; logo_base64?: string; owner_phone?: string; owner_user_id?: string; role?: BusinessRole };
export type CloudAccount = { authUser: SupabaseAuthUser; profile: { id: string; name: string; gender: "female" | "male" | "nonbinary"; phone?: string }; stores: CloudStore[] };
export type StoreStaff = { id: string; store_id: string; staff_code: string; name: string; phone?: string | null; email?: string | null; auth_user_id?: string | null; active: boolean; deactivated_at?: string | null };
export type StoreRosterMember = StoreStaff & { role: BusinessRole };
export type StaffPermissions = { can_add_inventory: boolean; can_record_sales: boolean; can_view_reports: boolean };
export type NotificationPreferences = { low_stock: boolean; new_staff: boolean; daily_summary: boolean };
export type StorePreferences = { store_id: string; staff_permissions: StaffPermissions; notification_preferences: NotificationPreferences; updated_at: string };
export type StoreHour = { id?: string; store_id: string; day_of_week: number; open_time: string | null; close_time: string | null; is_closed: boolean };
export type StaffInvitation = { code: string; expires_at: string; revoked_at?: string | null; created_at?: string };
export type AttendanceRecord = { id: string; store_id: string; staff_id: string; work_date: string; check_in_at?: string | null; check_out_at?: string | null; status: "present" | "absent" | "late" | "checked_out" | "missing_checkout"; check_in_proof_path?: string | null; check_out_proof_path?: string | null };
export type AttendanceSettings = { store_id: string; opening_time: string; closing_time: string; late_threshold_minutes: number; attendance_method: "shared_device" | "individual_login" | "both"; report_time: string; report_email: boolean; report_whatsapp: boolean };
export type DailyReport = { id: string; store_id: string; report_date: string; generated_at: string; payload: Record<string, unknown>; delivery_status: string };
export type InAppNotification = { id: string; store_id: string; user_id: string; title: string; body: string; read_at?: string | null; created_at: string };
export type StaffApplication = { id: string; store_id: string; auth_user_id?: string | null; name: string; phone?: string | null; email: string; status: "pending" | "approved" | "rejected" | "suspended" | "deactivated"; reviewed_at?: string | null; reviewed_by?: string | null; created_at: string };
function requireClient() { if (!supabase) throw new Error("Supabase is not configured for this environment."); return supabase; }

export async function loadAccount(authUser?: SupabaseAuthUser): Promise<CloudAccount> {
  const client = requireClient();
  const user = authUser || (await client.auth.getUser()).data.user;
  console.error("StoreTally STEP", "loadAccount:start", { userId: user?.id || null });
  if (!user) throw new Error("Your session has expired. Please log in again.");
  let { data: profile, error: profileError } = await client.from("profiles").select("id,name,gender,phone").eq("id", user.id).maybeSingle();
  console.error("StoreTally STEP", "loadAccount:profiles", { userId: user.id, hasProfile: Boolean(profile), error: profileError || null });
  if (!profile && !profileError) {
    const metadata = user.user_metadata || {};
    const email = user.email || "";
    const result = await client.from("profiles").insert({ id: user.id, email, name: metadata.name || email.split("@")[0] || "Store owner", gender: metadata.gender || "nonbinary", phone: metadata.phone || null }).select("id,name,gender,phone").single();
    profile = result.data;
    profileError = result.error;
    console.error("StoreTally STEP", "loadAccount:profileInsert", { userId: user.id, hasProfile: Boolean(profile), error: profileError || null });
  }
  const { data: memberships, error: membershipError } = await client.from("store_members").select("store_id,role").eq("user_id", user.id);
  console.error("StoreTally STEP", "loadAccount:store_members", { userId: user.id, count: memberships?.length || 0, error: membershipError || null });
  if (profileError) throw profileError;
  if (membershipError) throw membershipError;
  const ids = (memberships || []).map((membership) => membership.store_id);
  const { data: stores, error: storeError } = ids.length ? await client.from("stores").select("id,name,location,business_category,store_phone,description,currency_code,logo_base64,owner_phone,owner_user_id").in("id", ids) : { data: [], error: null };
  console.error("StoreTally STEP", "loadAccount:stores", { userId: user.id, requestedIds: ids, count: stores?.length || 0, error: storeError || null });
  if (storeError) throw storeError;
  const account = { authUser: user, profile: (profile || { id: user.id, name: user.email?.split("@")[0] || "Store owner", gender: "nonbinary" }) as CloudAccount["profile"], stores: (stores || []).map((store) => ({ ...store, role: memberships?.find((membership) => membership.store_id === store.id)?.role || "staff" })) as CloudStore[] };
  console.error("StoreTally STEP", "loadAccount:return", { userId: user.id, profileId: account.profile?.id || null, storeIds: account.stores.map((store) => store?.id || null) });
  return account;
}
export async function signInAndLoad(email: string, password: string) { console.error("StoreTally STEP", "signInAndLoad:start", { email }); const { data, error } = await requireClient().auth.signInWithPassword({ email, password }); console.error("StoreTally STEP", "signInAndLoad:response", { userId: data.user?.id || null, error: error || null }); if (error) throw error; const account = await loadAccount(data.user); console.error("StoreTally STEP", "signInAndLoad:return", { userId: account.authUser.id, storeCount: account.stores.length }); return account; }
export async function signUpAccount(input: { email: string; password: string; name: string; phone: string }) {
  const client = requireClient();
  const { data, error } = await client.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: { name: input.name, phone: input.phone, gender: "nonbinary" },
      emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/auth/callback`,
    },
  });
  if (error) throw error;
  if (!data.user) throw new Error("Owner account registration did not return a user.");
  if (!data.session) return { needsEmailConfirmation: true as const };

  const { error: profileError } = await client.from("profiles").upsert({
    id: data.user.id,
    email: input.email.trim(),
    name: input.name.trim(),
    phone: input.phone.trim(),
    gender: "nonbinary",
  }, { onConflict: "id" });
  if (profileError) throw profileError;
  return { needsEmailConfirmation: false as const, account: await loadAccount(data.user) };
}
export async function createBusinessForUser(input: { name: string; category: string; phone: string; location: string; logoBase64?: string }) {
  const { data, error } = await requireClient().rpc("create_owner_business", {
    p_name: input.name.trim(),
    p_category: input.category,
    p_phone: input.phone.trim(),
    p_address: input.location.trim(),
    p_logo_base64: input.logoBase64 || null,
  });
  if (error) throw error;
  const created = Array.isArray(data) ? data[0] : data;
  if (!created?.id) throw new Error("Business registration did not return a business.");
  return { ...created, role: "owner" as const } as CloudStore;
}
export async function signOut() { if (supabase) await supabase.auth.signOut(); }
async function signedProofUrl(storeId: string, value: string) {
  const client = requireClient();
  let path: string | undefined;
  if (value.startsWith(`${storeId}/`)) {
    path = value;
  } else if (value.startsWith("http")) {
    const url = new URL(value);
    const match = url.pathname.match(/\/storage\/v1\/object\/(?:public|sign)\/storetally-proofs\/(.+)$/);
    if (match) path = decodeURIComponent(match[1]);
  }
  if (!path) return value;
  const { data, error } = await client.storage.from("storetally-proofs").createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}
export async function resolveProofUrls<T>(value: T, storeId: string): Promise<T> {
  const visit = async (item: unknown, key = ""): Promise<unknown> => {
    if (typeof item === "string" && /photo|image|proof|selfie/i.test(key)) return signedProofUrl(storeId, item);
    if (Array.isArray(item)) return Promise.all(item.map((child) => visit(child, key)));
    if (item && typeof item === "object") {
      const entries = await Promise.all(Object.entries(item).map(async ([childKey, child]) => [childKey, await visit(child, childKey)] as const));
      return Object.fromEntries(entries);
    }
    return item;
  };
  return await visit(value) as T;
}
export async function loadCloudRows<T>(table: string, storeId: string, options: { resolveProofs?: boolean } = {}): Promise<T[]> {
  const { data, error } = await requireClient().from(table).select("id,data").eq("store_id", storeId);
  if (error) throw error;
  return Promise.all((data || []).map(async (row) => {
    const value = { ...(row.data as T), id: row.id };
    return options.resolveProofs === false ? value : resolveProofUrls(value, storeId);
  }));
}
export async function upsertCloudRows<T extends { id: string }>(table: string, storeId: string, rows: T[]) { if (!rows.length) return; const { error } = await requireClient().from(table).upsert(rows.map((row) => ({ store_id: storeId, id: row.id, data: row })), { onConflict: "store_id,id" }); if (error) throw error; }
export async function recordSmartSale(input: {
  storeId: string;
  staffId: string;
  saleId: string;
  payment: "Cash" | "Transfer" | "POS" | "Debt";
  inventoryId?: string;
  newInventory?: Record<string, unknown>;
}) {
  const { data, error } = await requireClient().rpc("record_staff_sale", {
    p_store_id: input.storeId,
    p_staff_id: input.staffId,
    p_sale_id: input.saleId,
    p_payment: input.payment,
    p_inventory_id: input.inventoryId || null,
    p_new_inventory: input.newInventory || null,
  });
  if (error) throw error;
  if (!data || typeof data !== "object") throw new Error("Sale was saved without returning the updated stock.");
  const result = data as Record<string, unknown>;
  const saleAmount = Number(result.sale_amount);
  const stockLeft = Number(result.stock_left);
  if (typeof result.item_name !== "string" || !Number.isFinite(saleAmount) || !Number.isInteger(stockLeft) || stockLeft < 0) {
    throw new Error("Sale was saved without valid item and stock details.");
  }
  return { itemName: result.item_name, saleAmount, stockLeft };
}
export async function updateStore(storeId: string, patch: Partial<CloudStore>) { const { error } = await requireClient().from("stores").update(patch).eq("id", storeId); if (error) throw error; }
export async function uploadProof(
  storeId: string,
  file: File,
  resource: "inventory" | "attendance" | "inquiries" | "visual_checks" | "misc" = "misc",
) {
  const client = requireClient();
  const { data, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!data.user) throw new Error("Sign in before uploading a business photo.");
  const path = `${storeId}/${data.user.id}/${resource}/${crypto.randomUUID()}.jpg`;
  const { error } = await client.storage.from("storetally-proofs").upload(path, file, { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  return signedProofUrl(storeId, path);
}
export async function migrateLegacyRows<T extends { id: string }>(table: string, storeId: string, legacyKey: string) { try { const raw = localStorage.getItem(legacyKey); if (!raw) return false; const rows = JSON.parse(raw) as T[]; if (!Array.isArray(rows) || !rows.length) return false; await upsertCloudRows(table, storeId, rows); return true; } catch (error) { console.warn("Legacy StoreTally migration skipped", table, error); return false; } }

export async function listStaff(storeId: string) {
  const client = requireClient();
  const [staffResult, membersResult] = await Promise.all([
    client.from("store_staff").select("*").eq("store_id", storeId).order("created_at"),
    client.from("store_members").select("user_id,role").eq("store_id", storeId),
  ]);
  if (staffResult.error) throw staffResult.error;
  if (membersResult.error) throw membersResult.error;
  const roles = new Map((membersResult.data || []).map((member) => [member.user_id, member.role as BusinessRole]));
  return (staffResult.data || []).map((member) => ({
    ...member,
    role: member.auth_user_id ? roles.get(member.auth_user_id) || "staff" : "staff",
  })) as StoreRosterMember[];
}
export async function saveStaff(staff: Pick<StoreStaff, "store_id" | "name" | "phone" | "email"> & { staff_code?: string }) { const client = requireClient(); const code = staff.staff_code || `ST-${Math.random().toString(36).slice(2, 7).toUpperCase()}`; const { data, error } = await client.from("store_staff").insert({ ...staff, staff_code: code }).select("*").single(); if (error) throw error; return data as StoreStaff; }
export async function setStaffActive(id: string, active: boolean) { const { data, error } = await requireClient().from("store_staff").update({ active, deactivated_at: active ? null : new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id).select("*").single(); if (error) throw error; return data as StoreStaff; }
export async function listAttendanceRecords(storeId: string, fromDate?: string) { let query = requireClient().from("attendance_records").select("*").eq("store_id", storeId).order("work_date", { ascending: false }); if (fromDate) query = query.gte("work_date", fromDate); const { data, error } = await query; if (error) throw error; return resolveProofUrls((data || []) as AttendanceRecord[], storeId); }
export async function upsertAttendanceRecord(record: { store_id: string; staff_id: string; work_date: string; check_in_at?: string | null; check_out_at?: string | null; status: AttendanceRecord["status"]; check_in_proof_path?: string | null; check_out_proof_path?: string | null }) { const { data, error } = await requireClient().from("attendance_records").upsert(record, { onConflict: "store_id,staff_id,work_date" }).select("*").single(); if (error) throw error; return data as AttendanceRecord; }
export async function getAttendanceSettings(storeId: string) { const { data, error } = await requireClient().from("store_attendance_settings").select("*").eq("store_id", storeId).maybeSingle(); if (error) throw error; return data as AttendanceSettings | null; }
export async function saveAttendanceSettings(settings: AttendanceSettings) { const { data, error } = await requireClient().from("store_attendance_settings").upsert(settings, { onConflict: "store_id" }).select("*").single(); if (error) throw error; return data as AttendanceSettings; }
export async function getDailyReport(storeId: string, date: string) { const { data, error } = await requireClient().from("daily_business_reports").select("*").eq("store_id", storeId).eq("report_date", date).maybeSingle(); if (error) throw error; return data as DailyReport | null; }
export async function saveDailyReport(report: { store_id: string; report_date: string; payload: Record<string, unknown> }) { const { data, error } = await requireClient().from("daily_business_reports").upsert(report, { onConflict: "store_id,report_date" }).select("*").single(); if (error) throw error; return data as DailyReport; }
export async function listNotifications(storeId: string, userId: string) { const { data, error } = await requireClient().from("in_app_notifications").select("*").eq("store_id", storeId).eq("user_id", userId).order("created_at", { ascending: false }).limit(20); if (error) throw error; return (data || []) as InAppNotification[]; }
export async function createNotification(notification: Pick<InAppNotification, "store_id" | "user_id" | "title" | "body">) { const { data, error } = await requireClient().from("in_app_notifications").insert(notification).select("*").single(); if (error) throw error; return data as InAppNotification; }
export async function markNotificationRead(id: string) { const { data, error } = await requireClient().from("in_app_notifications").update({ read_at: new Date().toISOString() }).eq("id", id).select("*").single(); if (error) throw error; return data as InAppNotification; }
export async function findStoreByJoinCode(joinCode: string) {
  const { data, error } = await requireClient().rpc("lookup_store_by_invitation_code", { p_code: joinCode.trim().toUpperCase() });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result) return { status: "invalid" as const };
  if (result.code_status === "expired") return { status: "expired" as const };
  if (result.code_status !== "valid" || !result.store_id) return { status: "invalid" as const };
  return {
    status: "valid" as const,
    store: { id: result.store_id, name: result.store_name, location: result.store_location },
  };
}
export async function createStaffApplication(application: Omit<StaffApplication, "id" | "store_id" | "status" | "reviewed_at" | "reviewed_by" | "created_at"> & { store_id?: string; code?: string }) {
  const client = requireClient();
  if (application.code) {
    const { data, error } = await client.rpc("submit_staff_application", {
      p_code: application.code.trim().toUpperCase(),
      p_name: application.name,
      p_email: application.email,
      p_phone: application.phone || null,
    });
    if (error) throw error;
    const submitted = Array.isArray(data) ? data[0] : data;
    if (!submitted) throw new Error("The staff application could not be submitted.");
    return submitted as StaffApplication;
  }
  if (!application.store_id) throw new Error("The staff application is missing its store.");
  const { data, error } = await client.from("staff_applications").insert({
    store_id: application.store_id,
    auth_user_id: application.auth_user_id,
    name: application.name,
    phone: application.phone || null,
    email: application.email,
    status: "pending",
  }).select("*").single();
  if (error) throw error;
  return data as StaffApplication;
}
export async function listStaffApplications(storeId: string) { const { data, error } = await requireClient().from("staff_applications").select("*").eq("store_id", storeId).order("created_at", { ascending: false }); if (error) throw error; return (data || []) as StaffApplication[]; }
export async function getStaffApplicationForUser(authUserId: string) { const { data, error } = await requireClient().from("staff_applications").select("*").eq("auth_user_id", authUserId).order("created_at", { ascending: false }).limit(1).maybeSingle(); if (error) throw error; return data as StaffApplication | null; }
export async function getLatestStaffInvitation(storeId: string) {
  const { data, error } = await requireClient().from("store_invitation_codes").select("code,expires_at,revoked_at,created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data as StaffInvitation | null;
}
export async function generateStaffInvitation(storeId: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  const code = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  const { data, error } = await requireClient().rpc("rotate_store_invitation_code", { p_store_id: storeId, p_code: code });
  if (error) throw error;
  const invitation = Array.isArray(data) ? data[0] : data;
  if (!invitation?.code || !invitation?.expires_at) throw new Error("The invitation code could not be generated.");
  return invitation as StaffInvitation;
}
export async function loadStorePreferences(storeId: string) {
  const defaults: Omit<StorePreferences, "store_id" | "updated_at"> = {
    staff_permissions: { can_add_inventory: true, can_record_sales: true, can_view_reports: false },
    notification_preferences: { low_stock: true, new_staff: true, daily_summary: false },
  };
  const { data, error } = await requireClient().from("store_preferences").select("*").eq("store_id", storeId).maybeSingle();
  if (error) throw error;
  return {
    store_id: storeId,
    updated_at: data?.updated_at || "",
    staff_permissions: { ...defaults.staff_permissions, ...(data?.staff_permissions || {}) },
    notification_preferences: { ...defaults.notification_preferences, ...(data?.notification_preferences || {}) },
  } as StorePreferences;
}
export async function loadMemberPermissions(storeId: string, userId: string) {
  const permissions = await loadRolePermissions(storeId, userId);
  return {
    can_add_inventory: permissions.has("inventory.write"),
    can_record_sales: permissions.has("sales.write"),
    can_view_reports: permissions.has("reports.read"),
  } satisfies StaffPermissions;
}

export async function loadRolePermissions(storeId: string, userId: string): Promise<Set<string>> {
  const { data, error } = await requireClient()
    .from("store_member_permissions")
    .select("permission")
    .eq("store_id", storeId)
    .eq("user_id", userId);
  if (error) throw error;
  return new Set((data || []).map((row) => row.permission as string));
}
export async function saveOwnerSettings(storeId: string, settings: {
  store: { name: string; phone: string; address: string; description: string; currency_code: string };
  owner: { name: string; phone: string };
  weekly_hours: Array<{ day_of_week: number; open_time: string | null; close_time: string | null; is_closed: boolean }>;
  staff_permissions: StaffPermissions;
  notification_preferences: NotificationPreferences;
}) {
  const { error } = await requireClient().rpc("save_owner_settings", { p_store_id: storeId, p_settings: settings });
  if (error) throw error;
}
export async function reviewStaffApplication(application: StaffApplication, status: "approved" | "rejected") {
  const { data, error } = await requireClient().rpc("review_staff_application", { p_application_id: application.id, p_status: status });
  if (error) throw error;
  const reviewed = Array.isArray(data) ? data[0] : data;
  if (!reviewed) throw new Error("The staff application review returned no result.");
  return reviewed as StaffApplication;
}
