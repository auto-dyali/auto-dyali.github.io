# AUTO D — Preuves de migration sur STAGING (11 décembre 2026)

Ces fichiers sont les **sauvegardes de l'état avant migration** produites
automatiquement par `scripts/psql-write-staging.sh` lors de l'application
des migrations B-02 et B-03 sur le projet **Staging**
(`yocufscgninxiihwiepa`).

| Fichier | Migration appliquée | État capturé |
|---|---|---|
| `20261211144023_avant_20261211090000_refund_pos_sale_role_guard.txt` | B-02 (1ᵉʳ passage) | policies restrictives, fonction `refund_pos_sale`, type de `products.stock` |
| `20261211144230_avant_20261211090000_refund_pos_sale_role_guard.txt` | B-02 (2ᵉ passage) | idem + valeur du stock de chaque produit |
| `20261211144317_avant_20261211091500_products_stock_numeric.txt` | B-03 | idem |
| `20261211144443_avant_20261211090000_refund_pos_sale_role_guard.txt` | B-02 (3ᵉ passage, durcissement ACL) | idem |
| `20261211144448_avant_20261211091500_products_stock_numeric.txt` | B-03 (2ᵉ passage) | idem |

> Aucun secret n'y figure : le mot de passe du pooler n'est jamais affiché
> (il est lu dans `~/.pgpass` et masqué par le script). Ces fichiers ne
> contiennent que des métadonnées de schéma et les valeurs de stock des
> produits de test de Staging.

## Rollbacks associés

- `supabase/rollbacks/auto-d/20261211090000_refund_pos_sale_role_guard.sql`
- `supabase/rollbacks/auto-d/20261211091500_products_stock_numeric.sql`
