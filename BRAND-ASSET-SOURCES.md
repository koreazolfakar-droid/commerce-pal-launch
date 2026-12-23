# Brand asset sources

The following verified assets are bundled under `src/assets/brands/`. Their geometry is preserved; white logo tiles prevent theme filters from altering their identity.

| Brand   | Bundled filename | Source                                                                                                                                                                                                                                                  |
| ------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple   | `apple.svg`      | [Simple Icons 16 vector](https://cdn.jsdelivr.net/npm/simple-icons@16.0.0/icons/apple.svg), with metadata pointing to [Apple](https://www.apple.com/)                                                                                                   |
| Samsung | `samsung.png`    | [Official logo ZIP](https://images.samsung.com/is/content/samsung/assets/global/about-us/resource/Samsung_lettermark.zip), blue transparent 1600×425 lettermark from [Samsung brand identity](https://www.samsung.com/us/about-us/brand-identity/logo/) |
| Xiaomi  | `xiaomi.svg`     | [Simple Icons vector](https://cdn.jsdelivr.net/npm/simple-icons@16.0.0/icons/xiaomi.svg), original geometry with its metadata brand colour; metadata points to [Xiaomi](https://www.mi.com/global/)                                                     |
| Anker   | `anker.svg`      | Verbatim desktopLogo SVG extracted from the [official Anker website](https://www.anker.com/)                                                                                                                                                            |
| POCO    | `poco.png`       | [Official PNG](https://i02.appmifile.com/930_operatorx_operatorx_xm/04/07/2024/3e49f982a9641e9f0e3e351927c61a77.png), referenced by [Xiaomi POCO](https://www.mi.com/global/poco/), 104×60 black/yellow mark                                            |
| Vention | `vention.png`    | [Official transparent PNG](https://ventiontech.com/cdn/shop/files/Vention_Logo_Blue.png?v=1769746770&width=1024), referenced by [Vention electronics](https://ventiontech.com/)                                                                         |

The former Anker nautical anchor, POCO furniture-store wordmark and Vention software-brand wordmark were replaced. Existing Black Shark, realme, REDMAGIC, REDMI, TECNO and UGREEN marks were retained after visual inspection; this was not a new official-source audit of those retained assets.

POCO and realme retain their original yellow logo rectangles inside the white tile. Unknown brands use a text fallback until an original logo is uploaded to the exact Shopify `logo-<slug>` collection.

[Simple Icons source and trademark notice](https://github.com/simple-icons/simple-icons#disclaimer).

## Official vector logos added 2026-12

These files keep the official geometry from the [Simple Icons](https://github.com/simple-icons/simple-icons) package (npm `simple-icons@16.41.0`), coloured with the brand colour from its metadata, with about 8% padding and a transparent background. Sony and HONOR use black, as in their own brand guidelines.

| Brand   | File in `public/brand-logos/` | Colour  | Metadata source                                     |
| ------- | ----------------------------- | ------- | --------------------------------------------------- |
| OnePlus | `oneplus.svg`                 | #F5010C | https://www.oneplus.com/ca_en/brand/asset           |
| OPPO    | `oppo.svg`                    | #2D683D | OPPO media kit                                      |
| Dell    | `dell.svg`                    | #007DB8 | https://brand.delltechnologies.com/logos/           |
| Lenovo  | `lenovo.svg` (replaces the old Arial-text placeholder) | #E2231A | https://news.lenovo.com/press-kits/ |
| Sony    | `sony.svg`                    | #000000 | https://www.sony.com                                |
| HONOR   | `honor.svg`                   | #000000 | https://www.hihonor.com/global/brand-guideline11/basics/logo |

## Remaining stocked brands, added 2026-12

Official files:

| Brand                          | File in `public/brand-logos/` | Source                                                                             |
| ------------------------------ | ----------------------------- | ---------------------------------------------------------------------------------- |
| ACEFAST                        | `acefast.svg`                 | https://www.acefast.com                                                            |
| Infinix                        | `infinix.svg`                 | https://www.infinixmobility.com                                                    |
| Mietubl (listed as "Mlehubl")  | `mlehubl.svg`                 | https://www.mietubl.com, white letters recoloured #1A1A1A to show on white cards   |
| Powerology                     | `powerology.webp`             | https://www.powerology.me                                                          |

**Not official files.** The brand sites could not be downloaded from, so these are drawn from the lettering on the products. Replace them when the originals are available.

| Brand      | File in `public/brand-logos/` | Drawn from                                                   |
| ---------- | ----------------------------- | ------------------------------------------------------------ |
| BANGE      | `bange.svg`                   | Bag print, set in the similar typeface Krona One             |
| CMF        | `cmf.svg`                     | Lettering on the watch case                                  |
| Mark Ryden | `mark-ryden.svg`              | Lettering embossed on the bag                                |
| WiWU       | `wiwu.svg`                    | Bag label, set in the similar typeface Montserrat            |
