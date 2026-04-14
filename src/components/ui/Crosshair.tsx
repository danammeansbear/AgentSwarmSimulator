interface CrosshairProps {
  visible?: boolean;
}

export default function Crosshair({ visible = true }: CrosshairProps) {
  if (!visible) return null;

  return (
    <div className="fixed inset-0 pointer-events-none z-50 flex items-center justify-center">
      <div className="w-3 h-3 rounded-full border border-white/25" />
    </div>
  );
}
