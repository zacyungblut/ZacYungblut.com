import type { ButtonHTMLAttributes, ReactNode } from "react";
export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "platform";
}) {
  return (
    <button {...props} className={`d-button d-button-${variant} ${className}`}>
      {children}
    </button>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="d-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Note({ children }: { children: ReactNode }) {
  return <p className="d-note">{children}</p>;
}
export function PlatformMark({ platform }: { platform: "spotify" | "apple" }) {
  return platform === "spotify" ? (
    <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#1ed760" />
      <g fill="none" stroke="#142219" strokeWidth="1.5" strokeLinecap="round">
        <path d="M5 9c4-2 10-1 14 1M6 12c4-1 8-1 12 1M7 15c3-1 6-1 9 1" />
      </g>
    </svg>
  ) : (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M18 3v13a3 3 0 1 1-2-2.83V7l-7 1.5V18a3 3 0 1 1-2-2.83V5.5z" />
    </svg>
  );
}
