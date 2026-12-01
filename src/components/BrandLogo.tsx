import React from "react";

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
}

export function BrandLogo({ size = 22, showWordmark = true }: BrandLogoProps) {
  return (
    <div className="inline-flex items-center gap-2 select-none shrink-0">
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="0.75"
          y="0.75"
          width="30.5"
          height="30.5"
          rx="6.25"
          fill="#FFFFFF"
          stroke="#E4E4E7"
          strokeWidth="1.5"
        />
        <path
          d="M8.5 7.5H11V24.5H8.5"
          stroke="#18181B"
          strokeWidth="1.75"
          strokeLinecap="square"
        />
        <rect x="10" y="7.5" width="2.25" height="17" fill="#18181B" />
        <path
          d="M12.75 16L21.25 7.5H24L15.6 16L24 24.5H21.25L12.75 16Z"
          fill="#18181B"
        />
        <rect x="22.75" y="14.75" width="2.5" height="2.5" rx="0.5" fill="#2563EB" />
      </svg>
      {showWordmark && (
        <span className="text-[15px] font-semibold tracking-tight text-[#18181B] leading-none">
          Kerno
        </span>
      )}
    </div>
  );
}
