import { createClient, type User as SupabaseAuthUser } from "@supabase/supabase-js";

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/$/, "");
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const supabase = supabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
    })
  : null;

export type CloudStore = {
  id: string;
  name: string;
  location: string;
  logo_base64?: string;
  owner_phone?: string;
  owner_user_id?: string;
  role?: "owner" | "staff";
};

export type CloudAccount = {
  authUser: SupabaseAuthUser;
  profile: { id: string; name: string; gender: "female" | "male" | "nonbinary"; phone?: string };
  stores: CloudStore[];
};

function requireClient() {
  if (!supabase) throw new Error("Supabase is not configured for this environment.");
  return supabase;
}

export async function loadAccount(authUser?: SupabaseAuthUser): Promise<CloudAccount> {
  const client = requireClient();
  const user = authUser || (await client.auth.getUser()).data.user;
  if (!user) throw new Error("Your session has expired. Please log in again.");

  let { data: profile, error: profileError } = await client.from("profiles").select("id,name,gender,phone").eq("id", user.id).maybeSingle();
  if (!profile && !profileError) {
    const metadata = user.user_metadata || {};
    const email = user.email || "";
    const { data: createdProfile, error: createProfileError } = await client.from("profiles").insert({
      id: user.id,
      email,
      name: metadata.name || email.split("@")[0] || "Store owner",
      gender: metadata.gender || "nonbinary",
      phone: metadata.phone || null,
    }).select("id,name,gender,phone").single();
    profile = createdProfile;
    profileError = createProfileError;
  }
  const { data: memberships, error: membershipError } = await client.from("store_members").select("store_id,role").eq("user_id", user.id);
  /*
   * A newly confirmed account is allowed to have a profile but no business
   * yet. The create-store route owns that next step, so do not block login.
   */
  if (profileError) throw profileError;
  if (membershipError) throw membershipError;
  const ids = (memberships || []).map((membership) => membership.store_id);
  const { data: stores, error: storeError } = ids.length
    ? await client.from("stores").select("id,name,location,logo_base64,owner_phone,owner_user_id").in("id", ids)
    : { data: [], error: null };
  if (storeError) throw storeError;

  return {
    authUser: user,
    profile: (profile || { id: user.id, name: user.email?.split("@")[0] || "Store owner", gender: "nonbinary" }) as CloudAccount["profile"],
    stores: (stores || []).map((store) => ({
      ...store,
      role: memberships?.find((membership) => membership.store_id === store.id)?.role || "staff",
    })) as CloudStore[],
  };
}

export async function signInAndLoad(email: string, password: string) {
  const client = requireClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return loadAccount(data.user);
}

export async function signUpAccount(input: { email: string; password: string; name: string; gender: CloudAccount["profile"]["gender"]; phone: string; storeName: string; location: string; logoBase64?: string; ownerPhone?: string }) {
  const client = requireClient();
  const { data, error } = await client.auth.signUp({
    email: input.email,
    password: input.password,
    options: { data: { name: input.name, gender: input.gender, phone: input.phone }, emailRedirectTo: `${window.location.origin}/auth/callback` },
  });
  if (error) throw error;
  if (!data.user || !data.session) return { needsEmailConfirmation: true as const };
  const account = await finishAccountSetup(data.user, input);
  return { needsEmailConfirmation: false as const, account };
}

export async function finishAccountSetup(authUser: SupabaseAuthUser, input: { email?: string; name: string; gender: CloudAccount["profile"]["gender"]; phone: string; storeName: string; location: string; logoBase64?: string; ownerPhone?: string }) {
  const client = requireClient();
  const { error: profileError } = await client.from("profiles").upsert({ id: authUser.id, name: input.name, gender: input.gender, phone: input.phone }, { onConflict: "id" });
  if (profileError) throw profileError;
  const storeId = crypto.randomUUID();
  const { error: storeError } = await client.from("stores").insert({ id: storeId, name: input.storeName, location: input.location, logo_base64: input.logoBase64 || null, owner_phone: input.ownerPhone || input.phone, owner_user_id: authUser.id });
  if (storeError) throw storeError;
  const { error: memberError } = await client.from("store_members").insert({ store_id: storeId, user_id: authUser.id, role: "owner" });
  if (memberError) throw memberError;
  return loadAccount(authUser);
}

export async function createBusinessForUser(userId: string, input: { name: string; location: string; ownerPhone?: string; logoBase64?: string }) {
  const client = requireClient();
  const storeId = crypto.randomUUID();
  const { error: storeError } = await client.from("stores").insert({ id: storeId, name: input.name, location: input.location, logo_base64: input.logoBase64 || null, owner_phone: input.ownerPhone || null, owner_user_id: userId });
  if (storeError) throw storeError;
  const { error: memberError } = await client.from("store_members").insert({ store_id: storeId, user_id: userId, role: "owner" });
  if (memberError) throw memberError;
  return { id: storeId, name: input.name, location: input.location, logo_base64: input.logoBase64, owner_phone: input.ownerPhone, owner_user_id: userId, role: "owner" as const };
}

export async function signOut() {
  if (supabase) await supabase.auth.signOut();
}

export async function loadCloudRows<T>(table: string, storeId: string): Promise<T[]> {
  const client = requireClient();
  const { data, error } = await client.from(table).select("id,data").eq("store_id", storeId);
  if (error) throw error;
  return (data || []).map((row) => ({ ...(row.data as T), id: row.id }));
}

export async function upsertCloudRows<T extends { id: string }>(table: string, storeId: string, rows: T[]) {
  const client = requireClient();
  if (!rows.length) return;
  const payload = rows.map((row) => ({ store_id: storeId, id: row.id, data: row }));
  const { error } = await client.from(table).upsert(payload, { onConflict: "store_id,id" });
  if (error) throw error;
}

export async function updateStore(storeId: string, patch: Partial<CloudStore>) {
  const client = requireClient();
  const { error } = await client.from("stores").update(patch).eq("id", storeId);
  if (error) throw error;
}

export async function uploadProof(storeId: string, file: File) {
  const client = requireClient();
  const path = `${storeId}/${crypto.randomUUID()}.jpg`;
  const { error } = await client.storage.from("storetally-proofs").upload(path, file, { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  const { data } = client.storage.from("storetally-proofs").getPublicUrl(path);
  return data.publicUrl;
}

export async function migrateLegacyRows<T extends { id: string }>(table: string, storeId: string, legacyKey: string) {
  try {
    const raw = localStorage.getItem(legacyKey);
    if (!raw) return false;
    const rows = JSON.parse(raw) as T[];
    if (!Array.isArray(rows) || !rows.length) return false;
    await upsertCloudRows(table, storeId, rows);
    return true;
  } catch (error) {
    console.warn("Legacy StoreTally migration skipped", table, error);
    return false;
  }
}
