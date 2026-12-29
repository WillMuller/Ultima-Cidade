// Menu do jogo: um poste com placas de estrada reaproveitadas.
// Tela larga: placas em seta, empilhadas no poste. Celular: placas em pé,
// lado a lado na beira da estrada. As cores seguem a sinalização brasileira.
import { Castle, Hammer, Shield, ShoppingBag, Swords, Users, type LucideIcon } from "lucide-react";

export type Secao = "cidade" | "construir" | "defesa" | "pessoas" | "comercio" | "heroi";

export const SECOES: Record<Secao, { label: string; icon: LucideIcon; cor: string; tinta: string }> = {
  cidade: { label: "Cidade", icon: Castle, cor: "#0e5a3c", tinta: "#f1f3ea" }, // verde: localidades
  construir: { label: "Construir", icon: Hammer, cor: "#e8862a", tinta: "#1d1a08" }, // laranja: obras
  defesa: { label: "Defesa", icon: Shield, cor: "#a5271b", tinta: "#f1f3ea" }, // vermelha: proibição
  pessoas: { label: "Pessoas", icon: Users, cor: "#1f5c9e", tinta: "#f1f3ea" }, // azul: serviços
  comercio: { label: "Comércio", icon: ShoppingBag, cor: "#6e4223", tinta: "#f1f3ea" }, // marrom: atrativos
  heroi: { label: "Herói", icon: Swords, cor: "#f1f3ea", tinta: "#1c201f" }, // branca: rodovia
};
export const ORDEM = Object.keys(SECOES) as Secao[];

export interface Aviso {
  curto: string;
  texto: string;
}

export function Placas({
  active,
  open,
  right,
  avisos,
  onPick,
}: {
  active: Secao | null;
  /** Com painel aberto, o poste encosta na gaveta e mostra só os ícones. */
  open: boolean;
  right: number;
  avisos: Partial<Record<Secao, Aviso>>;
  onPick: (secao: Secao) => void;
}) {
  return (
    <nav
      className="placas"
      data-open={open}
      style={{ "--recuo": `${right}px` } as React.CSSProperties}
      aria-label="Painéis do jogo"
    >
      <span className="poste" aria-hidden />
      {ORDEM.map((id, i) => {
        const { label, icon: Icon, cor, tinta } = SECOES[id];
        const aviso = avisos[id];
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active === id}
            aria-label={aviso ? `${label}: ${aviso.texto}` : label}
            title={`${aviso ? aviso.texto : label} (tecla ${i + 1})`}
            onClick={() => onPick(id)}
            className="placa-menu font-display"
            style={{ "--cor": cor, "--tinta": tinta } as React.CSSProperties}
          >
            <Icon className="icone" aria-hidden />
            <span className="nome">{label}</span>
            {aviso && (
              <span className="aviso" aria-hidden>
                <span>{aviso.curto}</span>
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
