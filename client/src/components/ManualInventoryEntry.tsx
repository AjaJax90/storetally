import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp, PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { compressInventoryPhoto } from "@/lib/inventoryPhoto";
import { supabase, uploadProof, type CloudStore } from "@/lib/supabase";

export type ManualInventoryItem = {
  id: string;
  name: string;
  category: string;
  size: string;
  colour: string;
  price: number;
  costPrice?: number;
  quantity: number;
  image?: string;
  sku: string;
  location: string;
  notes: string;
  added_by: string;
};

type Props = {
  store: CloudStore;
  addedBy: string;
  showCostPrice?: boolean;
  disabled?: boolean;
  onSave: (item: ManualInventoryItem) => Promise<void>;
};

const categories = ["Dress", "Top", "Trousers", "Skirt", "Set", "Jacket", "Accessory", "Other"];
const fileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the selected photo."));
  reader.onerror = () => reject(reader.error || new Error("Could not read the selected photo."));
  reader.readAsDataURL(file);
});

export default function ManualInventoryEntry({ store, addedBy, showCostPrice = false, disabled = false, onSave }: Props) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File>();
  const [previewUrl, setPreviewUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    category: "Dress",
    size: "",
    colour: "",
    price: "",
    costPrice: "",
    quantity: "1",
    sku: "",
    location: "",
    notes: "",
  });

  useEffect(() => {
    if (!photo) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const reset = () => {
    setForm({ name: "", category: "Dress", size: "", colour: "", price: "", costPrice: "", quantity: "1", sku: "", location: "", notes: "" });
    setPhoto(undefined);
  };

  const save = async () => {
    if (disabled || saving) return;
    const price = Number(form.price);
    const quantity = Number(form.quantity);
    const costPrice = form.costPrice === "" ? undefined : Number(form.costPrice);
    if (!form.name.trim()) return toast.error("Item name is required.");
    if (!form.price.trim() || !Number.isFinite(price) || price < 0) return toast.error("Enter a valid selling price.");
    if (!Number.isInteger(quantity) || quantity < 1) return toast.error("Quantity must be a whole number greater than zero.");
    if (costPrice !== undefined && (!Number.isFinite(costPrice) || costPrice < 0)) return toast.error("Enter a valid cost price.");

    setSaving(true);
    try {
      let image: string | undefined;
      if (photo) {
        const prepared = await compressInventoryPhoto(photo);
        image = supabase ? await uploadProof(store.id, prepared, "inventory") : await fileAsDataUrl(prepared);
      }
      await onSave({
        id: crypto.randomUUID(),
        name: form.name.trim(),
        category: form.category,
        size: form.size.trim(),
        colour: form.colour.trim(),
        price,
        costPrice: showCostPrice ? costPrice : undefined,
        quantity,
        image,
        sku: form.sku.trim(),
        location: form.location.trim(),
        notes: form.notes.trim(),
        added_by: addedBy,
      });
      toast.success("Item saved to inventory.");
      reset();
    } catch (error) {
      toast.error("Could not save inventory item.", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));

  return <section className="panel manual-inventory-entry">
    <div className="panel-head"><h2>Individual Snap</h2><span>Manual entry</span></div>
    <p className="muted">Enter item details yourself. Add a photo from your camera or choose a professional image from your device.</p>
    <div className="manual-inventory-photo-actions">
      <input className="hidden-input" ref={cameraInput} type="file" accept="image/*" capture="environment" disabled={disabled || saving} onChange={(event) => { setPhoto(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
      <input className="hidden-input" ref={uploadInput} type="file" accept="image/*" disabled={disabled || saving} onChange={(event) => { setPhoto(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
      <button type="button" className="outline-button" disabled={disabled || saving} onClick={() => cameraInput.current?.click()}><Camera size={15} /> Take photo</button>
      <button type="button" className="outline-button" disabled={disabled || saving} onClick={() => uploadInput.current?.click()}><ImageUp size={15} /> Upload photo</button>
    </div>
    {previewUrl && <img className="photo-preview" src={previewUrl} alt="Inventory item preview" />}
    <div className="form-grid">
      <label><span>Item name</span><input disabled={disabled || saving} value={form.name} onChange={(event) => update("name", event.target.value)} /></label>
      <label><span>Category</span><select disabled={disabled || saving} value={form.category} onChange={(event) => update("category", event.target.value)}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
      <label><span>Size</span><input disabled={disabled || saving} value={form.size} onChange={(event) => update("size", event.target.value)} placeholder="e.g. M, XL, Free Size" /></label>
      <label><span>Colour</span><input disabled={disabled || saving} value={form.colour} onChange={(event) => update("colour", event.target.value)} /></label>
      <label><span>Selling price ({store.currency_code || "NGN"})</span><input disabled={disabled || saving} type="number" min="0" value={form.price} onChange={(event) => update("price", event.target.value)} /></label>
      {showCostPrice && <label><span>Cost price ({store.currency_code || "NGN"})</span><input disabled={disabled || saving} type="number" min="0" value={form.costPrice} onChange={(event) => update("costPrice", event.target.value)} /></label>}
      <label><span>Quantity</span><input disabled={disabled || saving} type="number" min="1" step="1" value={form.quantity} onChange={(event) => update("quantity", event.target.value)} /></label>
      <label><span>SKU / Barcode</span><input disabled={disabled || saving} value={form.sku} onChange={(event) => update("sku", event.target.value)} /></label>
      <label><span>Shelf location</span><input disabled={disabled || saving} value={form.location} onChange={(event) => update("location", event.target.value)} /></label>
      <label className="full"><span>Notes</span><textarea disabled={disabled || saving} value={form.notes} onChange={(event) => update("notes", event.target.value)} /></label>
    </div>
    <div className="button-row">
      <button type="button" className="primary-button" disabled={disabled || saving} onClick={() => void save()}><PackagePlus size={15} /> {saving ? "Saving…" : "Save item"}</button>
      <button type="button" className="outline-button" disabled={disabled || saving} onClick={reset}>Clear form</button>
    </div>
  </section>;
}
