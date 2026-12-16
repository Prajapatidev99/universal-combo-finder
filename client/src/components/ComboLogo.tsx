export function ComboLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="64" height="64" rx="14" fill="#000000" />
      <rect
        x="16"
        y="12"
        width="22"
        height="34"
        rx="4"
        stroke="#FFFFFF"
        strokeWidth="3"
        fill="#000000"
      />
      <rect
        x="26"
        y="18"
        width="22"
        height="34"
        rx="4"
        stroke="#FFFFFF"
        strokeWidth="3"
        fill="#000000"
      />
      <path d="M33 46H41" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
      <circle cx="27" cy="18" r="1.5" fill="#FFFFFF" />
    </svg>
  );
}
