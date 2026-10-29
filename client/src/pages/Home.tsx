import { useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Bell,
  Box,
  Camera,
  Check,
  ChevronRight,
  Clock3,
  Image as ImageIcon,
  Instagram,
  Megaphone,
  Mic,
  Minus,
  MoreHorizontal,
  PackageCheck,
  Plus,
  ScanLine,
  Send,
  Sparkles,
  Store,
  TriangleAlert,
  Upload,
  UserRound,
  UsersRound,
  WandSparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";

type Tab = "today" | "inventory" | "grow";
type CaptureMode = "shelf" | "individual";

type Product = {
  id: string;
  name: string;
  size: string;
  price: number;
  quantity: number;
  image: string;
};

const imagePool = [
  "https://images.unsplash.com/photo-1551488831-00ddcb6c6bd3?auto=format&fit=crop&w=700&q=85",
  "https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?auto=format&fit=crop&w=700&q=85",
  "https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=700&q=85",
  "https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=700&q=85",
  "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=700&q=85",
  "https://images.unsplash.com/photo-1596755389378-c31d21fd1273?auto=format&fit=crop&w=700&q=85",
];

const seedCatalog: Product[] = [
  { id: "seed-1", name: "Blue Ankara", size: "XL", price: 18000, quantity: 1, image: imagePool[0] },
  { id: "seed-2", name: "Red Thrift Gown", size: "L", price: 22000, quantity: 1, image: imagePool[1] },
  { id: "seed-3", name: "Ivory Co-ord", size: "M", price: 32000, quantity: 1, image: imagePool[2] },
  { id: "seed-4", name: "Indigo Shirt", size: "XXL", price: 15000, quantity: 1, image: imagePool[3] },
  { id: "seed-5", name: "Print Wrap Dress", size: "L", price: 27500, quantity: 1, image: imagePool[4] },
  { id: "seed-6", name: "Green Linen Set", size: "XL", price: 41000, quantity: 1, image: imagePool[5] },
];

const sizeOptions = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];

function naira(value: number) {
  return `₦${value.toLocaleString("en-NG")}`;
}

function formatTime(date = new Date()) {
  return date.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
}

function SectionTitle({ eyebrow, title, action, onAction }: { eyebrow?: string; title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="section-title-row">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2>{title}</h2>
      </div>
      {action && <button className="text-action" onClick={onAction}>{action}<ChevronRight size={15} /></button>}
    </div>
  );
}

function PhotoPlaceholder({ src, label, sublabel, className = "" }: { src?: string; label: string; sublabel?: string; className?: string }) {
  return (
    <div className={`photo-placeholder ${className}`}>
      {src ? <img src={src} alt={label} /> : <div className="rack-illustration"><span /><span /><span /><span /><span /></div>}
      <div className="photo-label"><span>{label}</span>{sublabel && <small>{sublabel}</small>}</div>
    </div>
  );
}

