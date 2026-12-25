# ÉTUDE IA GRATUITE — MÉGA CHATBOT AUTO DYALI

**État : ÉTUDE UNIQUEMENT. AUCUN MODÈLE IA INSTALLÉ, AUCUN ABONNEMENT IA SOUSCRIT, AUCUN ACHAT.**

## 1. Solution retenue comme repli (déjà opérationnelle en Staging)

**Moteur local déterministe « AUTO DYALI règles » (`provider = 'local'`, modèle `auto-dyali-regles-v1`) :**

- Coût : **gratuit**, aucune clé API, aucun abonnement, aucun hébergement supplémentaire.
- Déjà déployé et validé en Staging : réponses sur données réelles (RLS), refus des actions sensibles, repli honnête quand les données sont absentes (« Je n'ai pas pu lire le stock réel — aucune quantité n'est inventée »), FR/AR/Darija.
- Rôle dans l'architecture : **solution de secours permanente**. Quand Ollama/Mistral est indisponible ou non configuré, l'Edge Function `chatbot-ai` répond `{ok:false, fallback:true}` et l'UI affiche un repli local explicite (« Repli local (IA indisponible) — aucune donnée inventée »). Aucun utilisateur n'est jamais laissé sans réponse.

## 2. Options pour un « vrai » modèle open source sans abonnement IA

Aucune de ces options n'a été installée ni testée ; elles sont présentées pour décision future, avec coûts d'hébergement indicatifs et limites techniques.

### A. Ollama auto-hébergé sur un serveur dédié (recommandé si un LLM réel est souhaité)

- Principe : installer Ollama (gratuit, open source) sur un petit serveur/VPS x86 exposé en **HTTPS public protégé**, renseigner `OLLAMA_BASE_URL` dans les secrets Supabase (GO séparé). Les Edge Functions Supabase (cloud) appellent cette URL ; `http://localhost:11434` d'un poste local **n'est pas joignable** depuis le cloud.
- Matériel constaté pour ce poste : MacBook Air 7,1 (2015), Intel Core i5 bi-cœur 1,6 GHz, **4 Go RAM**, macOS 15.8. **Insuffisant et inutilisable comme serveur de production** : 4 Go RAM sont très justes pour faire tourner un modèle 3B aux côtés d'OS/navigateur, et le poste n'est pas exposé publiquement de façon fiable aux Edge Functions cloud. **Aucun modèle n'est installé sur ce poste.**
- Modèles réalistes sur petit serveur (indicatif) :
  - `llama3.2:3b` (~2 Go, licence Llama) — le plus léger pertinent.
  - `qwen2.5:3b` (~1,9 Go Q4_K_M, 3,09 B paramètres, licence Qwen Research License — usage commercial à vérifier).
  - `phi3:mini` (~2,2 Go, MIT).
  - `mistral:7b` (~4,1 Go, Apache 2.0) — trop lourd pour 4 Go.
- Coût d'hébergement indicatif : petit serveur/VPS x86 avec ~4–8 Go RAM, environ **5 à 15 €/mois** selon le fournisseur (ex. type Hetzner CX11/CX22 ou équivalent), plus le temps d'administration (mises à jour, sauvegarde, reverse proxy HTTPS + authentification pour protéger l'endpoint Ollama, aucun identifiant stocké en base).
- Limite : sans endpoint HTTPS public et protégé, l'IA distante reste indisponible et le moteur local prend le relais.

### B. Mistral API (clé serveur, pay-per-use, pas d'abonnement forfait)

- Clé `MISTRAL_API_KEY` fournie dans un GO séparé, lue uniquement dans les secrets des Edge Functions.
- Tarification à l'usage (tokens), pas d'abonnement mensuel obligatoire chez Mistral (à confirmer au moment du GO selon leur grille en vigueur).
- Limite : coût variable selon volume ; clé jamais stockée en base ni exposée au frontend.

### C. Non retenu : installation locale sur le MacBook Air 4 Go

- Ollama macOS est supporté (macOS 14+, x86 CPU), l'installation via `ollama.dmg` est gratuite, mais ce poste (bi-cœur 1,6 GHz, 4 Go RAM) n'est pas dimensionné pour un serveur de production IA et n'est pas exposable de façon fiable aux Edge Functions cloud sans tunnel tiers. **Non installé, non recommandé.**

## 3. Recommandation

- Conserver le **moteur local `auto-dyali-regles-v1`** comme repli par défaut et gratuit (déjà validé en Staging, repli explicite garanti).
- Si un vrai modèle open source est requis plus tard : héberger Ollama sur un petit serveur dédié avec endpoint HTTPS protégé, puis poser `OLLAMA_BASE_URL` (et optionnellement `OLLAMA_MODEL`) via un **GO séparé** ; sans cela, le repli local reste utilisé.
- Alternative sans hébergement : Mistral avec clé `MISTRAL_API_KEY` via GO séparé (coût à l'usage).
- Aucun abonnement IA, aucun achat, aucune installation lourde sur le poste local dans cette mission.

## 4. Ce qui n'est pas fait (réservé à un GO séparé)

- Installation d'Ollama ou de tout modèle sur ce poste ou sur un serveur.
- Pose des secrets `OLLAMA_BASE_URL` / `MISTRAL_API_KEY`.
- Tout paiement lié à l'IA ou à l'hébergement.