import { languageOptions } from "./bridge";
import refresh from "../../assets/lucide-refresh-ccw.svg?no-inline";

export type Option = readonly [value: string, label: string];
export const namedOptions = (names: string[]): Option[] => names.map((name) => [name, name]);

export function Picker({ id, label, value, options, onChange, disabled, language = false }: {
  id: string;
  label: string;
  value: string;
  options?: readonly Option[];
  onChange: (value: string) => void;
  disabled?: boolean;
  language?: boolean;
}) {
  const choices = language ? languageOptions : options ?? [];
  const missing = !choices.some(([key]) => key === value);
  return <label className="field field--inset" htmlFor={id}>
    <span>{label}</span>
    <select id={id} data-ui={id} value={value} title={choices.find(([key]) => key === value)?.[1] ?? value}
      disabled={disabled} onChange={event => onChange(event.target.value)}>
      {missing && <option value={value} disabled>{value || (language ? "Select a language" : "Select a device")}</option>}
      {choices.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
  </label>;
}

export function RefreshButton({ id, label, disabled, onClick }: {
  id: string;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button className="icon-button" data-ui={id} aria-label={label}
      title={label} disabled={disabled} onClick={onClick}>
      <img src={refresh} alt="" />
    </button>
  );
}
