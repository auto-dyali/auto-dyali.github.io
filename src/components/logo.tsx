"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Logo AUTO DYALI — utilise le logo personnalisé du thème si présent,
 * sinon le logo par défaut.
 */
export function Logo({
  className,
  compact = false,
  src,
}: {
  className?: string;
  compact?: boolean;
  src?: string | null;
}) {
  const basePath = process.env.NEXT_PUBLIC_SITE_BASE_PATH ?? "";
  const fallback = `${basePath}/images/branding/logo.webp`;
  const [themeLogo, setThemeLogo] = useState<string | null>(null);

  useEffect(() => {
    const read = () => {
      const v = getComputedStyle(document.documentElement)
        .getPropertyValue("--theme-logo-url")
        .trim()
        .replace(/^["']|["']$/g, "");
      setThemeLogo(v || null);
    };
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    return () => obs.disconnect();
  }, []);

  const finalSrc = src || themeLogo || fallback;
  return (
    <div className={cn("flex flex-col items-center select-none", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={finalSrc} alt="AUTO DYALI" className={cn("object-contain", compact ? "h-10 w-10" : "h-32 w-32")} style={{ height: compact ? "2.5rem" : "var(--theme-logo-size, 8rem)", width: "auto" }} />
      {!compact && (
        <span className="text-[9px] tracking-[0.3em] uppercase text-[#A7B7A8]/80 mt-2">
          Votre partenaire automobile de confiance
        </span>
      )}
    </div>
  );
}
