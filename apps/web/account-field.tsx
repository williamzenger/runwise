import { useId, useState, type ComponentProps } from "react";
import { CircleAlert } from "lucide-react";

function hint(input: HTMLInputElement) {
  const v = input.validity;
  if (v.valid) return "";
  if (input.type === "email") {
    if (v.valueMissing)
      return input.autocomplete === "email"
        ? "Enter your email address."
        : "Enter the member’s email address.";
    return "Use an email like name@company.com.";
  }
  if (v.tooShort) return "Use at least " + input.minLength + " characters.";
  if (input.name === "organisation") return "Enter your company name.";
  if (input.name === "confirm") return "Confirm your password.";
  return input.autocomplete === "new-password" ? "Enter a new password." : "Enter your password.";
}

export function AccountField({
  label,
  fieldError,
  ...props
}: ComponentProps<"input"> & { label?: string; fieldError?: string }) {
  const id = useId();
  const [validation, setMessage] = useState("");
  const message = validation || fieldError;
  return (
    <div className={"accountField" + (label ? "" : " grow")}>
      {label && <label htmlFor={id}>{label}</label>}
      <input
        {...props}
        id={id}
        className="inp"
        pattern={props.type === "email" ? ".+@.+[.].+" : undefined}
        placeholder={props.placeholder ?? (props.type === "email" ? "name@company.com" : undefined)}
        aria-invalid={!!message}
        aria-describedby={message ? id + "-hint" : undefined}
        onInvalid={(event) => {
          event.preventDefault();
          const field = event.currentTarget;
          setMessage(hint(field));
          if (field === field.form?.querySelector(":invalid")) field.focus();
        }}
        onInput={(event) => {
          if (message) setMessage(hint(event.currentTarget));
        }}
      />
      {message && (
        <div className="fieldHint" id={id + "-hint"} role="alert">
          <CircleAlert size={14} aria-hidden="true" />
          {message}
        </div>
      )}
    </div>
  );
}
