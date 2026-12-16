import { useState } from "react";
import { Camera, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { CloudStore } from "@/lib/supabase";
import LiveCameraCapture from "@/components/LiveCameraCapture";
import { compressInventoryPhoto } from "@/lib/inventoryPhoto";
import { trpc } from "@/lib/trpc";

type Payment = "Cash" | "Transfer" | "POS" | "Debt";
type Product = {
  id: string;
  name: string;
  category?: string;
  size?: string;
  colour?: string;
  price: number;
  quantity: number;
  image?: string;
};
type Sale = {
  id: string;
  date: string;
  item: string;
  quantity: number;
  amount: number;
  payment: string;
  staff?: string;
  customer?: string;
};
export type ManualSaleInput = {
  inventoryId: string;
  quantity: number;
  unitPrice: number;
  payment: Payment;
  customer?: string;
  phone?: string;
};
export type NewPhotoSaleItem = { name: string; price: number; stock: number; photo: File };

type Props = {
  store: CloudStore;
  sales: Sale[];
  products: Product[];
  canReadSales: boolean;
  canReadInventory: boolean;
  canRecordSales: boolean;
  canAddInventory: boolean;
  onManualSale: (sale: ManualSaleInput) => Promise<void>;
  onPhotoSale: (inventoryId: string | null, newItem?: NewPhotoSaleItem) => Promise<void>;
};

const today = () => new Date().toISOString().slice(0, 10);
const currency = (amount: number, code = "NGN") => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: code,
  maximumFractionDigits: 0,
}).format(Number(amount || 0));
const fileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the captured photo."));
  reader.onerror = () => reject(reader.error || new Error("Could not read the captured photo."));
  reader.readAsDataURL(file);
});

export default function SalesWorkspace({
  store,
  sales,
  products,
  canReadSales,
  canReadInventory,
  canRecordSales,
  canAddInventory,
  onManualSale,
  onPhotoSale,
}: Props) {
  const [inventoryId, setInventoryId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [unitPrice, setUnitPrice] = useState("");
  const [payment, setPayment] = useState<Payment>("Cash");
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const selectedProduct = products.find((product) => product.id === inventoryId);
  const todaySales = sales.filter((sale) => sale.date === today());

  const saveManualSale = async () => {
    if (!selectedProduct) return toast.error("Select an in-stock item.");
    if (!canRecordSales) return toast.error("Sales recording is not enabled for your account.");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > selectedProduct.quantity) {
      return toast.error("Enter a quantity within the available stock.");
    }
    const price = Number(unitPrice || selectedProduct.price);
    if (!Number.isFinite(price) || price < 0) return toast.error("Enter a valid selling price.");
    setSaving(true);
    try {
      await onManualSale({
        inventoryId: selectedProduct.id,
        quantity,
        unitPrice: price,
        payment,
        customer: customer.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      setInventoryId("");
      setQuantity(1);
      setUnitPrice("");
      setPayment("Cash");
      setCustomer("");
      setPhone("");
    } catch (error) {
      toast.error("Could not record sale", { description: error instanceof Error ? error.message : "Try again." });
    } finally {
      setSaving(false);
    }
  };

  return <>
    <div className="page-heading">
      <div><p className="eyebrow">SALES</p><h1>Sales</h1></div>
    </div>
    {canReadSales && <section className="overview-grid" aria-label="Sales summary">
      <article><span>Sales today</span><strong>{currency(todaySales.reduce((sum, sale) => sum + Number(sale.amount || 0), 0), store.currency_code)}</strong></article>
      <article><span>Transactions today</span><strong>{todaySales.length}</strong></article>
      <article><span>Units sold today</span><strong>{todaySales.reduce((sum, sale) => sum + Number(sale.quantity || 0), 0)}</strong></article>
    </section>}
    {!canReadSales && !canRecordSales && <section className="panel" role="status"><p className="muted">Ask the business owner to grant sales access.</p></section>}
    {canReadInventory && <>
      <SmartPhotoSale store={store} products={products} canRecordSales={canRecordSales} canAddInventory={canAddInventory} onRecordSale={onPhotoSale} />
      <section className="panel">
        <div className="panel-head"><h2>Manual sale</h2><span>Stock updates when saved</span></div>
        {!canRecordSales ? <p className="muted">Sales recording is not enabled for your account.</p> : !products.some((product) => product.quantity > 0) ? <p className="muted">No in-stock items are available to sell.</p> : <>
          <div className="form-grid">
            <label className="auth-label">Inventory item
              <select value={inventoryId} onChange={(event) => {
                const next = products.find((product) => product.id === event.target.value);
                setInventoryId(event.target.value);
                setUnitPrice(next ? String(next.price) : "");
                setQuantity(1);
              }}>
                <option value="">Select item</option>
                {products.filter((product) => product.quantity > 0).map((product) => <option key={product.id} value={product.id}>{product.name} · {product.quantity} left</option>)}
              </select>
            </label>
            <label className="auth-label">Quantity
              <input type="number" min="1" max={selectedProduct?.quantity || 1} step="1" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} />
            </label>
            <label className="auth-label">Unit price
              <input type="number" min="0" step="any" value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} />
            </label>
            <label className="auth-label">Payment
              <select value={payment} onChange={(event) => setPayment(event.target.value as Payment)}>
                <option>Cash</option><option>Transfer</option><option>POS</option><option>Debt</option>
              </select>
            </label>
            <label className="auth-label">Customer (optional)
              <input value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Customer name" />
            </label>
            <label className="auth-label">Phone (optional)
              <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone number" />
            </label>
          </div>
          {selectedProduct && <div className="sale-total"><span>Total</span><strong>{currency(Number(unitPrice || selectedProduct.price) * quantity, store.currency_code)}</strong></div>}
          <button type="button" className="primary-button full-button" disabled={!selectedProduct || saving} onClick={() => void saveManualSale()}>
            {saving ? "Saving…" : "Record sale"}
          </button>
        </>}
      </section>
    </>}
    {!canReadInventory && canRecordSales && <section className="panel" role="status"><p className="muted">Inventory access is needed to match a photo or link a sale to stock. Ask the owner to grant inventory read access.</p></section>}
    {canReadSales && <section className="panel">
      <div className="panel-head"><h2>Recent sales</h2><span>{sales.length}</span></div>
      {sales.length ? sales.slice(0, 50).map((sale) => <div className="grow-row" key={sale.id}>
        <div><strong>{sale.item}</strong><small>{sale.date} · {sale.quantity} item{sale.quantity === 1 ? "" : "s"} · {sale.payment}{sale.customer ? ` · ${sale.customer}` : ""}</small></div>
        <b>{currency(sale.amount, store.currency_code)}</b>
      </div>) : <p className="muted">No sales recorded yet.</p>}
    </section>}
  </>;
}

