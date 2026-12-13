"use client";

import { useRef } from "react";

/** Stitched button with a slight magnetic pull and a pucker ripple where it is pressed. */
export function StitchButton({ variant = "", className = "", children, onClick, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "" | "light" | "gold" | "cobalt" }) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={ref}
      className={`stitch ${variant ? `stitch-${variant}` : ""} ${className}`}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.12}px, ${(e.clientY - r.top - r.height / 2) * 0.18}px)`;
      }}
      onPointerLeave={(e) => (e.currentTarget.style.transform = "")}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const p = document.createElement("span");
        const size = Math.max(r.width, r.height) * 2.2;
        p.className = "pucker";
        Object.assign(p.style, { left: `${e.clientX - r.left}px`, top: `${e.clientY - r.top}px`, width: `${size}px`, height: `${size}px` });
        e.currentTarget.appendChild(p);
        window.setTimeout(() => p.remove(), 650);
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </button>
  );
}
