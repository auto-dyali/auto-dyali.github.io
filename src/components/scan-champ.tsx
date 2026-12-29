"use client";

import { useEffect, useRef, useState } from "react";
import { ScannerCamera } from "@/components/scanner-camera";

/**
 * Champ de scan professionnel (POS, Stock, Catalogue).
 *
 * Sources : douchette USB/Bluetooth HID, caméra, saisie manuelle.
 * Formats : EAN-13/8, UPC-A/E, Code 128/39/93, ITF, QR (contenu conservé).
 */

/** Bip court fiable (Web Audio API, aucun fichier externe). */
export function bip(type: "ok" | "erreur" = "ok") {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "square";
    osc.frequency.value = type === "ok" ? 1800 : 320;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(type === "ok" ? 0.18 : 0.12, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (type === "ok" ? 0.12 : 0.22));
    osc.start(now);
    osc.stop(now + (type === "ok" ? 0.13 : 0.24));
    osc.onended = () => { void ctx.close().catch(() => undefined); };
  } catch {
    /* repli silencieux : indication visuelle gérée par l'appelant */
  }
}

export function ScanChamp({
  onCode,
  placeholder = "Scanner ou saisir un code…",
  compact = false,
  long = false,
}: {
  onCode: (code: string) => void;
  placeholder?: string;
  compact?: boolean;
  /** Champ large documenté (ex. barre SCAN du POS) : lève le plafond compact 151 px. */
  long?: boolean;
}) {
  const champRef = useRef<HTMLInputElement>(null);
  const dernierCodeRef = useRef<{ code: string; t: number } | null>(null);
  // L'écouteur HID global est enregistré une seule fois (montage) : il doit
  // toujours appeler le `onCode` COURANT, sinon une lecture réalisée avant la
  // fin du chargement du catalogue utiliserait un gestionnaire obsolète
  // (produits vides → code « inconnu » à tort).
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  });
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [camOuverte, setCamOuverte] = useState(false);

  function afficherCode(code: string) {
    if (champRef.current) champRef.current.value = code;
  }

  function normaliser(valeur: string) {
    const brut = valeur.trim();
    if (!brut) return "";
    // conserver le contenu réel (QR/URL/alphanum) ; ne retirer que les contrôles
    return brut.replace(/[\r\n\t]/g, "").trim();
  }

  /** Traite le code : anti-doublon, bip, renvoie au parent. */
  function traiter(valeur: string, source: "manuel" | "douchette" | "camera" = "manuel") {
    const propre = normaliser(valeur);
    if (!propre) {
      setErreur(null);
      setInfo("Aucun code détecté — ouverture de la caméra…");
      setCamOuverte(true);
      return;
    }
    const maintenant = Date.now();
    const dernier = dernierCodeRef.current;
    if (dernier && dernier.code === propre && maintenant - dernier.t < 1500) {
      setInfo("Double lecture ignorée.");
      return;
    }
    dernierCodeRef.current = { code: propre, t: maintenant };
    setErreur(null);
    setInfo(source === "camera" ? "Code lu par caméra." : source === "douchette" ? "Code lu par douchette." : "Code pris en compte.");
    afficherCode(propre);
    onCodeRef.current(propre);
    bip("ok");
    champRef.current?.focus();
    champRef.current?.select();
  }

  function codeCamera(code: string) {
    setCamOuverte(false);
    traiter(code, "camera");
  }

  /* ---------------------------------------------------------------
   * Écouteur GLOBAL douchette HID : burst rapide de touches + Enter/Tab.
   * Ne capture pas quand le focus est dans un champ de saisie (saisie humaine).
   * --------------------------------------------------------------- */
  useEffect(() => {
    let tampon = "";
    let dernierTemps = 0;
    let minuteur: number | undefined;

    function vider() {
      tampon = "";
      window.clearTimeout(minuteur);
    }

    function onClavier(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const cible = e.target as HTMLElement | null;
      const tag = cible?.tagName;
      const role = cible?.getAttribute?.("role");
      const editable = !!cible && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (cible as HTMLElement).isContentEditable || role === "textbox" || role === "combobox");
      // Dans notre propre champ, on laisse le onKeyDown local gérer Enter.
      const dansNotreChamp = cible === champRef.current;

      if (e.key === "Enter" || e.key === "Tab") {
        if (tampon.length >= 4) {
          e.preventDefault();
          const code = tampon;
          vider();
          afficherCode(code);
          traiter(code, "douchette");
          return;
        }
        // pas de scan en cours : laisser le champ/local gérer normalement
        if (dansNotreChamp) return;
        vider();
        return;
      }

      // Si l'utilisateur tape dans un autre champ, ne pas interférer.
      if (editable && !dansNotreChamp) {
        vider();
        return;
      }
      // Dans notre champ, les caractères sont saisis normalement ; le buffer HID
      // n'est utilisé que hors champ. On ne capture donc que hors saisie.
      if (dansNotreChamp) return;

      if (e.key.length === 1) {
        const maintenant = Date.now();
        // burst rapide = douchette ; si trop lent, on repart d'un nouveau buffer
        if (tampon && maintenant - dernierTemps > 80) {
          tampon = "";
        }
        dernierTemps = maintenant;
        tampon += e.key;
        afficherCode(tampon);
        window.clearTimeout(minuteur);
        minuteur = window.setTimeout(() => {
          // certains lecteurs n'envoient pas Enter : si buffer assez long et très rapide, on accepte
          if (tampon.length >= 8) {
            const code = tampon;
            vider();
            traiter(code, "douchette");
          } else {
            vider();
          }
        }, 120);
      }
    }

    document.addEventListener("keydown", onClavier);
    return () => {
      document.removeEventListener("keydown", onClavier);
      window.clearTimeout(minuteur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={compact ? "" : "w-full"}>
      <div className="flex gap-1">
        <input
          ref={champRef}
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={placeholder}
          className={`champ min-h-11 flex-1 text-sm${compact ? " !w-auto min-w-0" : ""}${long ? " champ--long" : ""}`}
          aria-label="Code-barres ou QR"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              traiter((e.target as HTMLInputElement).value, "manuel");
            }
          }}
        />
        <button
          type="button"
          onClick={() => traiter(champRef.current?.value ?? "", "manuel")}
          title="Valider le code saisi, ou ouvrir la caméra si vide"
          className={`min-h-11 shrink-0 rounded-lg bg-[#8FB59B] font-bold text-[#252D2D] ${compact ? "px-2 text-xs" : "px-4 text-sm"}`}
        >
          Scanner
        </button>
        <button
          type="button"
          onClick={() => { setErreur(null); setInfo("Ouverture de la caméra…"); setCamOuverte(true); }}
          title="Lire un code-barres ou un QR avec la caméra"
          aria-label="Scanner avec la caméra"
          className={`min-h-11 min-w-11 shrink-0 rounded-lg border border-[#8FB59B]/40 text-[#DFE7E2] ${compact ? "px-2 text-xs" : "px-3 text-sm"}`}
        >
          📷
        </button>
      </div>
      {erreur && <p role="alert" className="mt-1 text-xs text-[#C5716B]">{erreur}</p>}
      {info && <p role="status" className="mt-1 text-xs text-[#8DA298]">{info}</p>}

      {camOuverte && (
        <ScannerCamera onCode={codeCamera} fermer={() => { setCamOuverte(false); champRef.current?.focus(); }} />
      )}
    </div>
  );
}
