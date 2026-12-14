// Icône d'un avantage (confiance, points forts) : les émojis enregistrés dans les boutiques
// (📦 🔒 ⚡…) faisaient « généré par IA » ; ils sont rendus en icônes sobres à trait fin.
// Une image (URL) reste une image ; un émoji sans équivalent prend l'étincelle (jamais de pastille vide).
import { Package, Lock, RotateCcw, MessageCircle, MonitorSmartphone, Zap, Truck, BadgeCheck, Star, Leaf, Gift, Clock, Phone, Heart, ShieldCheck, CreditCard, MapPin, Sparkles, Gem, type LucideIcon } from "lucide-react";

const ICONES: [RegExp, LucideIcon][] = [
  [/📦|🛍/, Package], [/🔒|🔐/, Lock], [/↩|🔄|🔁/, RotateCcw], [/💬|📩|✉/, MessageCircle],
  [/💻|🖥/, MonitorSmartphone], [/⚡/, Zap], [/🚚|🚛|🛵/, Truck], [/✅|✔|🏅|🎖/, BadgeCheck], [/⭐|🌟/, Star], [/🌿|🌱|🍃/, Leaf],
  [/🎁/, Gift], [/⏱|⏰|🕒/, Clock], [/📞|📱/, Phone], [/❤|💖|💝/, Heart], [/🛡/, ShieldCheck],
  [/💳|💰|💵/, CreditCard], [/📍/, MapPin], [/💎|💍/, Gem], [/✨/, Sparkles],
];
const EMOJI = /\p{Extended_Pictographic}/u;

export function IconeAvantage({ icone, taille = 22, couleur }: { icone?: string | null; taille?: number; couleur?: string }) {
  const v = (icone ?? "").trim();
  if (!v) return null;
  if (/^(https?:|\/|data:image)/.test(v)) return <img src={v} alt="" style={{ width: taille, height: taille, objectFit: "contain" }} />;
  const Icone = ICONES.find(([re]) => re.test(v))?.[1];
  if (Icone) return <Icone size={taille} strokeWidth={1.6} color={couleur} aria-hidden />;
  return EMOJI.test(v) ? <Sparkles size={taille} strokeWidth={1.6} color={couleur} aria-hidden /> : <span aria-hidden>{v}</span>;
}