function SmartPhotoSale({
  store,
  products,
  canRecordSales,
  canAddInventory,
  onRecordSale,
}: {
  store: CloudStore;
  products: Product[];
  canRecordSales: boolean;
  canAddInventory: boolean;
  onRecordSale: (inventoryId: string | null, newItem?: NewPhotoSaleItem) => Promise<void>;
}) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState<File>();
  const [matches, setMatches] = useState<Array<{ id: string; confidence: number }>>([]);
  const [selectedId, setSelectedId] = useState("");
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newItem, setNewItem] = useState({ name: "", price: "", stock: "1" });
  const identifySaleItem = trpc.inventory.identifySaleItem.useMutation();
  const likelyMatch = (matches[0]?.confidence || 0) >= 0.82;
  const selectedProduct = products.find((product) => product.id === selectedId);

  const analyzePhoto = async (file: File) => {
    setAnalyzing(true);
    setPhoto(undefined);
    setMatches([]);
    setSelectedId("");
    setNewItemOpen(false);
    try {
      const prepared = await compressInventoryPhoto(file);
      setPhoto(prepared);
      const imageDataUrl = await fileAsDataUrl(prepared);
      let inlineImages = 0;
      const items = products.slice(0, 100).map((item) => {
        let image: string | undefined;
        if (item.image?.startsWith("https://")) image = item.image;
        else if (item.image?.startsWith("data:image/") && item.image.length <= 180_000 && inlineImages < 8) {
          image = item.image;
          inlineImages += 1;
        }
        return { id: item.id, name: item.name, category: item.category, size: item.size, colour: item.colour, image };
      });
      if (products.length > items.length) throw new Error("This store has too many items for one photo scan. Narrow the inventory and try again.");
      const result = await identifySaleItem.mutateAsync({ imageDataUrl, items });
      const knownIds = new Set(products.map((item) => item.id));
      const validMatches = result.matches.filter((match) => knownIds.has(match.id));
      setMatches(validMatches);
      setNewItem({
        name: result.guess.name || "",
        price: result.guess.price === null ? "" : String(result.guess.price),
        stock: result.guess.quantity === null ? "1" : String(result.guess.quantity),
      });
      if (!validMatches.length) setNewItemOpen(true);
      else if (validMatches[0].confidence >= 0.82) setSelectedId(validMatches[0].id);
    } catch (error) {
      toast.error("Could not identify this item", { description: error instanceof Error ? error.message : "Try another photo." });
    } finally {
      setAnalyzing(false);
    }
  };

  const recordMatch = async () => {
    if (!selectedProduct || saving) return;
    if (selectedProduct.quantity < 1) return toast.error("Out of stock.");
    setSaving(true);
    try {
      await onRecordSale(selectedProduct.id);
      setMatches([]);
      setSelectedId("");
      setPhoto(undefined);
    } catch (error) {
      toast.error("Could not record sale", { description: error instanceof Error ? error.message : "Try again." });
    } finally {
      setSaving(false);
    }
  };

  const recordNewItem = async () => {
    if (!photo || saving) return;
    if (!canAddInventory) return toast.error("Inventory updates are not enabled for your account.");
    const price = Number(newItem.price);
    const stock = Number(newItem.stock);
    if (!newItem.name.trim() || !Number.isFinite(price) || price < 0) return toast.error("Enter a valid item name and price.");
    if (!Number.isInteger(stock) || stock < 1) return toast.error("Stock must be at least one.");
    setSaving(true);
    try {
      await onRecordSale(null, { name: newItem.name, price, stock, photo });
      setMatches([]);
      setSelectedId("");
      setNewItemOpen(false);
      setPhoto(undefined);
    } catch (error) {
      toast.error("Could not create item and record sale", { description: error instanceof Error ? error.message : "Try again." });
    } finally {
      setSaving(false);
    }
  };

  return <section className="panel">
    <div className="panel-head"><h2><Sparkles size={16} /> AI photo sale</h2><span>Matches your stock</span></div>
    <p className="muted">Snap an item to find it in inventory, or create it and record the sale.</p>
    {!canRecordSales
      ? <p className="muted">Sales recording is not enabled for your account.</p>
      : <button type="button" className="primary-button full-button" disabled={analyzing || saving} onClick={() => {
        setMatches([]);
        setSelectedId("");
        setPhoto(undefined);
        setNewItemOpen(false);
        setCameraOpen(true);
      }}>
        <Camera size={16} /> {analyzing ? "Matching item…" : "Snap item to sell"}
      </button>}
    {analyzing && <p className="muted">Checking this photo against inventory…</p>}
    {!!matches.length && !likelyMatch && <div className="smart-sale-matches">
      <p className="eyebrow">CLOSEST MATCHES</p>
      {matches.map((match) => {
        const product = products.find((item) => item.id === match.id);
        if (!product) return null;
        return <button type="button" className={`smart-sale-match${selectedId === product.id ? " selected" : ""}`} key={product.id} onClick={() => setSelectedId(product.id)}>
          {product.image && <img src={product.image} alt="" />}
          <span><strong>{product.name}</strong><small>{currency(product.price, store.currency_code)} · {product.quantity < 1 ? "Out of stock" : `${product.quantity} left`}</small></span>
          <span className="smart-sale-confidence">{Math.round(match.confidence * 100)}%</span>
        </button>;
      })}
    </div>}
    {selectedProduct && <div className="smart-sale-confirm">
      <div>{selectedProduct.image && <img src={selectedProduct.image} alt="" />}<span><strong>{selectedProduct.name}</strong><small>{currency(selectedProduct.price, store.currency_code)} · {selectedProduct.quantity} in stock</small></span></div>
      {selectedProduct.quantity < 1 ? <p className="status absent">Out of stock</p> : <button type="button" className="primary-button" disabled={saving} onClick={() => void recordMatch()}>{saving ? "Saving…" : "Confirm cash sale"}</button>}
    </div>}
    {matches.length > 0 && <button type="button" className="outline-button full-button" disabled={!canAddInventory || saving} onClick={() => setNewItemOpen((open) => !open)}>Add as a new item</button>}
    {newItemOpen && <div className="smart-sale-new-item">
      <p className="eyebrow">NEW INVENTORY ITEM</p>
      {!canAddInventory ? <p className="muted">Ask the owner to enable inventory updates.</p> : <>
        <div className="form-grid">
          <label className="auth-label">Name<input value={newItem.name} onChange={(event) => setNewItem((old) => ({ ...old, name: event.target.value }))} /></label>
          <label className="auth-label">Price<input type="number" min="0" step="any" value={newItem.price} onChange={(event) => setNewItem((old) => ({ ...old, price: event.target.value }))} /></label>
          <label className="auth-label">Stock<input type="number" min="1" step="1" value={newItem.stock} onChange={(event) => setNewItem((old) => ({ ...old, stock: event.target.value }))} /></label>
        </div>
        <button type="button" className="primary-button full-button" disabled={saving || !photo} onClick={() => void recordNewItem()}>{saving ? "Saving…" : "Add stock & sell one"}</button>
      </>}
    </div>}
    {cameraOpen && <LiveCameraCapture title="Snap item to sell" cameraFacingMode="environment" unavailableMessage="Camera is required to take a live product photo." onConfirm={(file) => { void analyzePhoto(file); }} onClose={() => setCameraOpen(false)} />}
  </section>;
}
