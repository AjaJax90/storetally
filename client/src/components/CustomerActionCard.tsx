import { useRef, useState } from "react";
import { ArrowRight, Camera, Check, Minus, Plus, Search, ShoppingBag, X } from "lucide-react";
import { toast } from "sonner";
import { supabase, supabaseConfigured, uploadProof, type CloudStore } from "@/lib/supabase";

export type CustomerProduct = {
  id: string;
  name: string;
  category?: string;
  size?: string;
  price: number;
  quantity: number;
  image?: string;
};

export type CustomerInquiry = {
  id: string;
  store_id: string;
  item: string;
  what_asked: string;
  customer_name: string;
  phone: string;
  note: string;
  inquiry_photo?: string;
  follow_up_status: string;
  status: "Open" | "Followed Up" | "Sold";
  created_at: string;
  staff: string;
};

export type CustomerSale = {
  id: string;
  date: string;
  item: string;
  inventory_id: string;
  quantity: number;
  amount: number;
  payment: "Cash" | "Transfer" | "POS" | "Debt";
  customer: string;
  phone: string;
  staff: string;
  staff_id?: string;
  category?: string;
};

type Props = {
  onClose: () => void;
  store: CloudStore;
  staffName: string;
  staffId?: string;
  products: CustomerProduct[];
  onSaveInquiry: (inquiry: CustomerInquiry) => Promise<void>;
  onSaveSale: (sale: CustomerSale) => Promise<void>;
  allowSale?: boolean;
};

const today = () => new Date().toISOString().slice(0, 10);
const naira = (value: number, currencyCode = "NGN") => new Intl.NumberFormat("en-NG", { style: "currency", currency: currencyCode, maximumFractionDigits: 0 }).format(Number(value || 0));

export function CustomerActionCard({ onOpen }: { onOpen: () => void }) {
  return <section className="card-b-card">
    <div className="card-b-icon"><ShoppingBag size={21} /></div>
    <div className="card-b-copy">
      <p className="eyebrow">CARD B</p>
      <h2>Inquiry &amp; Record Sale</h2>
      <p>Log customer ask or close sale.</p>
    </div>
    <button type="button" className="primary-button card-b-open" onClick={onOpen}>Open <ArrowRight size={17} /></button>
  </section>;
}

