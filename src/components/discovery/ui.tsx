import type { ButtonHTMLAttributes, ReactNode } from "react";
export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "platform" | "quiet" | "choice";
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
  return (
    <span aria-hidden="true" className={`service-mark ${platform}`}>
      {platform === "spotify" ? (
        <>
          <svg width="24" height="24" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="12" fill="currentColor" />
            <g fill="none" stroke="#101010" strokeLinecap="round">
              <path strokeWidth="2.2" d="M4.6 8.3c4.6-1.4 10.7-1.2 15 1.2" />
              <path strokeWidth="1.85" d="M5.5 12c4.3-1.2 8.7-1 12.6 1.1" />
              <path strokeWidth="1.5" d="M6.2 15.6c3.7-1 7.2-.9 10.6.95" />
            </g>
          </svg>
          Spotify
        </>
      ) : (
        <>
          <svg width="17" height="20" viewBox="0 0 17 20" fill="currentColor">
            <path d="M12.7 0c.1 2.4-1.7 4.6-4.1 4.7C8.4 2.6 10.4.2 12.7 0ZM16.3 6.8c-3.3 2-3.1 6.2.5 7.7-.9 2.4-2.6 5.3-4.5 5.3-1.3 0-2.1-.8-3.6-.8s-2.3.8-3.5.8C3 19.8 0 14.5 0 10.5 0 7.3 2.2 5 5 5c1.4 0 2.8 1 3.7 1 1 0 2.5-1.1 4-1.1 1.6 0 2.9.7 3.6 1.9Z" />
          </svg>
          Music
        </>
      )}
    </span>
  );
}
