import type { ReactNode } from "react";

interface BdiProps {
  children: ReactNode;
  className?: string;
  dir?: "ltr" | "rtl" | "auto";
}

/**
 * Bi-directional isolate wrapper for mixed Hebrew/English strings
 * (emails, filenames, URLs, Latin tech terms, version numbers, dates).
 */
export function Bdi({ children, className, dir = "auto" }: BdiProps) {
  return (
    <bdi dir={dir} className={className}>
      {children}
    </bdi>
  );
}
