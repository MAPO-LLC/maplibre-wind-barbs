# MapLibre Wind Barbs

A lightweight wind-barb layer for [MapLibre GL JS](https://maplibre.org/). Render meteorological wind direction and speed as standard wind-barb symbols using native MapLibre style expressions.

The wind-barb drawing algorithm is adapted from the original [Leaflet.windbarb](https://github.com/spatialsparks/Leaflet.windbarb) implementation by **Manuel Bär**. The MapLibre GL JS adaptation and ongoing development are by **MAPO LLC**.

## Features

- Wind barbs generated from SVG and rasterized for MapLibre image registration.
- Native MapLibre expressions for wind speed, direction, and text labels.
- Speed conversion from mph, km/h, or knots.
- Configurable barb, shaft, and center-circle styling.
- Optional text labels and MapLibre filters.
- Update data, change filters, toggle visibility, and remove the layer.
- Restores resources after MapLibre style changes.
- Namespaced image IDs to support multiple instances.

## Requirements

- MapLibre GL JS 3.0 or later.
- A browser with `Blob`, `Image`, `URL.createObjectURL()`, and Canvas 2D support.
- A MapLibre map with a loaded style before calling `add()`.

MapLibre is a peer dependency. The library does not import or bundle MapLibre itself.

## Installation

```bash
npm install maplibre-wind-barbs maplibre-gl
```

## Quick start

```javascript
import maplibregl from 'maplibre-gl';
import WindBarbs from 'maplibre-wind-barbs';

const map = new maplibregl.Map({
    container: 'map',
    style: 'https://demotiles.maplibre.org/style.json',
    center: [-118.2, 38.5],
    zoom: 5
});

const windData = {
    type: 'FeatureCollection',
    features: [
        {
            type: 'Feature',
            geometry: {
                type: 'Point',
                coordinates: [-118.2, 38.5]
            },
            properties: {
                speed: 21,
                direction: 180
            }
        }
    ]
};

map.on('load', async () => {
    const windBarbs = new WindBarbs(map, windData, {
        speedProperty: ['get', 'speed'],
        directionProperty: ['get', 'direction'],
        velocityUnit: 'mph'
    });

    await windBarbs.add();
});
```

## Configuration

All options are optional except `speedProperty` and `directionProperty`, which must be supplied as MapLibre expressions.

| Option | Default | Description |
|---|---:|---|
| `sourceId` | `'wind-barbs'` | GeoJSON source ID. |
| `layerId` | `'wind-barbs-symbols'` | Wind-barb symbol layer ID. |
| `imagePrefix` | Derived from `layerId` | Prefix used for registered image IDs. Use a unique prefix for each instance. |
| `speedProperty` | `null` | MapLibre expression returning wind speed. Required. |
| `directionProperty` | `null` | MapLibre expression returning wind direction in degrees. Required. |
| `velocityUnit` | `'mph'` | Input speed unit: `mph`, `kmh`, `km/h`, `knots`, `kt`, or `kts`. |
| `filter` | `null` | Optional MapLibre filter applied to both the wind-barb and text layers. |
| `fillColor` | `'#ed4d00'` | Center-circle fill color. |
| `strokeColor` | `'#010101'` | Center-circle outline color. |
| `barbColor` | `'#000000'` | Shaft, barb, and flag color. |
| `pointRadius` | `4` | Center-circle radius in image pixels. |
| `strokeWidth` | `2` | SVG stroke width. |
| `strokeLength` | `12` | Wind shaft length in image pixels. |
| `barbSpacing` | `5` | Spacing between barb positions in image pixels. |
| `barbHeight` | `10` | Barb and flag height in image pixels. |
| `forceDir` | `false` | Draw the shaft when wind speed is calm. |
| `maxSpeed` | `200` | Maximum speed in `velocityUnit` for which images are registered. |
| `pixelRatio` | `1` | Image rasterization and registration pixel ratio. |
| `iconSize` | `1` | MapLibre icon scale. |
| `allowOverlap` | `true` | Allow wind-barb icons to overlap other symbols. |
| `text` | See below | Optional text-label layer configuration. |

### Text options

Set `text.use` to `true` to create a separate symbol layer for labels.

| Option | Default | Description |
|---|---:|---|
| `text.use` | `false` | Enable the text layer. |
| `text.property` | `null` | MapLibre expression that returns the label text. Required when enabled. |
| `text.font` | `null` | Optional MapLibre font stack, such as `['Open Sans Regular']`. |
| `text.color` | `'#000'` | Text color. |
| `text.haloColor` | `'#fff'` | Text halo color. |
| `text.haloWidth` | `1` | Text halo width. |
| `text.haloBlur` | `1` | Text halo blur. |

### Nested observations

Because properties are MapLibre expressions, the library does not require a particular GeoJSON property structure.

```javascript
const windBarbs = new WindBarbs(map, geojson, {
    speedProperty: [
        'get', 'value',
        ['get', 'wind_speed_value_1', ['get', 'OBSERVATIONS']]
    ],
    directionProperty: [
        'get', 'value',
        ['get', 'wind_direction_value_1', ['get', 'OBSERVATIONS']]
    ],
    velocityUnit: 'mph'
});

await windBarbs.add();
```

### Labels and filters

```javascript
const windBarbs = new WindBarbs(map, geojson, {
    speedProperty: ['get', 'spd'],
    directionProperty: ['get', 'dir'],
    filter: [
        'all',
        ['has', 'spd'],
        ['has', 'dir']
    ],
    text: {
        use: true,
        property: [
            'to-string',
            ['concat', ['round', ['get', 'temperature']], '°']
        ],
        color: '#111',
        haloColor: '#fff',
        haloWidth: 1,
        haloBlur: 1
    }
});

await windBarbs.add();
```

The `filter` is applied to both symbol layers. Set it to `null` using `setFilter(null)` to remove the filter.

## API

### `new WindBarbs(map, data, options)`

Creates a layer instance. `map` is a MapLibre GL JS map, `data` is a GeoJSON `FeatureCollection`, and `options` is the configuration object.

### `await windBarbs.add()`

Registers the wind-barb images and adds the source and layers. Call after the MapLibre style has loaded. Returns the instance.

### `windBarbs.update(data)`

Replaces the GeoJSON data. Returns the instance.

### `windBarbs.setFilter(filter)`

Changes the filter on the wind-barb layer and optional text layer. Pass `null` to clear it. Returns the instance.

### `windBarbs.setVisibility(visible)`

Shows or hides the wind-barb layer and optional text layer. Returns the instance.

### `windBarbs.remove()`

Removes the layers, source, images created by this instance, and style-load listener. Returns the instance.

### Static helpers

- `WindBarbs.roundSpeed(speed)` rounds a speed in knots to the nearest 5 knots.
- `WindBarbs.unitToKnots(unit)` returns the conversion multiplier for a supported unit.
- `WindBarbs.toKnots(speed, unit)` converts a speed to knots.

## Multiple instances

Use unique `sourceId` and `layerId` values for each instance. The image prefix defaults to a value derived from `layerId`; if you explicitly set `imagePrefix`, make sure it is unique too.

```javascript
const stationBarbs = new WindBarbs(map, stationData, {
    sourceId: 'station-wind-source',
    layerId: 'station-wind-layer',
    speedProperty: ['get', 'speed'],
    directionProperty: ['get', 'direction']
});

const forecastBarbs = new WindBarbs(map, forecastData, {
    sourceId: 'forecast-wind-source',
    layerId: 'forecast-wind-layer',
    speedProperty: ['get', 'windSpeed'],
    directionProperty: ['get', 'windDirection']
});

await stationBarbs.add();
await forecastBarbs.add();
```

## Development

```bash
npm install
npm run check
npm test
```

The examples directory contains standalone browser examples. Serve the repository over HTTP; opening the HTML files directly with `file://` is not supported for ES module imports.

## Attribution

The wind-barb drawing algorithm is adapted from **Leaflet.windbarb** by **Manuel Bär**:

- Original repository: https://github.com/spatialsparks/Leaflet.windbarb
- Original live example: https://www.geonet.ch/leaflet-windbarb/

The original project is licensed under the BSD 2-Clause License. Its copyright and license terms are retained in this distribution. The MapLibre GL JS adaptation is developed by MAPO LLC.

## License

BSD-2-Clause. See [LICENSE](./LICENSE).
