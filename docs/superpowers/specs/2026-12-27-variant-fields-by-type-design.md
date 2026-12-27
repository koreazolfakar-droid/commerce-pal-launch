# Variant window: fields follow the product type

Approved by the owner on 2026-12-27. Window: "Add variant" / "Edit variant" on `/dashboard/products/:id`.

## Why
The window never knew the product type. Its option fields (storage, RAM, region, SIM, network) are the phone's, so
earbuds, cables and laptops were asked phone questions and had no field for what really tells their versions apart.
About two thirds of the live products are not phones.

## What it does
- The window shows the fields of the product's type, next to color, where they are seen without opening a folded section.
- Color shows for every type except video games and memory/flash.

| Type | Fields besides color |
|---|---|
| Phone | storage, RAM, region, SIM type, network type |
| Laptop | storage, RAM, processor, graphics, screen size, keyboard layout |
| Tablet | storage, RAM, connectivity |
| Headphones | connection type, noise cancellation, charging port |
| Smartwatch | case size, band color, band size, connectivity |
| Charger | power, plug type, cable included |
| Cable | length, power, connector |
| Power bank | capacity, power |
| Case & accessory | device model, material |
| TV, monitor, projector | screen size, resolution |
| Game console | storage, edition |
| Video game | platform, edition, region |
| Memory & flash | capacity, interface |
| Bag | size |
| Keyboard & mouse | keyboard layout, switch type |
| Camera, router, speaker, scale, personal care | edition |

- Each field suggests values to tap, and accepts any other text.
- A saved value always stays visible, even when its field is not one of the type's.
- A product without a known type keeps today's fields. The custom option stays for every type.
- An empty variant title is built from all the filled fields, so a 2 m cable is not saved as "Default".
- The shop shows the new option names, and the suggested words such as "Wireless", in Arabic to Arabic shoppers.

## Decisions
- No migration: a variant already accepts up to 24 options of any name.
- Stored names stay in English and match names already in live data (`Length`, `Model`, `Band color`, `Network Type`).
- Capacity keeps being stored as `storage`, like existing power banks; only its label changes.
- Out of scope: the quick color/storage inputs of a product that is not saved yet, and services (they sell packages).

## Approaches considered
1. A short list of version-defining fields per type (chosen).
2. Every field of the category's specification template: over 20 fields for a laptop, repeating the Specifications section.
3. Custom options only: works today, but staff must invent the name each time and spellings drift apart.
