"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Écran 1 de la maquette — Splash / Chargement.
 * Barre de progression animée puis redirection réelle vers /connexion.
 */
export default function SplashPage() {
  const router = useRouter();
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const duration = 2400;
    const timer = window.setInterval(() => {
      const value = Math.min(100, Math.round(((Date.now() - startedAt) / duration) * 100));
      setProgress(value);
      if (value >= 100) {
        window.clearInterval(timer);
        router.replace("/connexion/");
      }
    }, 24);
    return () => window.clearInterval(timer);
  }, [router]);

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#111514] [padding-top:env(safe-area-inset-top)] [padding-bottom:env(safe-area-inset-bottom)]">
      {/* Fond garage : scène CSS (photo à substituer plus tard) */}
      <SceneGarage />
      <div className="apparaitre relative z-10 mt-auto mb-8 w-56 px-3 sm:mb-10 sm:w-72">
        <p className="mb-1 text-center text-[11px] font-bold uppercase tracking-[0.42em] text-[#C6AA78]">
          Auto Dyali
        </p>
        <p className="mb-2 text-center text-[9px] font-medium uppercase tracking-[0.3em] text-[#A7AEA8]/80">
          Chargement sécurisé
        </p>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-gradient-to-r from-[#a98f5f] via-[#c6aa78] to-[#e2cda0] transition-[width] duration-75" style={{ width: `${progress}%` }} />
        </div>
        <p role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Chargement" className="titre-or mt-2 text-center text-3xl font-extrabold tabular-nums">
          {progress}%
        </p>
      </div>

    </main>
  );
}

/** Scène garage dessinée en CSS (silhouette voiture sur pont élévateur, halos dorés). */
function SceneGarage() {
  const basePath = process.env.NEXT_PUBLIC_SITE_BASE_PATH ?? "";
  return (
      <div aria-hidden className="splash-bg absolute inset-0 overflow-hidden bg-[#111514]">
      {/* Liseré champagne haut — signature discret */}
      <div className="absolute inset-x-0 top-0 z-10 h-px bg-gradient-to-r from-transparent via-[#C6AA78]/45 to-transparent" />
      <picture className="absolute inset-0 block h-full w-full">
        <source media="(max-width: 768px)" srcSet={`${basePath}/images/backgrounds/splash-mobile.webp`} />
        <img src={`${basePath}/images/backgrounds/splash.webp`} alt="" className="splash-art absolute inset-0 h-full w-full object-cover object-center" />
      </picture>
      <div
        className="absolute inset-0 bg-[#111514]/10"
        style={{
          backgroundImage:
            "linear-gradient(180deg, rgba(17,21,20,.10), rgba(10,13,12,.44)), radial-gradient(120% 90% at 50% 0%, rgba(198,170,120,.06), rgba(8,11,10,.32))",
        }}
      />
      {/* halos dorés */}
      <div
        className="absolute -top-24 right-0 h-[32rem] w-[32rem] rounded-full blur-3xl opacity-20"
        style={{ background: "radial-gradient(circle,#C6AA78,transparent 65%)" }}
      />
      <div
        className="absolute bottom-0 left-1/2 h-72 w-[36rem] -translate-x-1/2 blur-3xl opacity-15"
        style={{ background: "radial-gradient(circle,#D8DAD5,transparent 70%)" }}
      />
      {/* reflets sol */}
      <div className="absolute bottom-0 h-1/3 w-full opacity-30"
        style={{ background: "linear-gradient(180deg,rgba(198, 170, 120,.25),transparent)" }} />
    </div>
  );
}
