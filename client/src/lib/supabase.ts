import { createClient, type User as SupabaseAuthUser } from "@supabase/supabase-js";
import type { BusinessRole } from "./roleAccess";
import { mapSupabaseDataRow } from "./supabaseRows";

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
export type StaffStatusLog = { id: string; store_id: string; staff_id: string; status: "on_duty" | "on_break" | "off_duty" | "absent"; cash_handled?: number | null; proof_path?: string | null; created_at: string };
export type AttendanceSettings = { store_id: string; opening_time: string; closing_time: string; late_threshold_minutes: number; attendance_method: "shared_device" | "individual_login" | "both"; report_time: string; report_email: boolean; report_whatsapp: boolean };
export type DailyReport = { id: string; store_id: string; report_date: string; generated_at: string; payload: Record<string, unknown>; delivery_status: string };
export type EodReconciliation = { id: string; date: string; variance: number; notes?: string | null };
export type InAppNotification = { id: string; store_id: string; user_id: string; title: string; body: string; read_at?: string | null; created_at: string };
export type StaffApplication = { id: string; store_id: string; auth_user_id?: string | null; name: string; phone?: string | null; email: string; status: "pending" | "approved" | "rejected" | "suspended" | "deactivated"; reviewed_at?: string | null; reviewed_by?: string | null; created_at: string };
function requireClient() { if (!supabase) throw new Error("Supabase is not configured for this environment."); return supabase; }

export function getSupabaseErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error !== "object" || error === null) return "Unknown error.";
  const value = error as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
  return [
    value.message,
    value.details,
    value.hint,
    typeof value.code === "string" ? `code=${value.code}` : undefined,
  ].filter((part): part is string => typeof part === "string" && part.length > 0).join(" | ") || "Unknown error.";
}

