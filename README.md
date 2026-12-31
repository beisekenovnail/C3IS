# C3IS: Community Climate Change Impact Service

A Google Earth Engine app that shows the climate hazards of a district and how many people live with them. It works for any place in the world and needs no account or installation.

**[Open the app](https://research-koshihikari.projects.earthengine.app/view/c3is)**

![Summer heat in Davidson County, Tennessee](img/heat.jpg)

## What it is for

Climate data are public, but they sit in large archives that take skill to use. C3IS puts them on one map for people who plan for a place: local governments, health workers, teachers, students and residents. It answers three questions:

- How hot, wet, dry or flooded does this place get?
- Which parts of it are hit hardest?
- How many people live there?

## How to use it

1. **Choose a place.** Pick a country, region and district in the lists, or click the map.
2. **Choose a layer and a year.** The colors follow the values of the chosen place. Click inside it to read the value at a point.
3. **See who is affected.** The panel shows how many people live in the district, in its hottest parts and in the flood zone, and how the summer temperature has changed since 1980.

To see what changed, tick **Compare with an earlier year** and drag the line between the two years.

![Summer heat in 2015 and 2025 side by side](img/compare.jpg)

**Download this layer** saves the map as a GeoTIFF for QGIS or ArcGIS. The address of the page keeps the place, layer and year, so you can send a view as a link, for example [the river flood zone of Houston](https://research-koshihikari.projects.earthengine.app/view/c3is#country=USA;region=Texas;district=Harris;layer=7;year=2025;).

![River flood zone in Harris County, Texas](img/flood.jpg)

## Layers

| Layer | What it shows | Data | Pixel | Years |
| --- | --- | --- | --- | --- |
| Summer heat, street scale | Ground temperature on clear summer days, median of three summers | Landsat 8 and 9 | 30 m | 2015–2025 |
| Summer heat, day and night | Mean ground temperature in summer | MODIS Aqua | 1 km | 2003–2025 |
| Urban heat island | Difference from the rural land of the same district | MODIS Aqua, GHSL, WorldCover | 1 km | 2003–2025 |
| Hot days | Days with air hotter than 35 °C | ERA5-Land | 11 km | 1951–2025 |
| Heaviest rain in one day | Rain on the wettest day of the year | ERA5-Land | 11 km | 1951–2025 |
| Drought | Palmer Drought Severity Index | TerraClimate | 4 km | 1958–2024 |
| River flood | Water depth of a flood with a 1% chance every year | Copernicus GloFAS | 90 m | |
| People | Population | GHSL | 100 m | 2020 |
| Land cover | Trees, crops, buildings, water and others | ESA WorldCover | 10 m | 2021 |

Boundaries: FAO GAUL 2024, CC BY 4.0.

## Limits

- Satellites measure the temperature of the ground. On a sunny day it is higher than the air temperature in a weather report.
- The flood layer covers rivers. It has no small streams, heavy rain in streets or floods from the sea.
- Population is modeled, so the numbers of people are rounded.
- The app helps to compare places. It does not replace local measurements.

## Run your own copy

Paste [`c3is.js`](c3is.js) into the [Earth Engine Code Editor](https://code.earthengine.google.com/) and press **Run**. The code is one file and needs no other modules. `START` at the top sets the first place on the map, and `LAYERS` holds the layers.

## Citation

The first version of C3IS is described in this paper:

> Levin, E., Beisekenov, N., Wilson, M., Sadenova, M., Nabaweesi, R., & Nguyen, L. (2023). Empowering climate resilience: Leveraging cloud computing and big data for Community Climate Change Impact Service (C3IS). *Remote Sensing*, 15(21), 5160. https://doi.org/10.3390/rs15215160

Version 2.0 (2026) is a new app written from scratch. It adds worldwide coverage, street-scale heat, floods, the comparison of years and the counts of people.

## License

The code is under the [MIT license](LICENSE). The data in the layers keep the licenses of their providers.

Created by [Nail Beisekenov](https://nailbeisekenov.com).
