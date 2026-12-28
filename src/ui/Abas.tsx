// Divide os painéis longos em partes, para não ter que rolar atrás das coisas.
export function Abas<T extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  items: { id: T; label: string; aviso?: boolean }[];
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="abas">
      {items.map((item) => (
        <button key={item.id} type="button" aria-pressed={value === item.id} onClick={() => onChange(item.id)}>
          {item.label}
          {item.aviso && <span className="losango h-2 w-2" title="Tem novidade aqui" />}
        </button>
      ))}
    </div>
  );
}
