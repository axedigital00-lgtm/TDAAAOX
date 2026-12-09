
import { useT } from "@/components/I18nProvider";/**
 * App icons — style macOS/iOS squircle
 * Chaque icône = fond gradient + glyphe SVG blanc précis
 */

interface IconProps {
  size?: number;
  className?: string;
}

// ─── Squircle helper (clip-path interne) ─────────────────────────────────────
// On utilise rx/ry élevés sur rect pour simuler le squircle Apple

// ─── Stella ──────────────────────────────────────────────────────────────────────
export function IconAxia({ size = 32 }: IconProps) {
  const t = useT();
  return (
    <div
      style={{
        width: size, height: size, borderRadius: "9999px", overflow: "hidden",
        border: "2px solid white", boxShadow: "0 2px 10px rgba(17,17,17,0.35)",
        flexShrink: 0,
      }}
    >
      <img src="/brand/axia-mark.png" alt={t("Stella")} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    </div>
  );
}



