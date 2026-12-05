/*
 * A plain, transparent container. Surfaces used to be drawn with the React Bits
 * GlassSurface; the glass is gone, so this keeps the same wrapper markup and the
 * sizes callers pass while painting nothing at all.
 */
const size = (value) => (typeof value === "number" ? `${value}px` : value);

export default function Glass({ children, radius = 24, width = "100%", height = "auto", className = "", style }) {
  return (
    <div
      className={`glass-card ${className}`.trim()}
      style={{ width: size(width), height: size(height), borderRadius: size(radius), ...style }}
    >
      <div className="glass-card__inner">{children}</div>
    </div>
  );
}
