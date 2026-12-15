import { useEffect, useRef, useState } from "react";
import { Camera, Check, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";

type Props = {
  title: string;
  onConfirm: (file: File) => void;
  onClose: () => void;
  unavailableMessage?: string;
  requireUserFacingCamera?: boolean;
  cameraFacingMode?: "user" | "environment";
};

export default function LiveCameraCapture({ title, onConfirm, onClose, unavailableMessage, requireUserFacingCamera = false, cameraFacingMode = "user" }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [preview, setPreview] = useState<string>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();

  const stop = () => { streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; };
  const start = async () => {
    stop(); setReady(false); setError(undefined); setPreview(undefined);
    if (!navigator.mediaDevices?.getUserMedia) { setError(unavailableMessage || "Camera is unavailable. Use HTTPS or a camera-enabled browser."); return; }
    try {
      let stream: MediaStream;
      if (requireUserFacingCamera) {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: "user" }, width: { ideal: 720 }, height: { ideal: 960 } }, audio: false });
      } else {
        try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: cameraFacingMode }, width: { ideal: 720 }, height: { ideal: 960 } }, audio: false }); }
        catch { stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream; video.muted = true; video.playsInline = true;
      await new Promise<void>((resolve) => { const done = () => resolve(); video.addEventListener("loadedmetadata", done, { once: true }); window.setTimeout(resolve, 1500); });
      await video.play(); setReady(true);
    } catch (captureError) {
      stop();
      setError(unavailableMessage || (captureError instanceof DOMException && captureError.name === "NotAllowedError" ? "Camera permission was denied. Allow camera access and try again." : "Could not open the camera. Try another camera or browser."));
    }
  };
  useEffect(() => { void start(); return stop; }, []);
  const capture = () => {
    const video = videoRef.current; if (!video || !ready || !video.videoWidth || !video.videoHeight) return toast.error("Camera is still starting", { description: "Wait for the live preview, then try again." });
    const canvas = document.createElement("canvas"); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext("2d"); if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => { if (blob) { setPreview(URL.createObjectURL(blob)); stop(); } }, "image/jpeg", 0.9);
  };
  const confirm = async () => { if (!preview) return; const response = await fetch(preview); const blob = await response.blob(); onConfirm(new File([blob], "live-selfie.jpg", { type: "image/jpeg" })); onClose(); };
  return <div className="camera-modal"><div className="camera-panel"><div className="camera-panel-head"><div><p className="eyebrow">LIVE CAMERA ONLY</p><h2>{title}</h2></div><button className="icon-button" onClick={() => { stop(); onClose(); }}><X size={18} /></button></div>{preview ? <img className="live-camera captured-preview" src={preview} alt="Captured live preview" /> : <video ref={videoRef} className="live-camera" autoPlay playsInline muted />}{error && <p className="camera-error">{error}</p>}<p className="camera-note">{preview ? "Review this live picture before confirming." : "Keep your face in frame. Gallery uploads are disabled."}</p><div className="camera-actions">{preview ? <><button className="outline-button" onClick={() => void start()}><RotateCcw size={16} /> Retake</button><button className="primary-button" onClick={() => void confirm()}><Check size={16} /> Confirm</button></> : <button className="primary-button full-button" disabled={!ready} onClick={capture}><Camera size={17} /> {ready ? "Capture live picture" : "Starting camera..."}</button>}</div></div></div>;
}
