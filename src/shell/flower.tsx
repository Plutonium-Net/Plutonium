export default function Flower({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <ellipse cx="12" cy="6.4" rx="3.2" ry="5.4" transform="rotate(45 12 12)" />
      <ellipse cx="12" cy="6.4" rx="3.2" ry="5.4" transform="rotate(135 12 12)" />
      <ellipse cx="12" cy="6.4" rx="3.2" ry="5.4" transform="rotate(225 12 12)" />
      <ellipse cx="12" cy="6.4" rx="3.2" ry="5.4" transform="rotate(315 12 12)" />
    </svg>
  )
}