export async function loadAccount(authUser?: SupabaseAuthUser): Promise<CloudAccount> {
  const client = requireClient();
  const user = authUser || (await client.auth.getUser()).data.user;
  console.error("StoreTally STEP", "loadAccount:start", { userId: user?.id || null });
  if (!user) throw new Error("Your session has expired. Please log in again.");
  let { data: profile, error: profileError } = await client.from("profiles").select("id,email,full_name").eq("id", user.id).maybeSingle();
  console.error("StoreTally STEP", "loadAccount:profiles", { userId: user.id, hasProfile: Boolean(profile), error: profileError || null });
  if (!profile && !profileError) {
    const metadata = user.user_metadata || {};
    const email = user.email || "";
    const result = await client.from("profiles").insert({ id: user.id, email, full_name: metadata.name || email.split("@")[0] || "Store owner" }).select("id,email,full_name").single();
    profile = result.data;
    profileError = result.error;
    console.error("StoreTally STEP", "loadAccount:profileInsert", { userId: user.id, hasProfile: Boolean(profile), error: profileError || null });
  }
  const { data: memberships, error: membershipError } = await client.from("store_members").select("store_id,role,status").eq("user_id", user.id);
  console.error("StoreTally STEP", "loadAccount:store_members", { userId: user.id, count: memberships?.length || 0, error: membershipError || null });
  if (profileError) throw profileError;
  if (membershipError) throw membershipError;
  const activeMemberships = (memberships || []).filter((membership) => !membership.status || ["active", "approved"].includes(membership.status));
  const ids = activeMemberships.map((membership) => membership.store_id);
  const { data: stores, error: storeError } = ids.length ? await client.from("stores").select("id,owner_user_id,business_name,shop_name,location,phone,business_category,description,currency_code,logo_base64,owner_phone").in("id", ids) : { data: [], error: null };
  console.error("StoreTally STEP", "loadAccount:stores", { userId: user.id, requestedIds: ids, count: stores?.length || 0, error: storeError || null });
  if (storeError) throw storeError;
  const account: CloudAccount = {
    authUser: user,
    profile: {
      id: user.id,
      name: profile?.full_name || user.user_metadata?.name || user.email?.split("@")[0] || "Store owner",
      gender: "nonbinary",
      phone: typeof user.user_metadata?.phone === "string" ? user.user_metadata.phone : undefined,
    },
    stores: (stores || []).map((store) => ({
      id: store.id,
      name: store.business_name || store.shop_name || "Unnamed store",
      location: store.location || "",
      business_category: store.business_category || undefined,
      store_phone: store.phone || null,
      description: store.description || "",
      currency_code: store.currency_code || "NGN",
      logo_base64: store.logo_base64 || undefined,
      owner_phone: store.owner_phone || store.phone || undefined,
      owner_user_id: store.owner_user_id || undefined,
      role: activeMemberships.find((membership) => membership.store_id === store.id)?.role || "staff",
    })) as CloudStore[],
  };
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
      data: { name: input.name, phone: input.phone, gender: "nonbinary", account_type: "owner" },
      emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/auth/callback`,
    },
  });
  if (error) throw error;
  if (!data.user) throw new Error("Owner account registration did not return a user.");
  if (!data.session) return { needsEmailConfirmation: true as const };

  const { error: profileError } = await client.from("profiles").upsert({
    id: data.user.id,
    email: input.email.trim(),
    full_name: input.name.trim(),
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
  return {
    id: created.id,
    name: created.business_name || created.shop_name || input.name.trim(),
    location: created.location || input.location.trim(),
    business_category: created.business_category || input.category,
    store_phone: created.phone || input.phone.trim(),
    owner_phone: created.owner_phone || created.phone || input.phone.trim(),
    logo_base64: created.logo_base64 || input.logoBase64,
    owner_user_id: created.owner_user_id,
    role: "owner",
  } as CloudStore;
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
  const { data, error } = await requireClient().from(table).select("*").eq("store_id", storeId);
  if (error) throw error;
  return await Promise.all((data || []).map(async (row) => {
    const value = mapSupabaseDataRow(table, row as Record<string, unknown>);
    return options.resolveProofs === false ? value : resolveProofUrls(value, storeId);
  })) as T[];
}
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
async function databaseRowId(table: string, storeId: string, id: string) {
  if (uuidPattern.test(id)) return id;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${table}:${storeId}:${id}`)));
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export async function upsertCloudRows<T extends { id: string }>(table: string, storeId: string, rows: T[]) {
  if (!rows.length) return;
  if (table !== "inventory" && table !== "sales") {
    const { error } = await requireClient()
      .from(table)
      .upsert(rows.map((row) => ({ store_id: storeId, id: row.id, data: row })), { onConflict: "store_id,id" });
    if (error) throw error;
    return;
  }
  const client = requireClient();
  const { data: authData, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) throw new Error("Sign in before saving inventory or sales.");
  const normalized = await Promise.all(rows.map(async (row) => {
    const id = await databaseRowId(table, storeId, row.id);
    if (table === "inventory") {
      const item = row as T & Record<string, unknown>;
      return {
        id,
        store_id: storeId,
        product_name: String(item.name || item.product_name || ""),
        category: typeof item.category === "string" ? item.category : null,
        sku: typeof item.sku === "string" ? item.sku : null,
        quantity: Number(item.quantity || 0),
        purchase_price: Number(item.costPrice ?? item.purchase_price ?? 0),
        selling_price: Number(item.price ?? item.selling_price ?? 0),
        low_stock_threshold: Number(item.low_stock_threshold ?? 3),
        image_url: typeof item.image === "string" ? item.image : typeof item.image_url === "string" ? item.image_url : null,
        data: { ...item, id: row.id },
      };
    }
    const sale = row as T & Record<string, unknown>;
    const inventoryId = typeof sale.inventory_id === "string"
      ? await databaseRowId("inventory", storeId, sale.inventory_id)
      : null;
    const quantity = Number(sale.quantity || 1);
    const total = Number(sale.amount ?? sale.total_amount ?? 0);
    return {
      id,
      store_id: storeId,
      inventory_id: inventoryId,
      product_name: String(sale.item || sale.product_name || ""),
      quantity,
      unit_price: quantity > 0 ? total / quantity : 0,
      total_amount: total,
      sold_by: authData.user.id,
      sale_date: String(sale.date || new Date().toISOString().slice(0, 10)),
      payment_method: typeof sale.payment === "string" ? sale.payment : null,
      data: { ...sale, id: row.id },
    };
  }));
  const { error } = await client.from(table).upsert(normalized, { onConflict: "id" });
  if (error) throw error;
}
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
export async function recordBusinessSale(input: {
  storeId: string;
  saleId: string;
  payment: "Cash" | "Transfer" | "POS" | "Debt";
  inventoryId?: string;
  quantity: number;
  unitPrice?: number;
  newInventory?: Record<string, unknown>;
  customer?: string;
  phone?: string;
}) {
  const { data, error } = await requireClient().rpc("record_business_sale", {
    p_store_id: input.storeId,
    p_sale_id: input.saleId,
    p_payment: input.payment,
    p_inventory_id: input.inventoryId || null,
    p_quantity: input.quantity,
    p_unit_price: input.unitPrice ?? null,
    p_new_inventory: input.newInventory || null,
    p_customer_name: input.customer || null,
    p_customer_phone: input.phone || null,
  });
  if (error) throw error;
  if (!data || typeof data !== "object") throw new Error("Sale was saved without returning the updated stock.");
  const result = data as Record<string, unknown>;
  const saleAmount = Number(result.sale_amount);
  const unitPrice = Number(result.unit_price);
  const stockLeft = Number(result.stock_left);
  if (
    typeof result.item_name !== "string"
    || !Number.isFinite(saleAmount)
    || !Number.isFinite(unitPrice)
    || !Number.isInteger(stockLeft)
    || stockLeft < 0
    || typeof result.inventory_id !== "string"
  ) {
    throw new Error("Sale was saved without valid item and stock details.");
  }
  return {
    itemName: result.item_name,
    saleAmount,
    unitPrice,
    stockLeft,
    inventoryId: result.inventory_id,
  };
}
export async function updateStore(storeId: string, patch: Partial<CloudStore>) {
  const { error } = await requireClient().rpc("update_store_profile", {
    p_store_id: storeId,
    p_patch: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.location !== undefined ? { location: patch.location } : {}),
      ...(patch.store_phone !== undefined ? { phone: patch.store_phone } : {}),
      ...(patch.business_category !== undefined ? { business_category: patch.business_category } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.currency_code !== undefined ? { currency_code: patch.currency_code } : {}),
      ...(patch.logo_base64 !== undefined ? { logo_base64: patch.logo_base64 } : {}),
      ...(patch.owner_phone !== undefined ? { owner_phone: patch.owner_phone } : {}),
    },
  });
  if (error) throw error;
}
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
export async function listStaffStatusLogs(storeId: string) { const { data, error } = await requireClient().from("staff_status_logs").select("*").eq("store_id", storeId).order("created_at", { ascending: false }); if (error) throw error; return resolveProofUrls((data || []) as StaffStatusLog[], storeId); }
export async function listEodReconciliations(storeId: string) { const { data, error } = await requireClient().from("eod_reconciliations").select("id,date,variance,notes").eq("store_id", storeId).order("date", { ascending: false }); if (error) throw error; return (data || []) as EodReconciliation[]; }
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
    return mapStaffApplication(submitted as Record<string, unknown>);
  }
  throw new Error("A valid business invitation code is required to submit a staff application.");
}
function mapStaffApplication(row: Record<string, unknown>): StaffApplication {
  return {
    id: String(row.id),
    store_id: String(row.store_id),
    auth_user_id: typeof row.user_id === "string" ? row.user_id : null,
    name: String(row.applicant_name || ""),
    phone: typeof row.phone === "string" ? row.phone : null,
    email: String(row.email || ""),
    status: row.status as StaffApplication["status"],
    reviewed_at: typeof row.reviewed_at === "string" ? row.reviewed_at : null,
    reviewed_by: typeof row.reviewed_by === "string" ? row.reviewed_by : null,
    created_at: String(row.created_at || ""),
  };
}
export async function listStaffApplications(storeId: string) {
  const { data, error } = await requireClient().from("staff_join_requests").select("*").eq("store_id", storeId).order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => mapStaffApplication(row as Record<string, unknown>));
}
export async function getStaffApplicationForUser(authUserId: string) {
  const { data, error } = await requireClient().from("staff_join_requests").select("*").eq("user_id", authUserId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data ? mapStaffApplication(data as Record<string, unknown>) : null;
}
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
  return mapStaffApplication(reviewed as Record<string, unknown>);
}
