import { useEffect, useRef, useState } from "react";
import { Camera, Check, Plus } from "lucide-react";
import { toast } from "sonner";
import { createBusinessForUser, getStaffApplicationForUser, loadAccount, supabase, supabaseConfigured, type CloudAccount, type CloudStore } from "@/lib/supabase";
import LiveCameraCapture from "@/components/LiveCameraCapture";
import { useLocation } from "wouter";

const suggestions = ["Wuse II", "Garki", "Gwarinpa", "Lekki", "Wuse Market", "Kubwa", "Onitsha", "Yaba", "Ibadan", "Computer Village"];
const cities = ["Abuja", "Lagos", "Onitsha", "Kano", "Port Harcourt", "Ibadan", "Enugu"];
const joinLocation = (place: string, city: string) => [place.trim(), city.trim()].filter(Boolean).join(", ");

export default function CreateStore() {
  const [, navigate] = useLocation();
  const [account, setAccount] = useState<CloudAccount>();
  const [stores, setStores] = useState<CloudStore[]>([]);
  const [name, setName] = useState("");
  const [place, setPlace] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [selfie, setSelfie] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!supabaseConfigured || !supabase) { navigate("/"); return; }
    void loadAccount().then(async (next) => {
      if (!next.stores.some((store) => store.role === "owner") && next.stores.some((store) => store.role === "staff")) {
        navigate("/dashboard/staff");
        return;
      }
      if (!next.stores.length) {
        const application = await getStaffApplicationForUser(next.authUser.id);
        if (application || next.authUser.user_metadata?.staffRole) {
          navigate("/?staff_pending=1");
          return;
        }
      }
      setAccount(next);
      setStores(next.stores);
      setPhone(next.profile.phone || "");
    }).catch(() => navigate("/"));
    return () => streamRef.current?.getTracks().forEach((track) => track.stop());
  }, [navigate]);

  const openCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return toast.error("Live camera is unavailable", { description: "Open StoreTally on a camera-enabled phone or browser." });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      streamRef.current = stream; setCameraOpen(true);
      window.setTimeout(() => { if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play(); } }, 0);
    } catch { toast.error("Camera permission needed", { description: "Allow camera access for your live KYC selfie." }); }
  };
  const capture = () => {
    const video = videoRef.current; if (!video) return;
    const canvas = document.createElement("canvas"); canvas.width = video.videoWidth || 720; canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext("2d"); if (!ctx) return; ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => { if (blob) setSelfie(URL.createObjectURL(blob)); streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; setCameraOpen(false); }, "image/jpeg", 0.9);
  };
  const submit = async () => {
    if (!account) return;
    if (!name.trim() || place.trim().length < 3) return toast.error("Enter your shop location", { description: "Add a business name and a location with at least 3 characters." });
    setBusy(true);
    try {
      const created = await createBusinessForUser(account.authUser.id, { name: name.trim(), location: joinLocation(place, city), ownerPhone: phone });
      setStores((current) => [...current, created]);
      toast.success("Business created", { description: selfie ? "Live KYC selfie captured." : "Your business is ready." });
      navigate("/dashboard");
    } catch (error) { toast.error("Could not create business", { description: error instanceof Error ? error.message : "Try again." }); }
    finally { setBusy(false); }
  };

  return <main className="auth-page create-store-page"><section className="auth-card create-store-card"><div className="auth-brand"><div className="brand-mark">ST</div><div><strong>Set up your business</strong><span>{account?.authUser.email || "StoreTally"}</span></div></div><p className="auth-intro">Create your first shop, or add another business to this account.</p>{stores.length > 0 && <div className="create-store-existing"><p className="settings-section-label">Your businesses</p>{stores.map((store) => <button className="business-option" key={store.id} onClick={() => navigate("/dashboard")}><span><strong>{store.name}</strong><small>{store.location}</small></span><Check size={15} /></button>)}</div>}<label className="auth-label">Business name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="CJ Love Boutique" /></label><div className="location-fields"><label className="auth-label">Store Location / Market<input required minLength={3} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="e.g., Wuse Market, Shop 12, Kubwa, Onitsha Main Market, Yaba" /></label><div className="location-pills">{suggestions.map((item) => <button type="button" key={item} onClick={() => setPlace(item)}>{item}</button>)}</div><label className="auth-label">City/State <span className="optional-label">Optional</span><input list="create-store-cities" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g., Abuja, Lagos, Onitsha" /><datalist id="create-store-cities">{cities.map((item) => <option key={item} value={item} />)}</datalist></label></div><label className="auth-label">Owner WhatsApp <span className="optional-label">Optional</span><input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="0813..." /></label><div className="kyc-capture"><div>{selfie ? <img src={selfie} alt="Live KYC selfie preview" /> : <span><Camera size={20} /></span>}<div><strong>Live KYC selfie</strong><small>Gallery uploads are disabled.</small></div></div><button className="outline-button" onClick={() => setCameraOpen(true)}>{selfie ? "Retake selfie" : "Capture live selfie"}</button></div><button className="primary-button full-button" disabled={busy} onClick={submit}><Plus size={16} /> {busy ? "Creating..." : "Create business & continue"}</button><button className="text-action create-store-dashboard" onClick={() => navigate("/dashboard")}>Continue to dashboard</button></section>{cameraOpen && <LiveCameraCapture title="KYC selfie" onConfirm={(file) => { setSelfie(URL.createObjectURL(file)); }} onClose={() => setCameraOpen(false)} />}</main>;
}
