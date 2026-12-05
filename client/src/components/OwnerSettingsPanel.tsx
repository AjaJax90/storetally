import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  loadStorePreferences,
  saveOwnerSettings,
  supabase,
  type CloudStore,
  type NotificationPreferences,
  type StaffPermissions,
  type StoreHour,
} from "@/lib/supabase";

type DayHours = Omit<StoreHour, "id" | "store_id">;
type Props = {
  store: CloudStore;
  ownerName: string;
  ownerPhone: string;
  onClose: () => void;
  onSaved: (store: CloudStore, ownerName: string, ownerPhone: string) => void;
};

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const defaults: DayHours[] = days.map((_, day_of_week) => ({
  day_of_week,
  open_time: "09:00",
  close_time: "18:00",
  is_closed: day_of_week === 0,
}));
const defaultPermissions: StaffPermissions = {
  can_add_inventory: true,
  can_record_sales: true,
  can_view_reports: false,
};
const defaultNotifications: NotificationPreferences = {
  low_stock: true,
  new_staff: true,
  daily_summary: false,
};

export default function OwnerSettingsPanel({ store, ownerName, ownerPhone, onClose, onSaved }: Props) {
  const [name, setName] = useState(store.name);
  const [storePhone, setStorePhone] = useState(store.store_phone || "");
  const [address, setAddress] = useState(store.location || "");
  const [description, setDescription] = useState(store.description || "");
  const [currencyCode, setCurrencyCode] = useState(store.currency_code || "NGN");
  const [profileName, setProfileName] = useState(ownerName);
  const [profilePhone, setProfilePhone] = useState(ownerPhone || store.owner_phone || "");
  const [weeklyHours, setWeeklyHours] = useState(defaults);
  const [staffPermissions, setStaffPermissions] = useState(defaultPermissions);
  const [notificationPreferences, setNotificationPreferences] = useState(defaultNotifications);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (supabase) {
          const [hoursResult, preferences] = await Promise.all([
            supabase.from("store_hours").select("day_of_week,open_time,close_time,is_closed").eq("store_id", store.id).is("special_date", null),
            loadStorePreferences(store.id),
          ]);
          if (hoursResult.error) throw hoursResult.error;
          if (!active) return;
          const existing = new Map((hoursResult.data || []).map((row) => [row.day_of_week, row]));
          setWeeklyHours(defaults.map((fallback) => {
            const row = existing.get(fallback.day_of_week);
            return row ? {
              day_of_week: fallback.day_of_week,
              open_time: row.open_time || "",
              close_time: row.close_time || "",
              is_closed: row.is_closed,
            } : fallback;
          }));
          setStaffPermissions(preferences.staff_permissions);
          setNotificationPreferences(preferences.notification_preferences);
        } else {
          const saved = JSON.parse(localStorage.getItem(`storetally-${store.id}-settings`) || "null") as {
            weekly_hours?: DayHours[];
            staff_permissions?: StaffPermissions;
            notification_preferences?: NotificationPreferences;
          } | null;
          if (saved && active) {
            setWeeklyHours(saved.weekly_hours || defaults);
            setStaffPermissions({ ...defaultPermissions, ...saved.staff_permissions });
            setNotificationPreferences({ ...defaultNotifications, ...saved.notification_preferences });
          }
        }
      } catch (error) {
        toast.error("Could not load owner settings", { description: error instanceof Error ? error.message : "Try again." });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [store.id]);

  const updateHours = (day: number, patch: Partial<DayHours>) => {
    setWeeklyHours((rows) => rows.map((row) => row.day_of_week === day ? { ...row, ...patch } : row));
  };

  const save = async () => {
    if (!name.trim()) return toast.error("Store name is required");
    if (!profileName.trim()) return toast.error("Owner name is required");
    if (weeklyHours.some((row) => !row.is_closed && (!row.open_time || !row.close_time))) {
      return toast.error("Add opening and closing times or mark the day closed.");
    }
    setSaving(true);
    try {
      const settings = {
        store: {
          name: name.trim(),
          phone: storePhone.trim(),
          address: address.trim(),
          description: description.trim(),
          currency_code: currencyCode,
        },
        owner: { name: profileName.trim(), phone: profilePhone.trim() },
        weekly_hours: weeklyHours.map((row) => ({
          ...row,
          open_time: row.is_closed ? null : row.open_time,
          close_time: row.is_closed ? null : row.close_time,
        })),
        staff_permissions: staffPermissions,
        notification_preferences: notificationPreferences,
      };
      if (supabase) {
        await saveOwnerSettings(store.id, settings);
      } else {
        localStorage.setItem(`storetally-${store.id}-settings`, JSON.stringify(settings));
        const session = JSON.parse(localStorage.getItem("storetally_current_session") || "null");
        if (session?.store) {
          localStorage.setItem("storetally_current_session", JSON.stringify({
            ...session,
            store: { ...session.store, name: settings.store.name, location: settings.store.address, store_phone: settings.store.phone, owner_phone: settings.owner.phone, description: settings.store.description, currency_code: settings.store.currency_code },
            user: { ...session.user, name: settings.owner.name },
          }));
        }
      }
      onSaved({
        ...store,
        name: settings.store.name,
        location: settings.store.address,
        store_phone: settings.store.phone,
        owner_phone: settings.owner.phone,
        description: settings.store.description,
        currency_code: settings.store.currency_code,
      }, settings.owner.name, settings.owner.phone);
      toast.success("Settings saved");
      onClose();
    } catch (error) {
      toast.error("Could not save settings", { description: error instanceof Error ? error.message : "Try again." });
    } finally {
      setSaving(false);
    }
  };

  return <div className="modal-layer" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <button type="button" className="sheet-backdrop" aria-label="Close settings" onClick={onClose} />
    <section className="settings-sheet" role="dialog" aria-modal="true" aria-labelledby="owner-settings-title" style={{ maxHeight: "88vh", overflowY: "auto" }}>
      <div className="sheet-header"><div><p className="eyebrow">OWNER SETTINGS</p><h2 id="owner-settings-title">Business settings</h2></div><button type="button" className="icon-button" aria-label="Close settings" onClick={onClose}>×</button></div>
      {loading ? <p className="muted">Loading saved settings…</p> : <>
        <section className="panel"><div className="panel-head"><h3>Store profile</h3></div>
          <label className="auth-label">Store name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="auth-label">Store phone<input type="tel" value={storePhone} onChange={(event) => setStorePhone(event.target.value)} /></label>
          <label className="auth-label">Store address<input value={address} onChange={(event) => setAddress(event.target.value)} /></label>
          <label className="auth-label">Store description<textarea value={description} onChange={(event) => setDescription(event.target.value)} /></label>
          <label className="auth-label">Currency<select value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value)}><option value="NGN">Nigerian Naira (NGN)</option><option value="USD">US Dollar (USD)</option><option value="GBP">British Pound (GBP)</option><option value="EUR">Euro (EUR)</option><option value="GHS">Ghanaian Cedi (GHS)</option><option value="KES">Kenyan Shilling (KES)</option></select></label>
        </section>
        <section className="panel"><div className="panel-head"><h3>Owner profile</h3></div>
          <label className="auth-label">Owner name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label>
          <label className="auth-label">Owner contact<input type="tel" value={profilePhone} onChange={(event) => setProfilePhone(event.target.value)} /></label>
        </section>
        <section className="panel"><div className="panel-head"><h3>Store hours</h3></div>
          {weeklyHours.map((row) => <div className="form-grid" key={row.day_of_week}>
            <strong>{days[row.day_of_week]}</strong>
            <label><span>Open</span><input type="time" value={row.open_time || ""} disabled={row.is_closed} onChange={(event) => updateHours(row.day_of_week, { open_time: event.target.value })} /></label>
            <label><span>Close</span><input type="time" value={row.close_time || ""} disabled={row.is_closed} onChange={(event) => updateHours(row.day_of_week, { close_time: event.target.value })} /></label>
            <label className="settings-checkbox"><input type="checkbox" checked={row.is_closed} onChange={(event) => updateHours(row.day_of_week, { is_closed: event.target.checked })} /> Closed</label>
          </div>)}
        </section>
        <section className="panel"><div className="panel-head"><h3>Staff permissions</h3></div>
          <label className="settings-checkbox"><input type="checkbox" checked={staffPermissions.can_add_inventory} onChange={(event) => setStaffPermissions((current) => ({ ...current, can_add_inventory: event.target.checked }))} /> Staff can add inventory</label>
          <label className="settings-checkbox"><input type="checkbox" checked={staffPermissions.can_record_sales} onChange={(event) => setStaffPermissions((current) => ({ ...current, can_record_sales: event.target.checked }))} /> Staff can record sales</label>
          <label className="settings-checkbox"><input type="checkbox" checked={staffPermissions.can_view_reports} onChange={(event) => setStaffPermissions((current) => ({ ...current, can_view_reports: event.target.checked }))} /> Staff can see reports</label>
        </section>
        <section className="panel"><div className="panel-head"><h3>Notifications</h3></div>
          <label className="settings-checkbox"><input type="checkbox" checked={notificationPreferences.low_stock} onChange={(event) => setNotificationPreferences((current) => ({ ...current, low_stock: event.target.checked }))} /> Low-stock alerts</label>
          <label className="settings-checkbox"><input type="checkbox" checked={notificationPreferences.new_staff} onChange={(event) => setNotificationPreferences((current) => ({ ...current, new_staff: event.target.checked }))} /> New staff applications</label>
          <label className="settings-checkbox"><input type="checkbox" checked={notificationPreferences.daily_summary} onChange={(event) => setNotificationPreferences((current) => ({ ...current, daily_summary: event.target.checked }))} /> Daily summary</label>
        </section>
        <button type="button" className="primary-button full-button" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save settings"}</button>
      </>}
    </section>
  </div>;
}