export default function CustomerActionSheet({ onClose, store, staffName, staffId, products, onSaveInquiry, onSaveSale, allowSale = true }: Props) {
  const [saleOpen, setSaleOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [asked, setAsked] = useState("");
  const [followUp, setFollowUp] = useState("Yes — When restocked");
  const [photo, setPhoto] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoUploaded, setPhotoUploaded] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<CustomerProduct>();
  const [quantity, setQuantity] = useState(1);
  const [payment, setPayment] = useState<CustomerSale["payment"]>("Transfer");
  const [saving, setSaving] = useState(false);
  const enquiryFileRef = useRef<HTMLInputElement>(null);
  const productsList = products.filter((item) => item.quantity > 0 && (!query || `${item.name} ${item.category || ""}`.toLowerCase().includes(query.toLowerCase())));

  const uploadInquiryPhoto = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Choose an image from the camera or gallery");
    if (file.size > 12 * 1024 * 1024) return toast.error("Image is too large", { description: "Choose a photo smaller than 12 MB." });
    const localUrl = URL.createObjectURL(file);
    setPhoto(localUrl);
    setPhotoUploaded(!supabaseConfigured);
    setPhotoBusy(true);
    try {
      if (supabase) {
        setPhoto(await uploadProof(store.id, file, "inquiries"));
        setPhotoUploaded(true);
      }
    } catch (error) {
      toast.error("Photo upload failed", { description: error instanceof Error ? error.message : "Check the connection and try again." });
    } finally {
      setPhotoBusy(false);
    }
  };

  const saveInquiry = async () => {
    if (!name.trim() || !phone.trim() || !asked.trim()) return toast.error("Add the customer name, phone, and what they asked");
    if (photo && !photoUploaded) return toast.error("Wait for the inquiry photo to finish uploading");
    setSaving(true);
    try {
      await onSaveInquiry({
        id: crypto.randomUUID(),
        store_id: store.id,
        item: asked.trim(),
        what_asked: asked.trim(),
        customer_name: name.trim(),
        phone: phone.trim(),
        note: asked.trim(),
        inquiry_photo: photo || undefined,
        follow_up_status: followUp,
        status: "Open",
        created_at: new Date().toISOString(),
        staff: staffName,
      });
      toast.success("Inquiry saved");
      setName("");
      setPhone("");
      setAsked("");
      setPhoto("");
      setPhotoUploaded(false);
    } catch (error) {
      toast.error("Could not save inquiry", { description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  const openWhatsApp = () => {
    const digits = phone.replace(/\D/g, "");
    const international = digits.startsWith("234") ? digits : digits.startsWith("0") ? `234${digits.slice(1)}` : digits;
    if (international.length < 10) return toast.error("Enter a valid phone number first");
    const message = asked.trim() ? `Hi ${name.trim() || "there"}, following up about: ${asked.trim()}` : `Hi ${name.trim() || "there"}, thanks for visiting our store.`;
    window.open(`https://wa.me/${international}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  };

  const saveSale = async () => {
    if (!selected || !name.trim() || phone.replace(/\D/g, "").length < 7) return toast.error("Select an item and complete the customer details");
    if (quantity > selected.quantity) return toast.error("Quantity exceeds available stock");
    setSaving(true);
    try {
      await onSaveSale({
        id: crypto.randomUUID(),
        date: today(),
        item: selected.name,
        inventory_id: selected.id,
        quantity,
        amount: selected.price * quantity,
        payment,
        customer: name.trim(),
        phone: phone.trim(),
        staff: staffName,
        staff_id: staffId,
        category: selected.category,
      });
      toast.success("Sale recorded");
      setSelected(undefined);
      setQuantity(1);
      setName("");
      setPhone("");
    } catch (error) {
      toast.error("Could not record sale", { description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  return <div className="modal-layer" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <button type="button" className="sheet-backdrop" aria-label="Close customer actions" onClick={onClose} />
    <section className="action-sheet card-b-action-sheet" role="dialog" aria-modal="true" aria-labelledby="customer-action-title">
      <div className="sheet-handle" />
      <div className="sheet-header action-header">
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button>
        <div><p className="eyebrow">CUSTOMER ACTION</p><h2 id="customer-action-title">Inquiry &amp; Record Sale</h2></div>
        <div className="card-b-avatar">{store.name.slice(0, 2).toUpperCase()}</div>
      </div>
      <div className="action-body">
        <p className="action-purpose">Asked but didn’t buy. Capture the demand gap for Grow.</p>
        <label className="auth-label">Name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Customer name" /></label>
        <label className="auth-label">Phone WhatsApp<div className="phone-field"><span>+234</span><input value={phone} onChange={(event) => setPhone(event.target.value.replace(/\D/g, ""))} inputMode="tel" placeholder="0813..." /></div><button type="button" className="whatsapp-fill" onClick={openWhatsApp}>Open WhatsApp chat</button></label>
        <label className="auth-label">What they asked<textarea value={asked} onChange={(event) => setAsked(event.target.value)} placeholder="Blue Palazzo size XL, asked price" /></label>
        <input ref={enquiryFileRef} className="hidden-input" type="file" accept="image/*" capture="environment" onChange={(event) => { void uploadInquiryPhoto(event.target.files?.[0]); event.currentTarget.value = ""; }} />
        {photo && <div className="enquiry-photo-preview"><img src={photo} alt="Customer enquiry item" /></div>}
        <button type="button" className="quick-photo" disabled={photoBusy} onClick={() => enquiryFileRef.current?.click()}><Camera size={16} /> {photoBusy ? "Uploading photo…" : photo ? "Retake item photo" : "Snap or upload item photo"}<span>{photoBusy ? "Please wait" : "Optional"}</span></button>
        <label className="auth-label">Follow-up<select value={followUp} onChange={(event) => setFollowUp(event.target.value)}><option>Yes — Call back tomorrow</option><option>Yes — When restocked</option><option>No</option></select></label>
        <button type="button" className="primary-button full-button" disabled={saving || photoBusy} onClick={() => void saveInquiry()}>{saving ? "Saving…" : "Save Inquiry"}</button>
        {allowSale && <button type="button" className="outline-button full-button" aria-expanded={saleOpen} onClick={() => setSaleOpen((open) => !open)}>{saleOpen ? "Hide sale details" : "Record a sale from this inquiry"}</button>}
        {saleOpen && allowSale && <>
        <div className="history-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search inventory" /></div>
        <div className="sale-product-list card-b-products">{productsList.map((product) => <button type="button" className={selected?.id === product.id ? "selected" : ""} key={product.id} onClick={() => { setSelected(product); setQuantity(1); }}><img src={product.image || ""} alt={product.name} /><span><strong>{product.name}</strong><small>{product.size || product.category || "Clothing"} · {naira(product.price, store.currency_code || "NGN")} · {product.quantity} left</small></span>{selected?.id === product.id && <Check size={15} />}</button>)}</div>
        {!productsList.length && <p className="muted">No matching stock available.</p>}
        {selected && <>
          <div className="quantity-row"><span>{selected.name} · {naira(selected.price, store.currency_code || "NGN")} each</span><div className="stepper large"><button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))}><Minus size={15} /></button><b>{quantity}</b><button type="button" aria-label="Increase quantity" disabled={quantity >= selected.quantity} onClick={() => setQuantity((value) => Math.min(selected.quantity, value + 1))}><Plus size={15} /></button></div></div>
          <div className="payment-pills">{(["Cash", "Transfer", "POS", "Debt"] as const).map((value) => <button type="button" className={payment === value ? "selected" : ""} key={value} onClick={() => setPayment(value)}>{value}</button>)}</div>
          <div className="sale-total"><span>Amount</span><strong>{naira(selected.price * quantity, store.currency_code || "NGN")}</strong></div>
          <label className="auth-label">Customer name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Customer name" /></label>
          <label className="auth-label">Phone WhatsApp<div className="phone-field"><span>+234</span><input value={phone} onChange={(event) => setPhone(event.target.value.replace(/\D/g, ""))} inputMode="tel" placeholder="0813..." /></div></label>
          <button type="button" className="primary-button full-button" disabled={saving} onClick={() => void saveSale()}>{saving ? "Saving…" : `Complete Sale ${naira(selected.price * quantity, store.currency_code || "NGN")}`}</button>
        </>}
        </>}
      </div>
    </section>
  </div>;
}
