const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * MapLibre GL JS wind-barb layer.
 *
 * The wind-barb drawing algorithm is adapted from the Leaflet WindBarbs
 * implementation originally created by Manuel Bär:
 * https://github.com/spatialsparks/Leaflet.windbarb
 *
 * MapLibre GL JS adaptation, implementation, and ongoing development:
 * MAPO LLC (https://mapotechnology.com).
 *
 * @author MAPO LLC
 * @credits Manuel Bär (original Leaflet implementation)
 * @see https://github.com/spatialsparks/Leaflet.windbarb
 */
export default class WindBarbs {
    static defaults = {
        sourceId: 'wind-barbs',
        layerId: 'wind-barbs-symbols',
        fillColor: '#ed4d00',
        strokeColor: '#010101',
        barbColor: '#000000',
        filter: null,
        imagePrefix: null,
        text: {
            use: false,
            font: null,
            color: '#000',
            haloColor: '#fff',
            haloWidth: 1,
            haloBlur: 1
        },
        directionProperty: null,
        speedProperty: null,
        velocityUnit: 'mph',
        pointRadius: 4,
        strokeWidth: 2,
        strokeLength: 13,
        barbSpacing: 5,
        barbHeight: 15,
        forceDir: false,
        maxSpeed: 200,
        pixelRatio: 1,
        iconSize: 1,
        allowOverlap: true
    };

    /**
     * Create a wind-barb layer instance.
     *
     * @param {import('maplibre-gl').Map} map MapLibre map instance.
     * @param {import('geojson').FeatureCollection} data GeoJSON FeatureCollection
     * used as the wind observation data source.
     * @param {WindBarbsOptions} [options={}] Layer configuration. Nested `text`
     * options are merged with their defaults.
     */
    constructor(map, data, options = {}) {
        if (
            !map ||
            typeof map.getCanvas !== 'function' ||
            typeof map.addSource !== 'function' ||
            typeof map.addLayer !== 'function' ||
            typeof map.getStyle !== 'function'
        ) {
            throw new TypeError('WindBarbs requires a valid MapLibre GL JS map instance.');
        }

        if (options === null || typeof options !== 'object' || Array.isArray(options)) {
            throw new TypeError('WindBarbs options must be an object.');
        }

        if (options.text !== undefined && (
            options.text === null ||
            typeof options.text !== 'object' ||
            Array.isArray(options.text)
        )) {
            throw new TypeError('WindBarbs text options must be an object.');
        }

        this.map = map;
        this.data = data;

        this.options = {
            ...WindBarbs.defaults,
            ...options,
            text: {
                ...WindBarbs.defaults.text,
                ...options.text
            }
        };

        // Use a layer-specific image namespace unless the caller supplies one.
        this.options.imagePrefix ??= `${this.options.layerId}-image`;

        // Track only resources created by this instance.
        this._imageIds = new Set();
        this._ownsSource = false;
        this._ownsLayer = false;
        this._ownsTextLayer = false;
        this._listeningForStyleLoad = false;

        this._handleStyleLoad = this._handleStyleLoad.bind(this);
    }

    /**
     * Validate if the parameter and its value are valid
     * otherwise throw an error.
     * 
     * @param {any} value 
     * @param {string} name 
     * @param {number} min 
     * @param {boolean} exclusive 
     * @returns {boolean|TypeError}
     */
    _validateNumber(value, name, min = 0, exclusive = true) {
        if (typeof value !== 'number' || !Number.isFinite(value) || (exclusive ? value <= min : value < min)) {
            throw new TypeError(`${name} must be a finite number ${exclusive ? 'greater than' : 'greater than or equal to'} ${min}.`);
        }

        return true;
    }

    /**
     * Round a wind speed to the nearest 5-knot increment.
     *
     * @param {number} speed Wind speed in knots.
     * @returns {number} Speed rounded to the nearest multiple of five.
     */
    static roundSpeed(speed) {
        return Math.round(speed / 5) * 5;
    }

    /**
     * Get the multiplier used to convert a supported wind-speed unit to knots.
     *
     * @param {'mph'|'kmh'|'km/h'|'knots'|'kt'|'kts'} unit Input wind-speed unit.
     * @returns {number} Multiplication factor for converting the unit to knots.
     * @throws {Error} If the supplied unit is not supported.
     */
    static unitToKnots(unit) {
        const conversions = {
            knots: 1,
            kt: 1,
            kts: 1,
            mph: 0.868976242,
            kmh: 0.539956803,
            'km/h': 0.539956803
        };

        const factor = conversions[String(unit).toLowerCase()];

        if (factor === undefined) {
            throw new Error(`Unsupported wind velocity unit: ${unit}`);
        }

        return factor;
    }

    /**
     * Convert a wind speed to knots.
     *
     * @param {number} speed Wind speed in the supplied unit.
     * @param {'mph'|'kmh'|'km/h'|'knots'|'kt'|'kts'} unit Input wind-speed unit.
     * @returns {number} Wind speed in knots.
     */
    static toKnots(speed, unit) {
        return speed * this.unitToKnots(unit);
    }

    /**
     * Generate the SVG artwork for a wind barb at the requested speed.
     *
     * The speed is interpreted in knots and rounded to the nearest 5-knot
     * increment. The resulting SVG contains the shaft, barbs/flags, and center circle.
     *
     * @param {number} speed Wind speed in knots.
     * @returns {{width: number, height: number, svg: string}} SVG dimensions and markup.
     */
    _createSVG(speed) {
        const o = this.options;

        const {
            pointRadius: r,
            strokeWidth: sw,
            strokeLength: sl,
            barbSpacing: bs,
            barbHeight: bh
        } = o;

        const b = { 5: 0, 10: 0, 50: 0 };

        let s = WindBarbs.roundSpeed(speed);

        // Calculate number of each barb.
        for (let i = s; i > 0;) {
            if (i >= 50) {
                b[50]++;
                i -= 50;
            } else if (i >= 10) {
                b[10]++;
                i -= 10;
            } else if (i >= 5) {
                b[5]++;
                i -= 5;
            } else {
                break;
            }
        }

        const bn = b[5] + b[10] + b[50];

        // Calculate barb dimensions.
        let bw = bn * bs;

        if ((b[5] === 1) && (b[10] > 0 || b[50] > 0)) {
            bw -= bs;
        }

        if (b[50] > 0) {
            bw += 3 * b[50] * bs;
        }

        // Calculate image dimensions.
        const p = Math.round(Math.sqrt(bh * bh + bw * bw)) + 2;

        const w = 2 * r + 2 * sw + 2 * (bw + sl) + 2 * p;
        const h = w;

        const cx = w / 2;
        const cy = h / 2;

        const paths = [];

        // Append an SVG path using the configured barb styling.
        const path = (d, fill = 'none') => {
            paths.push(
                `<path d="${d}" stroke="${o.barbColor}" ` +
                `stroke-width="${sw}" stroke-linecap="butt" fill="${fill}"/>`
            );
        };

        let px = cx - r - sw * 0.5;
        const py = cy;

        let pt = px - sl;

        // Draw initial direction line.
        if (o.forceDir) {
            path(`M ${px},${py} H ${pt}`);
            px = pt;
        }

        if (bn !== 0) {
            if (!o.forceDir) {
                path(`M ${px},${py} H ${pt}`);
                px = pt;
            }

            pt = px - (2 * bs);

            // Draw 5-knot barb.
            if (b[5] === 1) {
                const bl10 = Math.sqrt((2 * bs) ** 2 + bh ** 2);
                const ang10 = Math.atan(bh / (2 * bs));
                const bl5 = bl10 / 2;

                const M = `${px},${py}`;
                const L = `${px - bl5 * Math.cos(ang10)},${cy - bh * 0.5}`;

                path(`M ${M} L ${L}`);

                if (b[10] === 0 && b[50] === 0) {
                    px -= bs;
                    path(`M ${M} H ${px}`);
                }
            }

            // Draw 10-knot barbs.
            for (let i = 0; i < b[10]; i++) {
                const M = `${px},${py}`;

                px -= bs;
                path(`M ${M} H ${px}`);

                pt -= bs;
                path(`M ${px},${cy} L ${pt},${cy - bh}`);
            }

            // Draw 50-knot flags.
            if (b[50] > 0) {
                const M = `${px},${py}`;

                px -= bs;
                path(`M ${M} H ${px}`);

                for (let i = 0; i < b[50]; i++) {
                    pt -= bs;

                    const p1 = `${px},${cy}`;
                    const p2 = `${pt},${cy - bh}`;
                    const p3 = `${pt},${cy}`;

                    paths.push(
                        `<polygon points="${p1} ${p2} ${p3}" ` +
                        `stroke="${o.barbColor}" stroke-width="${sw}" ` +
                        `fill="${o.barbColor}"/>`
                    );

                    px -= 2 * bs;
                    pt -= bs;
                }
            }
        }

        // Add the center circle to the SVG.
        paths.push(`<circle cx="${cx}" cy="${cy}" r="${r}" stroke="${o.strokeColor}" stroke-width="${sw}" fill="${o.fillColor}"/>`);

        // Return the SVG markup and its logical dimensions.
        const ratio = o.pixelRatio;

        return {
            width: w,
            height: h,
            svg: `<svg xmlns="${SVG_NS}" width="${w * ratio}" height="${h * ratio}" viewBox="0 0 ${w} ${h}">${paths.join('')}</svg>`
        };
    }

    /**
     * Rasterize a wind-barb SVG into ImageData for MapLibre's `addImage()` method.
     *
     * @param {number} speed Wind speed in knots used to generate the barb artwork.
     * @returns {Promise<ImageData>} Rasterized image data.
     * @throws {Error} If the SVG cannot be decoded or a canvas context cannot be created.
     */
    async _createImage(speed) {
        const { width, height, svg } = this._createSVG(speed);
        const ratio = this.options.pixelRatio;

        const blob = new Blob([svg], {
            type: 'image/svg+xml'
        });

        const url = URL.createObjectURL(blob);

        try {
            const img = new Image();

            // Wait for the SVG image to decode.
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = () => reject(
                    new Error(`Failed to decode wind barb SVG: ${speed} knots`)
                );

                img.src = url;
            });

            // Rasterize at the requested pixel ratio.
            const canvas = document.createElement('canvas');

            canvas.width = width * ratio;
            canvas.height = height * ratio;

            const ctx = canvas.getContext('2d', {
                willReadFrequently: true
            });

            if (!ctx) {
                throw new Error('Unable to create wind barb canvas context');
            }

            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            // Return ImageData, which MapLibre accepts in addImage().
            return ctx.getImageData(
                0,
                0,
                canvas.width,
                canvas.height
            );

        } finally {
            // Release the temporary object URL, including when decoding fails.
            URL.revokeObjectURL(url);
        }
    }

    /**
     * Build the MapLibre image ID for a wind-speed increment.
     *
     * @param {number} speed Wind speed in knots.
     * @returns {string} Namespaced MapLibre image ID.
     * @private
     */
    _imageId(speed) {
        return `${this.options.imagePrefix}-${speed}`;
    }

    /**
     * Generate and register the wind-barb images required by the configured
     * maximum speed. Existing images with matching IDs are left untouched.
     *
     * @returns {Promise<void>}
     */
    async _registerImages() {
        const factor = WindBarbs.unitToKnots(this.options.velocityUnit);

        const maxKnots = Math.ceil((this.options.maxSpeed * factor) / 5) * 5;

        for (let speed = 0; speed <= maxKnots; speed += 5) {
            const id = this._imageId(speed);

            if (this.map.hasImage(id)) {
                continue;
            }

            const imageData = await this._createImage(speed);

            this.map.addImage(id, imageData, {
                pixelRatio: this.options.pixelRatio
            });

            this._imageIds.add(id);
        }
    }

    /**
     * Validate data and options provided by user prior to building
     * SVG and Maplibre layers.
     *
     * @returns {Promise<void>}
     */
    _install() {
        if (
            !this.data ||
            typeof this.data !== 'object' ||
            Array.isArray(this.data) ||
            this.data.type !== 'FeatureCollection' ||
            !Array.isArray(this.data.features)
        ) {
            throw new TypeError('Invalid GeoJSON was supplied; class expects a GeoJSON feature collection object.');
        }

        if (!Array.isArray(this.options.speedProperty) || !Array.isArray(this.options.directionProperty)) {
            throw new TypeError('WindBarbs requires speedProperty and directionProperty to be MapLibre expression arrays.');
        }

        if (this.options.text.use && !Array.isArray(this.options.text.property)) {
            throw new TypeError('WindBarbs text.use requires text.property to be a MapLibre expression array.');
        }

        this._validateNumber(this.options.maxSpeed, 'maxSpeed', 0, false);
        this._validateNumber(this.options.pixelRatio, 'pixelRatio');
        this._validateNumber(this.options.iconSize, 'iconSize');
        this._validateNumber(this.options.pointRadius, 'pointRadius');
        this._validateNumber(this.options.strokeWidth, 'strokeWidth');
        this._validateNumber(this.options.strokeLength, 'strokeLength');
        this._validateNumber(this.options.barbSpacing, 'barbSpacing');
        this._validateNumber(this.options.barbHeight, 'barbHeight');

        return this._start();
    }

    /**
     * Install the GeoJSON source, optional text layer, and wind-barb symbol layer
     * on the MapLibre map.
     *
     * @returns {Promise<void>}
     */
    async _start() {
        await this._registerImages();

        const factor = WindBarbs.unitToKnots(this.options.velocityUnit);
        const maxKnots = Math.ceil((this.options.maxSpeed * factor) / 5) * 5;

        // Convert the configured speed expression to knots.
        const speedKnots = [
            '*',
            ['max', 0, ['to-number', this.options.speedProperty, 0]],
            factor
        ];

        // Select the registered image for the rounded wind speed.
        const roundedKnots = [
            '*',
            5,
            ['round', ['/', speedKnots, 5]]
        ];

        // Construct expression for layer icon-image
        const iconImage = [
            'concat',
            `${this.options.imagePrefix}-`,
            ['to-string', ['min', maxKnots, roundedKnots]]
        ];

        const { sourceId, layerId } = this.options;

        // Add the GeoJSON source if this instance does not already have one.
        if (!this.map.getSource(sourceId)) {
            this.map.addSource(sourceId, {
                type: 'geojson',
                data: this.data
            });

            this._ownsSource = true;
        }

        // Add the optional text layer.
        if (this.options.text.use && !this.map.getLayer(`${layerId}_text`)) {
            this.map.addLayer({
                id: `${layerId}_text`,
                type: 'symbol',
                source: sourceId,
                ...(this.options.filter && {
                    filter: this.options.filter
                }),
                paint: {
                    'text-color': this.options.text.color,
                    'text-halo-color': this.options.text.haloColor,
                    'text-halo-width': this.options.text.haloWidth,
                    'text-halo-blur': this.options.text.haloBlur
                },
                layout: {
                    'symbol-placement': 'point',
                    'text-field': this.options.text.property,
                    ...(this.options.text.font && {
                        'text-font': this.options.text.font
                    }),
                    'text-justify': 'right',
                    'text-size': 13,
                    'text-anchor': 'right',
                    'text-allow-overlap': false,
                    'text-offset': [-0.75, -0.75]
                }
            });

            this._ownsTextLayer = true;
        }

        // Add the wind-barb symbol layer.
        if (!this.map.getLayer(layerId)) {
            this.map.addLayer({
                id: layerId,
                type: 'symbol',
                source: sourceId,
                ...(this.options.filter && {
                    filter: this.options.filter
                }),
                layout: {
                    'icon-image': iconImage,
                    'icon-rotate': [
                        '+',
                        ['to-number', this.options.directionProperty, 0],
                        90
                    ],
                    'icon-rotation-alignment': 'map',
                    'icon-pitch-alignment': 'map',
                    'icon-anchor': 'center',
                    'icon-size': this.options.iconSize,
                    'icon-allow-overlap': this.options.allowOverlap,
                    'icon-ignore-placement': this.options.allowOverlap
                }
            });

            this._ownsLayer = true;
        }
    }

    /**
     * Add the wind-barb source and layers to the map.
     *
     * Also registers a style-load listener so the layer can be restored after
     * the map style is replaced.
     *
     * @returns {Promise<this>} The current instance, allowing chained setup.
     */
    async add() {
        await this._install();

        // Register one listener per instance, even if add() is called repeatedly.
        if (!this._listeningForStyleLoad) {
            this.map.on('style.load', this._handleStyleLoad);
            this._listeningForStyleLoad = true;
        }

        return this;
    }

    /**
     * Reinstall the source, images, and layers after a MapLibre style reload.
     *
     * @returns {Promise<void>}
     * @private
     */
    async _handleStyleLoad() {
        // A style replacement removes the resources previously added to the map.
        this._ownsSource = false;
        this._ownsLayer = false;
        this._ownsTextLayer = false;

        await this._install();
    }

    /**
     * Replace the GeoJSON data used by the wind-barb source.
     *
     * @param {import('geojson').FeatureCollection} data Updated wind observation data.
     * @returns {this} The current instance for method chaining.
     */
    update(data) {
        this.data = data;

        const source = this.map.getSource(this.options.sourceId);

        if (source) {
            source.setData(data);
        }

        return this;
    }

    /**
     * Update the filter applied to the wind-barb and optional text layers.
     *
     * @param {import('maplibre-gl').FilterSpecification|null} filter MapLibre filter,
     * or `null` to remove the filter.
     * @returns {this} The current instance for method chaining.
     */
    setFilter(filter) {
        this.options.filter = filter;

        for (const layerId of [
            this.options.layerId,
            `${this.options.layerId}_text`
        ]) {
            if (this.map.getLayer(layerId)) {
                this.map.setFilter(layerId, filter);
            }
        }

        return this;
    }

    /**
     * Show or hide the wind-barb symbol layer.
     *
     * @param {boolean} visible `true` to show the layer; `false` to hide it.
     * @returns {this} The current instance for method chaining.
     */
    setVisibility(visible) {
        const visibility = visible ? 'visible' : 'none';

        this.map.setLayoutProperty(this.options.layerId, 'visibility', visibility);

        const textLayerId = `${this.options.layerId}_text`;

        if (this.map.getLayer(textLayerId)) {
            this.map.setLayoutProperty(textLayerId, 'visibility', visibility);
        }

        return this;
    }

    /**
     * Remove the wind-barb layer, optional text layer, source, and style-load listener.
     *
     * @returns {this} The current instance for method chaining.
     */
    remove() {
        const { layerId, sourceId } = this.options;
        const textLayerId = `${layerId}_text`;

        if (this._listeningForStyleLoad) {
            this.map.off('style.load', this._handleStyleLoad);
            this._listeningForStyleLoad = false;
        }

        // Remove layers before their source and images.
        if (this._ownsTextLayer && this.map.getLayer(textLayerId)) {
            this.map.removeLayer(textLayerId);
        }

        if (this._ownsLayer && this.map.getLayer(layerId)) {
            this.map.removeLayer(layerId);
        }

        if (this._ownsSource && this.map.getSource(sourceId)) {
            this.map.removeSource(sourceId);
        }

        // Remove images only when this instance owned the symbol layer that uses them.
        // If an existing external layer uses the same image prefix, leave those images intact.
        if (this._ownsLayer) {
            for (const imageId of this._imageIds) {
                if (this.map.hasImage(imageId)) {
                    this.map.removeImage(imageId);
                }
            }
        }

        this._imageIds.clear();
        this._ownsSource = false;
        this._ownsLayer = false;
        this._ownsTextLayer = false;

        return this;
    }
}