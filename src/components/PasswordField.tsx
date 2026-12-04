import { useId, useState, type InputHTMLAttributes, type KeyboardEvent } from "react";
import { Eye, EyeOff } from "lucide-react";

type PasswordFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type"> & {
  id?: string;
  label: string;
  hint?: string;
};

export function PasswordField({ id, label, hint, ...inputProps }: PasswordFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [revealed, setRevealed] = useState(false);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Enter" || event.key === " ") setRevealed(true);
  }

  function handleKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Enter" || event.key === " ") setRevealed(false);
  }

  return (
    <div className="field password-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="password-input-control">
        <input {...inputProps} id={inputId} type={revealed ? "text" : "password"} />
        <button
          className="password-visibility-button"
          type="button"
          aria-label={`${revealed ? "Hide" : "Show"} ${label.toLowerCase()} while pressed`}
          aria-pressed={revealed}
          onPointerDown={(event) => {
            event.preventDefault();
            setRevealed(true);
          }}
          onPointerUp={() => setRevealed(false)}
          onPointerCancel={() => setRevealed(false)}
          onPointerLeave={() => setRevealed(false)}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onBlur={() => setRevealed(false)}
          onContextMenu={(event) => event.preventDefault()}
        >
          {revealed
            ? <EyeOff size={17} aria-hidden="true" />
            : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
      {hint && <small className="field-hint">{hint}</small>}
    </div>
  );
}
