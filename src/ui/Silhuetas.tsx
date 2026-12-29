// Silhuetas das armas, de perfil, como estêncil pintado numa chapa.
import type { ReactNode } from "react";
import { Lightbulb, Zap } from "lucide-react";
import type { GunId, MountId } from "../arsenal";

const GUN: Record<GunId, ReactNode> = {
  carabina: (
    <>
      <path d="M1 17.5 13 9.5q2-1.3 4.5-1.3H30V13H21l-3.2 1.6q-1.4.7-2.4 1.9L11 21.5H3.5Q1 21.5 1 19Z" />
      <path d="M29 8.4h33v2.3H29zM31 11.4h16v2H31zM59.5 6.6h1.6v2h-1.6z" />
      <path d="M20.5 13.4h7.6l-1.1 3.4q-.6 1.9-2.6 1.9t-2.5-1.9Zm2 1.3.8 2q.3.7 1.1.7t1.1-.7l.7-2Z" fillRule="evenodd" />
    </>
  ),
  escopeta: (
    <>
      <path d="M1 18 13 9.8q2-1.3 4.5-1.3H31v5.6H21.5l-3.6 1.8L11.5 22H3.5Q1 22 1 19.5Z" />
      <path d="M29 6.6h27v3.1H29zM29 10.4h27v3.1H29z" />
      <path d="M34 14.2h13.5q1.5 0 1.5 1.4v.8q0 1.5-1.5 1.5H35.500q-1.500 0-1.500-1.500Z" />
      <path d="M21.500 14.600h6l-1 3q-.500 1.500-2 1.500t-2-1.500Z" />
    </>
  ),
  besta: (
    <>
      <path d="M1 15.500 12 10h34v4H22l-2.500 5.500h-4l1.500-4.500-5 .800L6 19.500H2.500Q1 19.500 1 18Z" />
      <path d="M12 7.600h47l-3-2h3.500l3.500 2.900-3.500 2.900H56l3-2H12Z" />
      <path d="M44 1.500q9 3.500 9 10.500t-9 10.500l-1-1.800q6.700-3.200 6.700-8.700T43 3.300Z" />
      <path d="M43.200 2.500 31.500 11.500l11.700 9.900.800-.900-10.500-9L44 3.500Z" />
    </>
  ),
  metralhadora: (
    <>
      <path d="M1 9h9l2-2h23v8H22l-2 6h-5l1.500-6H11L9 16.500H1Z" />
      <path d="M35 8.500h13v4.500H35zM48 9.700h15v2H48zM60 8.300h1.700v1.600H60z" />
      <circle cx="28.500" cy="17.500" r="4.800" />
      <path d="M50 12.500h2l3 9.500h-2.200ZM48.500 12.500h2L47.700 22h-2.200Z" />
    </>
  ),
  granadas: (
    <>
      <path d="M1 17 12 9.500h12v5.200h-4.500l-1.800 6.800h-4.500l1.600-6-3.300.800L8 21H3.500Q1 21 1 18.500Z" />
      <rect x="22" y="4.500" width="13" height="14" rx="3" />
      <path d="M25.500 4.500h1.300v14h-1.300zM30.200 4.500h1.300v14h-1.300z" className="vazado" />
      <path d="M35 7.500h26q1.500 0 1.500 1.500v4.500q0 1.500-1.500 1.500H35zM41 15h3v5h-3z" />
    </>
  ),
};
export function Arma({ id, className }: { id: GunId; className?: string }) {
  return (
    <svg viewBox="0 0 64 24" className={`arma ${className ?? ""}`} fill="currentColor" aria-hidden>
      {GUN[id]}
    </svg>
  );
}

/** Armas fixas da muralha. */
export function Peca({ id, className }: { id: MountId; className?: string }) {
  if (id === "holofote") return <Lightbulb className={className} aria-hidden />;
  if (id === "cerca") return <Zap className={className} aria-hidden />;
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      {id === "ninho" ? (
        <>
          <path d="M3 9h8l1-1h9v1.500h-9V11H9l-1.200 3.500H5.500L6.500 11H3Z" />
          <path d="M2 17q0-2 2-2h3q1 0 1.500.700Q9 15 10 15h4q1 0 1.500.700Q16 15 17 15h3q2 0 2 2t-2 2H4q-2 0-2-2Z" />
        </>
      ) : (
        <>
          <path d="m3.200 13.200 14.600-8.400 2.700 4.700L8 16.700q-2.600 1.500-4.300-.800-1.200-1.700-.500-2.700Z" />
          <path d="M12 12.500a4.200 4.200 0 1 1 0 8.400 4.200 4.200 0 0 1 0-8.400Zm0 2.600a1.600 1.600 0 1 0 0 3.200 1.600 1.600 0 0 0 0-3.200Z" fillRule="evenodd" />
        </>
      )}
    </svg>
  );
}