function MetricCard({ label, value, detail, icon, tone = "neutral", badge }: { label: string; value: string; detail?: string; icon: React.ReactNode; tone?: "neutral" | "danger" | "success" | "purple"; badge?: string }) {
  return (
    <div className={`metric-card metric-${tone}`}>
      <div className="metric-top"><span className="metric-icon">{icon}</span>{badge && <span className="metric-badge">{badge}</span>}</div>
      <p>{label}</p>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<Tab>("today");
  const [captureMode, setCaptureMode] = useState<CaptureMode>("shelf");
  const [selfiePreview, setSelfiePreview] = useState<string>();
  const [selfieTime, setSelfieTime] = useState("9:03am");
  const [shelfPreview, setShelfPreview] = useState<string>();
  const [itemPreview, setItemPreview] = useState<string>();
  const [shelfLoading, setShelfLoading] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [shelfCounts, setShelfCounts] = useState({ ankara: 6, gown: 12 });
  const [shelfPrice, setShelfPrice] = useState("18000");
  const [selectedSizes, setSelectedSizes] = useState<string[]>(["XL"]);
  const [itemPrice, setItemPrice] = useState("18000");
  const [itemQuantity, setItemQuantity] = useState(1);
  const [itemsAdded, setItemsAdded] = useState(10);
  const [addedItems, setAddedItems] = useState<Product[]>([
    { id: "added-1", name: "Blue Ankara", size: "XL", price: 18000, quantity: 1, image: imagePool[0] },
    { id: "added-2", name: "Red Thrift Gown", size: "L", price: 22000, quantity: 1, image: imagePool[1] },
    { id: "added-3", name: "Ivory Co-ord", size: "M", price: 32000, quantity: 1, image: imagePool[2] },
  ]);
  const [catalogImage, setCatalogImage] = useState<string>();
  const selfieInput = useRef<HTMLInputElement>(null);
  const shelfInput = useRef<HTMLInputElement>(null);
  const itemInput = useRef<HTMLInputElement>(null);

  const catalogItems = useMemo(() => [...addedItems, ...seedCatalog].slice(0, 6), [addedItems]);

  const notifyPosted = (message = "Posted!") => toast.success(message, { description: "Your CJ Love update is ready to share." });

  const handleFile = (file: File | undefined, setter: (value: string) => void, after?: () => void) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setter(url);
    after?.();
  };

  const handleSelfie = (file?: File) => {
    handleFile(file, setSelfiePreview, () => {
      setSelfieTime(formatTime());
      toast.success("Selfie captured", { description: `Check-in logged at ${formatTime()}.` });
    });
  };

  const handleShelf = (file?: File) => {
    handleFile(file, setShelfPreview, () => {
      setShelfLoading(true);
      window.setTimeout(() => {
        setShelfLoading(false);
        toast.success("Shelf scanned", { description: "AI found 18 pieces across this rack." });
      }, 2000);
    });
  };

  const handleVoice = () => {
    setVoiceActive(true);
    toast("Listening…", { description: "Say quantities like ‘Blue Ankara 6, Red gown 12’." });
    window.setTimeout(() => setVoiceActive(false), 1400);
  };

  const saveIndividualItem = () => {
    const price = Number(itemPrice.replace(/[^0-9]/g, "")) || 18000;
    const product: Product = {
      id: `added-${Date.now()}`,
      name: selectedSizes.includes("XL") ? "Blue Ankara" : "New CJ Love piece",
      size: selectedSizes.join(" / ") || "M",
      price,
      quantity: itemQuantity,
      image: itemPreview || imagePool[(addedItems.length + 3) % imagePool.length],
    };
    setAddedItems((items) => [product, ...items]);
    setItemsAdded((count) => count + 1);
    setCatalogImage(undefined);
    setItemPreview(undefined);
    setItemPrice("18000");
    setItemQuantity(1);
    toast.success("Item saved", { description: `${product.name} is now in your catalog preview.` });
  };

  const drawCatalog = async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#f9f5f0";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#2b2b2b";
    ctx.font = "700 48px Inter, sans-serif";
    ctx.fillText("CJ LOVE BOUTIQUE", 72, 88);
    ctx.fillStyle = "#8c7161";
    ctx.font = "500 24px Inter, sans-serif";
    ctx.fillText("Lokogoma, Abuja  ·  New drop this week", 72, 126);
    ctx.fillStyle = "#e07a5f";
    ctx.fillRect(72, 152, 1056, 4);

    const cardWidth = 320;
    const cardHeight = 430;
    const gap = 24;
    const startX = 72;
    const startY = 202;
    await Promise.all(catalogItems.map(async (item, index) => {
      const x = startX + (index % 3) * (cardWidth + gap);
      const y = startY + Math.floor(index / 3) * (cardHeight + gap);
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(61, 43, 34, .08)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 8;
      ctx.fillRect(x, y, cardWidth, cardHeight);
      ctx.shadowColor = "transparent";
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = item.image;
      try {
        await new Promise<void>((resolve) => {
          image.onload = () => resolve();
          image.onerror = () => resolve();
        });
        ctx.drawImage(image, x, y, cardWidth, 300);
      } catch {
        ctx.fillStyle = "#e8d9ce";
        ctx.fillRect(x, y, cardWidth, 300);
      }
      ctx.fillStyle = "#2b2b2b";
      ctx.font = "700 22px Inter, sans-serif";
      ctx.fillText(item.name, x + 18, y + 344);
      ctx.fillStyle = "#8c7161";
      ctx.font = "500 18px Inter, sans-serif";
      ctx.fillText(`Size ${item.size}`, x + 18, y + 376);
      ctx.fillStyle = "#e07a5f";
      ctx.font = "700 22px Inter, sans-serif";
      ctx.fillText(naira(item.price), x + 18, y + 410);
    }));
    ctx.fillStyle = "#8c7161";
    ctx.font = "500 20px Inter, sans-serif";
    ctx.fillText("DM to hold  ·  Open till 8pm  ·  @cjlovelokogoma", 72, 1136);
    setCatalogImage(canvas.toDataURL("image/png"));
    toast.success("Catalog image generated", { description: "Six products are ready to share." });
  };

  const downloadCatalog = () => {
    if (!catalogImage) {
      toast("Generate the catalog image first", { description: "Your six-product artwork will appear here." });
      return;
    }
    const link = document.createElement("a");
    link.href = catalogImage;
    link.download = "cj-love-catalog.png";
    link.click();
    toast.success("Image downloaded");
  };

  const renderToday = () => (
    <div className="tab-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">THURSDAY · OCT 29, 2026</p>
          <h1>Good evening, CJ.</h1>
          <p className="muted">Here’s the proof behind today’s numbers.</p>
        </div>
        <button className="icon-button notification-button" onClick={() => toast("All caught up", { description: "No new store alerts." })}><Bell size={18} /><span /></button>
      </div>

      <div className="store-banner">
        <div className="store-avatar"><Store size={19} /></div>
        <div className="store-copy"><strong>CJ Love Boutique</strong><span>Lokogoma, Abuja</span></div>
        <div className="open-status"><i /> OPEN</div>
      </div>

      <div className="staff-card">
        <div className="staff-card-header"><div><p className="eyebrow">STAFF ON DUTY</p><h3>Ada</h3></div><span className="live-pill"><span /> Live</span></div>
        <div className="staff-main">
          <div className="avatar-photo">{selfiePreview ? <img src={selfiePreview} alt="Ada selfie preview" /> : <UserRound size={29} />}</div>
          <div className="staff-times"><div><span>CHECKED IN</span><strong>{selfieTime}</strong><small>with selfie</small></div><div className="time-divider" /><div><span>CHECK-OUT</span><strong>8:14pm</strong><small>expected today</small></div></div>
        </div>
        <div className="hours-row"><div><span>Total today</span><strong>11h 11m</strong></div><div className="hours-progress"><div><span>Hours target</span><strong>11h</strong></div><div className="progress-track"><span style={{ width: "100%" }} /></div></div></div>
        <button className="outline-button full-button" onClick={() => selfieInput.current?.click()}><Camera size={17} /> Check In with Selfie <ArrowUpRight size={15} /></button>
        <input ref={selfieInput} className="hidden-input" type="file" accept="image/*" capture="user" onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; handleSelfie(file); }} />
      </div>

      <div className="metric-grid">
        <MetricCard label="Sales Today" value="₦87,500" detail="7 items" icon={<ArrowUpRight size={15} />} tone="success" />
        <MetricCard label="Cash Variance" value="-₦1,200" detail="Needs Review" icon={<TriangleAlert size={15} />} tone="danger" badge="REVIEW" />
        <MetricCard label="Items Sold" value="7" detail="Across 4 categories" icon={<PackageCheck size={15} />} />
        <MetricCard label="Hours Open" value="8.5h" detail="of 11h target" icon={<Clock3 size={15} />} />
      </div>

      <section className="section-block">
        <SectionTitle eyebrow="VISUAL ACCOUNTABILITY" title="Today’s proof" action="View history" onAction={() => toast("Proof history", { description: "Today is the first proof record in this demo." })} />
        <div className="proof-photos"><PhotoPlaceholder label="Morning rack" sublabel="30 pieces · 9:04am" src={imagePool[4]} /><PhotoPlaceholder label="Evening rack" sublabel="24 pieces · 8:02pm" src={imagePool[1]} /></div>
        <div className="ai-callout"><div className="ai-icon"><Sparkles size={15} /></div><div><strong>AI read of today</strong><p>Morning 30 pcs. Evening 24 pcs. Logged sales 4 pcs. <b>Variance: 2 pcs missing + ₦1,200 short.</b> Review Rack B.</p></div><MoreHorizontal size={17} /></div>
      </section>

      <section className="section-block reconciliation-card">
        <div className="section-title-row"><div><p className="eyebrow">END-OF-DAY RECONCILIATION</p><h2>Where sales landed</h2></div><span className="debt-badge"><Check size={13} /> Debt 0</span></div>
        <div className="stacked-bar"><span className="cash-bar" style={{ width: "60%" }} /><span className="transfer-bar" style={{ width: "30%" }} /><span className="pos-bar" style={{ width: "10%" }} /></div>
        <div className="legend-row"><span><i className="dot cash-dot" />Cash <b>₦45k</b><small>60%</small></span><span><i className="dot transfer-dot" />Transfer <b>₦30k</b><small>30%</small></span><span><i className="dot pos-dot" />POS <b>₦7.5k</b><small>10%</small></span></div>
      </section>
      <button className="primary-button closing-button" onClick={() => notifyPosted("Closing proof submitted")}> <Camera size={18} /> <span>Submit Closing Proof (3 Photos)<small>Cash + Rack + Receipt Book</small></span><ChevronRight size={18} /></button>
    </div>
  );

  const renderShelfMode = () => (
    <div className="capture-panel">
      <div className="capture-instruction"><span className="step-number">01</span><div><strong>Stand back and snap the whole rack</strong><p>Best for restocking many of the same piece quickly.</p></div></div>
      {shelfPreview ? <div className="capture-preview"><img src={shelfPreview} alt="Shelf preview" /><button className="preview-clear" onClick={() => setShelfPreview(undefined)}><X size={15} /></button>{shelfLoading && <div className="scan-overlay"><ScanLine size={28} /><strong>Reading your shelf…</strong><small>Counting pieces and patterns</small></div>}{!shelfLoading && <><span className="count-box box-one">6x Blue Ankara</span><span className="count-box box-two">12x Red Thrift Gown</span></>}</div> : <button className="camera-dropzone" onClick={() => shelfInput.current?.click()}><span><Camera size={22} /></span><strong>Snap Shelf / Rack</strong><small>Use camera or upload a photo</small></button>}
      <input ref={shelfInput} className="hidden-input" type="file" accept="image/*" capture="environment" onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; handleShelf(file); }} />
      <div className="voice-row"><button className={`voice-button ${voiceActive ? "listening" : ""}`} onClick={handleVoice}><Mic size={16} /> {voiceActive ? "Listening…" : "Say quantities"}</button><span>e.g. “Blue Ankara 6, Red gown 12”</span></div>
      <div className="capture-fields"><label>Detected pieces <span>AI editable</span></label><div className="detected-row"><div><span className="swatch ankara-swatch" /><strong>Blue Ankara Set</strong></div><div className="stepper"><button onClick={() => setShelfCounts((c) => ({ ...c, ankara: Math.max(0, c.ankara - 1) }))}><Minus size={14} /></button><b>{shelfCounts.ankara}</b><button onClick={() => setShelfCounts((c) => ({ ...c, ankara: c.ankara + 1 }))}><Plus size={14} /></button></div></div><div className="detected-row"><div><span className="swatch gown-swatch" /><strong>Red Thrift Gown</strong></div><div className="stepper"><button onClick={() => setShelfCounts((c) => ({ ...c, gown: Math.max(0, c.gown - 1) }))}><Minus size={14} /></button><b>{shelfCounts.gown}</b><button onClick={() => setShelfCounts((c) => ({ ...c, gown: c.gown + 1 }))}><Plus size={14} /></button></div></div></div>
      <label className="price-input-label">Price each?<div className="input-with-action"><span>₦</span><input value={shelfPrice} onChange={(event) => setShelfPrice(event.target.value)} aria-label="Price each" /><button onClick={handleVoice}><Mic size={16} /></button></div></label>
    </div>
  );

  const renderIndividualMode = () => (
    <div className="capture-panel">
      <div className="capture-instruction"><span className="step-number">01</span><div><strong>Snap each unique design</strong><p>Capture the details customers ask for, one piece at a time.</p></div></div>
      {itemPreview ? <div className="capture-preview item-capture"><img src={itemPreview} alt="Item preview" /><button className="preview-clear" onClick={() => setItemPreview(undefined)}><X size={15} /></button><div className="capture-tag"><Check size={13} /> Ready to add</div></div> : <button className="camera-dropzone" onClick={() => itemInput.current?.click()}><span><Camera size={22} /></span><strong>Snap Item</strong><small>Use camera or upload a photo</small></button>}
      <input ref={itemInput} className="hidden-input" type="file" accept="image/*" capture="environment" onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; handleFile(file, setItemPreview); }} />
      <div className="form-label"><span>Sizes available</span><small>select all that apply</small></div><div className="size-pills">{sizeOptions.map((size) => <button key={size} className={selectedSizes.includes(size) ? "selected" : ""} onClick={() => setSelectedSizes((current) => current.includes(size) ? current.filter((s) => s !== size) : [...current, size])}>{size}</button>)}</div>
      <label className="price-input-label">Price<div className="input-with-action"><span>₦</span><input value={itemPrice} onChange={(event) => setItemPrice(event.target.value)} placeholder="18000" aria-label="Item price" /><button onClick={handleVoice}><Mic size={16} /></button></div></label>
      <div className="quantity-row"><span>Quantity</span><div className="stepper large"><button onClick={() => setItemQuantity((quantity) => Math.max(1, quantity - 1))}><Minus size={15} /></button><b>{itemQuantity}</b><button onClick={() => setItemQuantity((quantity) => quantity + 1)}><Plus size={15} /></button></div></div>
      <button className="primary-button full-button" onClick={saveIndividualItem}><Check size={17} /> Save &amp; Snap Next <span className="button-counter">{itemsAdded} items added today</span></button>
      <div className="added-list"><div className="form-label"><span>Added today</span><small>most recent first</small></div>{addedItems.slice(0, 3).map((item) => <div className="added-item" key={item.id}><img src={item.image} alt={item.name} /><div><strong>{item.name}</strong><span>{item.size} · {naira(item.price)} · Qty {item.quantity}</span></div><Check size={15} /></div>)}</div>
    </div>
  );

  const renderInventory = () => (
    <div className="tab-content">
      <div className="page-heading"><div><p className="eyebrow">STOCK CONTROL</p><h1>Inventory intelligence</h1><p className="muted">80 items across CJ Love Boutique.</p></div><button className="icon-button" onClick={() => toast("Inventory synced", { description: "Your local shelf count is up to date." })}><MoreHorizontal size={19} /></button></div>
      <div className="mode-toggle"><button className={captureMode === "shelf" ? "active" : ""} onClick={() => setCaptureMode("shelf")}><ScanLine size={16} /><span>Shelf Snap<small>Fast for many</small></span></button><button className={captureMode === "individual" ? "active" : ""} onClick={() => setCaptureMode("individual")}><ImageIcon size={16} /><span>Individual Snap<small>Unique pieces</small></span></button></div>
      {captureMode === "shelf" ? renderShelfMode() : renderIndividualMode()}
      <section className="section-block intel-section"><SectionTitle eyebrow="WHAT NEEDS YOUR EYE" title="Inventory signals" action="See all" onAction={() => toast("All inventory signals", { description: "Dead stock, demand, and best sellers are shown below." })} /><div className="intel-card danger-intel"><div className="intel-icon"><TriangleAlert size={17} /></div><div className="intel-copy"><div className="intel-head"><strong>Dead stock alert</strong><span>5 items</span></div><p>Sleeping &gt;90 days · <b>₦85k tied</b></p><div className="intel-list"><span>Floral Ankara Blue <em>92 days</em></span><span>Green Set <em>78 days</em></span></div><small>Sell-through <b>12%</b></small></div><ChevronRight size={16} /></div><div className="intel-card purple-intel"><div className="intel-icon"><UsersRound size={17} /></div><div className="intel-copy"><div className="intel-head"><strong>Demand gap</strong><span>XL–3XL</span></div><p><b>68%</b> asked XL–3XL this week. You stock 20%.</p><div className="demand-meter"><span style={{ width: "68%" }} /><i style={{ left: "20%" }} /></div><small>Lost estimate <b>₦150k</b></small></div><ChevronRight size={16} /></div><div className="intel-card best-intel"><div className="best-photo"><img src={imagePool[1]} alt="Red Thrift Gown" /></div><div className="intel-copy"><div className="intel-head"><strong>Best seller</strong><span className="green-text">Reorder</span></div><p>Red Thrift Gown</p><small>Sold 8 · Left 2 · <b>Reorder now</b></small></div><ChevronRight size={16} /></div></section>
      <section className="visual-shelf-card"><div className="visual-shelf-copy"><p className="eyebrow">VISUAL SHELF</p><h2>See what’s really there.</h2><p>Rack B was last updated 2 hours ago.</p><button className="text-action" onClick={() => setCaptureMode("shelf")}>Update shelf <ArrowUpRight size={14} /></button></div><div className="mini-shelf"><img src={imagePool[4]} alt="Visual shelf" /><span>24 pcs</span></div></section>
    </div>
  );

  const renderGrow = () => (
    <div className="tab-content">
      <div className="page-heading"><div><p className="eyebrow">DIGITAL FOOTPRINT</p><h1>Turn stock into sales</h1><p className="muted">Make today’s rack work harder for you.</p></div><button className="icon-button" onClick={() => notifyPosted("Link copied")}><Send size={17} /></button></div>
      <section className="visibility-card"><div className="score-ring" style={{ background: "conic-gradient(#e07a5f 0 45%, #f0e2d8 45% 100%)" }}><div><strong>45</strong><span>/100</span></div></div><div><p className="eyebrow">YOUR VISIBILITY</p><h2>CJ Love is 45% visible online.</h2><p>Add <b>3 more items</b> to reach 80% and show up when customers are ready.</p><div className="visibility-progress"><span style={{ width: "45%" }} /></div></div></section>
      <section className="catalog-card"><div className="section-title-row"><div><p className="eyebrow">MAIN FEATURE</p><h2>WhatsApp Catalog</h2><p className="card-subtitle">From your snaps · Updates instantly</p></div><div className="wa-mark">WA</div></div><div className="catalog-preview">{catalogImage ? <img className="catalog-generated" src={catalogImage} alt="Generated CJ Love catalog" /> : <div className="catalog-grid">{catalogItems.map((item) => <div className="catalog-tile" key={item.id}><img src={item.image} alt={item.name} /><span>{item.name}<b>{naira(item.price)}</b></span></div>)}</div>}</div><div className="catalog-meta"><span><Sparkles size={14} /> {catalogItems.length} products ready</span><span className="future-pill">Business sync · Coming soon</span></div><div className="catalog-actions"><button className="primary-button" onClick={drawCatalog}><WandSparkles size={16} /> {catalogImage ? "Regenerate image" : "Generate Catalog Image"}</button><button className="outline-button" onClick={downloadCatalog}><ArrowDownToLine size={16} /> Download</button></div><div className="share-actions"><button onClick={() => notifyPosted("Posted to WhatsApp Status")}>Post as WhatsApp Status</button><button onClick={() => notifyPosted("Broadcast queued")}>Broadcast to Customers</button><button onClick={() => notifyPosted("Instagram caption copied")}><Instagram size={15} /> Post to Instagram Story</button><button onClick={() => notifyPosted("Closing proof ready")}>Closing proof</button></div><p className="caption-note">“WUSE II: Only 3 left in XL! DM HOLD - CJ Love”</p></section>
      <section className="booster-card"><div className="booster-icon"><Megaphone size={19} /></div><div><p className="eyebrow">WALK-IN BOOSTER</p><h2>Give them a reason to visit.</h2><p className="broadcast-copy">New drop at CJ Love Wuse II! First 5 walk-ins today get free styling. Open till 8pm. Tap to view catalog.</p><div className="booster-actions"><button className="primary-button" onClick={() => notifyPosted("Broadcast sent")}>Broadcast WhatsApp</button><button className="outline-button" onClick={() => notifyPosted("Posted to Google Business")}>Post to Google Business</button></div></div></section>
      <section className="ghosted-card"><SectionTitle eyebrow="DON’T LET THEM GO COLD" title="Ghosted customers" /><div className="ghosted-row"><div className="customer-avatar">F</div><div><strong>Funke</strong><p>Asked Blue Ankara XL · 2 days ago</p></div><span className="ghost-label">GHOSTED</span><button className="follow-button" onClick={() => notifyPosted("Follow-up ready")}>Send follow-up <Send size={14} /></button></div></section>
    </div>
  );

  return (
    <main className="storetally-page">
      <div className="ambient-shape ambient-one" /><div className="ambient-shape ambient-two" />
      <div className="phone-frame">
        <div className="phone-topbar"><span className="notch" /><span>9:41</span><span className="topbar-right"><span className="signal" /><span className="wifi" /><span className="battery" /></span></div>
        <div className="app-screen">
          <div className="brand-bar"><div className="brand-mark">ST</div><span>StoreTally</span><small>Shop OS</small></div>
          {activeTab === "today" && renderToday()}
          {activeTab === "inventory" && renderInventory()}
          {activeTab === "grow" && renderGrow()}
        </div>
        <nav className="bottom-nav"><button className={activeTab === "today" ? "active" : ""} onClick={() => setActiveTab("today")}><Clock3 size={19} /><span>Today</span></button><button className={activeTab === "inventory" ? "active" : ""} onClick={() => setActiveTab("inventory")}><Box size={19} /><span>Inventory</span></button><button className={activeTab === "grow" ? "active" : ""} onClick={() => setActiveTab("grow")}><Megaphone size={19} /><span>Grow</span></button></nav>
      </div>
      <p className="footer-note"><span className="footer-dot" /> Your shop in your pocket</p>
    </main>
  );
}
