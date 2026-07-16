# Home Assistant Plants Dashboard Design

## Goal

Create a dedicated Home Assistant dashboard that shows soil moisture for all eight monitored plants and nothing else.

## Layout

The dashboard uses one gauge card per plant in a responsive masonry/grid view. Each card displays the plant's existing friendly name, current soil-moisture percentage, and color-coded target status.

## Entities and thresholds

| Entity | Plant | Green target range |
|---|---|---|
| `sensor.gw1200a_soil_moisture_1` | Фікус | 24–40% |
| `sensor.gw1200a_soil_moisture_2` | Пахіра | 24–40% |
| `sensor.plants_soil_moisture_3` | Strelitzia (спальня) | 45–55% |
| `sensor.plants_soil_moisture_4` | Спатіфіліум (сходова) | 45–55% |
| `sensor.plants_soil_moisture_5` | Підвал | 10–20% |
| `sensor.plants_soil_moisture_6` | Епіпремнум (кухня) | 10–20% |
| `sensor.plants_soil_moisture_7` | Епіпремнум (вітальня) | 10–20% |
| `sensor.plants_soil_moisture_8` | Замоікулькас (2ий поверх) | 5–10% |

## Color semantics

Each gauge spans 0–100% and uses entity-specific severity thresholds:

- Red from 0% up to the lower target bound: too dry.
- Green from the lower target bound up to the upper target bound: within target.
- Blue from the upper target bound to 100%: too wet.

The two plants with a single 50% reference use the user-approved 45–55% target range.

## Scope

The dashboard excludes battery, temperature, humidity, pressure, and dew-point entities. Existing dashboards and entities remain unchanged.

## Verification

After saving, retrieve the dashboard configuration and confirm that it contains exactly eight gauge cards, the expected entity IDs, and the approved per-plant thresholds.
