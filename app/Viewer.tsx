export function Viewer({ src, ratio }: { src: string; ratio: string }) {
  // The browser handles display scaling. Keep the iframe and its panel in CSS pixels.
  return (
    <div className="viewer" style={{ aspectRatio: ratio }}>
      <iframe
        title="Live Notte browser"
        src={src}
        allow="clipboard-read; clipboard-write"
        style={{ border: 0, display: "block", width: "100%", height: "100%" }}
      />
    </div>
  );
}
