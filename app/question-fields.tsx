import type { ComponentProps, ReactNode } from "react";

type Option<Value extends string> = {
  value: Value;
  label: string;
  description?: string;
};

export function ChoiceField<Value extends string>({
  name, legend, options, selected, onChange, error, hint, variant = "stack",
}: {
  name: string;
  legend: string;
  options: readonly Option<Value>[];
  selected: Value | null;
  onChange: (value: Value) => void;
  error?: string;
  hint?: string;
  variant?: "stack" | "inline" | "goals";
}) {
  const describedBy = [hint && name + "-hint", error && name + "-error"].filter(Boolean).join(" ");
  return (
    <fieldset className="question" id={name}>
      <legend>{legend}</legend>
      {hint && <p className="field-hint" id={name + "-hint"}>{hint}</p>}
      <div className={"choices choices-" + variant}>
        {options.map((option) => (
          <label className="choice" key={option.value}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected === option.value}
              onChange={() => onChange(option.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy || undefined}
            />
            <span>
              <span className="choice-label">{option.label}</span>
              {option.description && <span className="choice-description">{option.description}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && <p className="field-error" id={name + "-error"}>{error}</p>}
    </fieldset>
  );
}

export function TextField({
  name, label, optional, hint, error, prefix, ...input
}: Omit<ComponentProps<"input">, "id" | "className"> & {
  name: string;
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string;
  prefix?: ReactNode;
}) {
  const describedBy = [hint && name + "-hint", error && name + "-error"].filter(Boolean).join(" ");
  return (
    <div className="question">
      <label className="field-label" htmlFor={name}>
        {label}
        {optional && <span className="optional">Optional</span>}
      </label>
      {hint && <p className="field-hint" id={name + "-hint"}>{hint}</p>}
      <div className={prefix ? "text-input with-prefix" : "text-input"}>
        {prefix && <span aria-hidden="true">{prefix}</span>}
        <input {...input} name={name} id={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy || undefined} />
      </div>
      {error && <p className="field-error" id={name + "-error"}>{error}</p>}
    </div>
  );
}
