let searchMarker; // Declared at top to avoid ReferenceErrors
let controlsPanel = document.querySelector('.controls-panel'); // ROBUST-2: Assign early to avoid null in load handler
let searchResults;
let searchInput;
let clearBtn;

// Data source: automatically uses local origin when running on localhost/127.0.0.1, falls back to Cloudflare R2 on production
const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
const DATA_BASE_URL = isLocal ? window.location.origin : 'https://pub-ee4ee353c00e4a7dbe74d0b5339e82b0.r2.dev';

// Local search and summary statistics variables
let localSearchIndex = [];
let summaryStats = null;
let currentFilters = { dis: '', r: '', d: '', cat: '' };

// Pre-computed cache of island-wide totals — rebuilt once after data loads or filter changes
let _cachedDistrictMap = {};
let _cachedGlobalTotals = { total: 0, hr: 0, mr: 0, lr: 0, none: 0 };
let _cacheBuiltForFilter = null; // tracks which filter state the cache was built for

// DOM element cache — queried once at startup to avoid repeated getElementById on every pan/zoom
// (DOM lookup is O(n) on the whole tree; caching gives ~13 fewer queries per moveend event)
const DOM = {};
document.addEventListener('DOMContentLoaded', () => {
    // Title badge: ensure it always dynamically matches APP_VERSION
    const appBadge = document.querySelector('.app-title-badge');
    if (appBadge && typeof APP_VERSION !== 'undefined') {
        appBadge.textContent = `Sri Lanka • ${APP_VERSION}`;
    }

    // Dashboard KPI counters
    DOM.kpiTotal    = document.getElementById('kpi-total');
    DOM.kpiMapped   = document.getElementById('kpi-mapped');
    DOM.kpiHr       = document.getElementById('kpi-hr');
    DOM.kpiMr       = document.getElementById('kpi-mr');
    DOM.kpiLr       = document.getElementById('kpi-lr');
    // Dashboard table / footer
    DOM.tbody       = document.getElementById('district-tbody');
    DOM.footer      = document.getElementById('dashboard-footer');
    // Risk bar segments
    DOM.barHr       = document.getElementById('risk-bar-hr');
    DOM.barMr       = document.getElementById('risk-bar-mr');
    DOM.barLr       = document.getElementById('risk-bar-lr');
    DOM.barNone     = document.getElementById('risk-bar-none');
    DOM.riskBarCont = document.getElementById('risk-bar-container');
    // Advanced query dropdowns
    DOM.distSelect  = document.getElementById('query-district');
    DOM.dsdSelect   = document.getElementById('query-dsd');
    DOM.riskSelect  = document.getElementById('query-risk');
    DOM.natSelect   = document.getElementById('query-nature');
    // Viewport stats elements (cached to eliminate per-moveend DOM queries)
    DOM.hrBanner    = document.getElementById('hr-alert-banner');
    DOM.hrText      = document.getElementById('hr-alert-text');
    DOM.msStrip     = document.getElementById('mobile-stats-strip');
    DOM.msTotal     = document.getElementById('ms-total');
    DOM.msHr        = document.getElementById('ms-hr');
    DOM.msView      = document.getElementById('ms-view');
    // Layer checkboxes
    DOM.layer10k     = document.getElementById('layer-10k');
    DOM.layer50k     = document.getElementById('layer-50k');
    DOM.layerMlKegalle = document.getElementById('layer-ml-kegalle');
    DOM.layerMlAlos    = document.getElementById('layer-ml-alos');
    DOM.layerInsp    = document.getElementById('layer-inspection');
    DOM.layerTiz10k      = document.getElementById('layer-tiz');
    DOM.layerTiz50k      = document.getElementById('layer-tiz-50k');
    DOM.layerTizMlKegalle = document.getElementById('layer-tiz-ml-kegalle');
    DOM.layerTizMlAlos    = document.getElementById('layer-tiz-ml-alos');
    DOM.layerDrone  = document.getElementById('layer-drone-surveys');
    DOM.layerArg    = document.getElementById('layer-arg-locations');
    DOM.layerThiess = document.getElementById('layer-arg-thiessen');
    DOM.layerSat    = document.getElementById('layer-satellite-ls');
    DOM.layerCont   = document.getElementById('layer-contours');
    // Legend sections & items
    DOM.legendContainer = document.getElementById('legend');
    DOM.legendHazard    = document.getElementById('legend-section-hazard');
    DOM.legendMl        = document.getElementById('legend-section-ml');
    DOM.legMlSubtitle   = document.getElementById('leg-ml-subtitle');
    DOM.legendTiz       = document.getElementById('legend-section-tiz');
    DOM.legTizSubtitle  = document.getElementById('leg-tiz-subtitle');
    DOM.legendContext   = document.getElementById('legend-section-context');
    DOM.legDrone        = document.getElementById('leg-item-drone');
    DOM.legArg          = document.getElementById('leg-item-arg');
    DOM.legThiessen     = document.getElementById('leg-item-thiessen');
    DOM.legSat          = document.getElementById('leg-item-satellite');
    DOM.legendInsp      = document.getElementById('legend-section-inspection');
});


let protocol = new pmtiles.Protocol();
maplibregl.addProtocol("pmtiles", protocol.tile);

// Icon Constants
const ICONS = {
    search: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>`,
    locate: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"></circle><line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line><circle cx="12" cy="12" r="1.5" fill="currentColor"></circle></svg>`,
    locating: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line></svg>`,
    bookmark: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`,
    measure: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.54 15H17a2 2 0 0 0-2 2v4.54"></path><path d="M7 3.34V5a3 3 0 0 0 3 3v0a2 2 0 0 1 2 2v0c0 1.1.9 2 2 2v0a2 2 0 0 0 2-2v0c0-1.1.9-2 2-2h3.17"></path><path d="M11 21.95V18a2 2 0 0 0-2-2v0a2 2 0 0 1-2-2v-1a2 2 0 0 0-2-2H2.05"></path><circle cx="12" cy="12" r="10"></circle></svg>`,
    measureStop: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><rect x="9" y="9" width="6" height="6"></rect></svg>`,
    view3d: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 3 4 8 5-5 5 15H2L8 3z"></path></svg>`,
    view2d: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>`,
    install: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>`,
    trash: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`,
    info: 'ℹ️', success: '✅', warning: '⚠️', error: '❌'
};


const map = new maplibregl.Map({
    container: 'map',
    style: {
        version: 8,
        glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
        sources: {
            'osm': {
                type: 'raster',
                tiles: [
                    'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
                    'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
                    'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png'
                ],
                tileSize: 256,
                attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors',
                maxzoom: 19
            }
            // Satellite, hillshade, and hybrid-labels will be loaded on-demand
        },
        layers: [
            {
                id: 'osm',
                type: 'raster',
                source: 'osm',
                layout: { visibility: 'visible' }
            }
            // Other layers loaded on-demand
        ]
    },
    center: [80.7718, 7.8731],
    zoom: window.innerWidth <= 768 ? 6.8 : 7.4,
    maxBounds: [
        [77.0, 4.8], // Southwest coordinates (allows seeing entire island with surrounding sea)
        [84.5, 11.2] // Northeast coordinates
    ],
    minZoom: 5.5, // Allow zooming out to see all of Sri Lanka in one view
    maxZoom: 18,
    hash: true, // Enable URL hash for sharing map position
    attributionControl: true,
    preserveDrawingBuffer: false, // Better performance
    renderWorldCopies: false, // Don't render map copies
    clickTolerance: window.innerWidth <= 768 ? 14 : 4, // Mobile touch tolerance to prevent micro-drags from canceling taps
    touchZoomRotate: true,
    touchPitch: true, // Enable pitch for 3D view
    dragRotate: true, // Enable rotation
    pitchWithRotate: true
});

// Add Navigation Control
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-left');

// Fit Entire Sri Lanka in view
function fitEntireSriLanka() {
    map.fitBounds([
        [79.4, 5.8], // SW corner (South/West)
        [82.0, 9.9]  // NE corner (North/East)
    ], {
        padding: window.innerWidth <= 768 ? { top: 60, bottom: 120, left: 20, right: 20 } : 50,
        duration: 1200
    });
}
window.fitEntireSriLanka = fitEntireSriLanka;

// Append Fit Sri Lanka button to the NavigationControl group
map.on('load', () => {
    const navGroup = document.querySelector('.maplibregl-ctrl-bottom-left .maplibregl-ctrl-group');
    if (navGroup) {
        const fitBtn = document.createElement('button');
        fitBtn.className = 'maplibregl-ctrl-icon maplibregl-ctrl-fit-srilanka';
        fitBtn.type = 'button';
        fitBtn.title = 'Fit Entire Sri Lanka in View (Reset Zoom)';
        fitBtn.setAttribute('aria-label', 'Fit Entire Sri Lanka');
        fitBtn.innerHTML = `<span style="font-size:14px; font-weight:700; display:flex; align-items:center; justify-content:center;">🇱🇰</span>`;
        fitBtn.addEventListener('click', fitEntireSriLanka);
        navGroup.appendChild(fitBtn);
    }
});

// Add scale control
map.addControl(new maplibregl.ScaleControl({
    maxWidth: 150,
    unit: 'metric'
}), 'bottom-left');

// Progress bar update function
function updateProgress(percent, status) {
    const progressBar = document.getElementById('progress-bar');
    const loadingStatus = document.getElementById('loading-status');
    if (progressBar) progressBar.style.width = percent + '%';
    if (loadingStatus) loadingStatus.textContent = status;
}

// Simulate loading progress
updateProgress(20, 'Loading base map...');

const hazardColorMatch = [
    "match",
    ["get", "Hazard"],
    "Landslides not likely to occur", "rgb(165, 254, 164)",
    "Modest level of landslide hazard exist", "rgb(254, 244, 141)",
    "Landslide are to be expected", "rgb(254, 172, 0)",
    "Landslide most likely to occur", "rgb(99, 0, 0)",
    "Water Bodies", "rgb(115, 223, 255)",
    "Landslides have been occurred in the Past", "rgb(230, 0, 0)",
    "Inaccessible slopes", "rgb(128, 128, 128)",
    "Subsidence & Rockfall", "rgb(165, 0, 230)",
    "rgb(52, 52, 52)"
];

map.on('load', () => {
    updateProgress(40, 'Loading hazard layers...');

    // Only load 1:50k initially (lighter, faster)
    map.addSource('hazard_50k', {
        type: 'vector',
        url: `pmtiles://${DATA_BASE_URL}/LHMP_50000.pmtiles`,
        attribution: 'NBRO',
        minzoom: 7,
        maxzoom: 15 // LAYER-FIX-1: PMTiles only has tiles up to z15; setting maxzoom=15 makes MapLibre
                    // overzoom from z15 tiles at higher zooms instead of requesting missing tiles (→ blank)
    });

    updateProgress(60, 'Initializing layer system...');

    // --- Z-INDEX SPACER LAYERS ---
    // These invisible layers act as "shelves" to ensure correct order regardless of load time.
    map.addLayer({ id: 'z-index-1-base', type: 'background', layout: { visibility: 'none' } });
    map.addLayer({ id: 'z-index-2-hazards_50k', type: 'background', layout: { visibility: 'none' } });
    map.addLayer({ id: 'z-index-3-hazards_10k', type: 'background', layout: { visibility: 'none' } });
    map.addLayer({ id: 'z-index-3b-hazards_ml', type: 'background', layout: { visibility: 'none' } });
    map.addLayer({ id: 'z-index-4-zones', type: 'background', layout: { visibility: 'none' } }); // Red/Yellow
    map.addLayer({ id: 'z-index-5-overlays', type: 'background', layout: { visibility: 'none' } }); // Contours, Satellite
    map.addLayer({ id: 'z-index-6-top', type: 'background', layout: { visibility: 'none' } }); // Inspection
    updateProgress(80, 'Rendering hazard layers...'); // L7 FIX: additional progress milestone

    // IMP 7 FIX: Double-tap/dblclick finishes measurement without adding a phantom extra point
    map.on('dblclick', (e) => {
        if (!isMeasuring) return;
        e.preventDefault();
        // The single-click that fired just before dblclick already added an extra point — remove it
        if (measurePoints.length > 1) {
            measurePoints.pop();
            const phantom = measureMarkers.pop();
            if (phantom) phantom.remove();
            // Redraw line without phantom point
            const coords = measurePoints.map(p => [p.lng, p.lat]);
            if (map.getSource('measure-line')) {
                map.getSource('measure-line').setData({
                    type: 'Feature', properties: {},
                    geometry: { type: 'LineString', coordinates: coords }
                });
            }
        }
        stopMeasuring();
    });

    // Load 50k immediately (Core Map)
    map.addLayer({
        'id': 'hazard_50k_fill',
        'type': 'fill',
        'source': 'hazard_50k',
        'source-layer': 'hazard_50k',
        'paint': {
            'fill-color': hazardColorMatch,
            'fill-opacity': 0.6,
            'fill-outline-color': 'rgba(0,0,0,0.1)'
        }
    }, 'z-index-2-hazards_50k'); // Put BEFORE the spacer

    // 1:10k layer - lazy loaded (saves bandwidth on mobile)
    window.hazard10kLoaded = false;
    window.loadHazard10k = function () {
        if (window.hazard10kLoaded) return;
        window.hazard10kLoaded = true; // Set flag immediately to prevent retries

        if (!map.getSource('hazard_10k')) {
            map.addSource('hazard_10k', {
                type: 'vector',
                url: `pmtiles://${DATA_BASE_URL}/LHZM_10000.pmtiles`,
                attribution: 'NBRO',
                minzoom: 12,
                maxzoom: 15 // LAYER-FIX-1: Same as 50k — overzoom from z15 at higher zoom levels
            });

            map.addLayer({
                'id': 'hazard_10k_fill',
                'type': 'fill',
                'source': 'hazard_10k',
                'source-layer': 'hazard_10k',
                'paint': {
                    'fill-color': hazardColorMatch,
                    'fill-opacity': 0.6,
                    'fill-outline-color': 'rgba(0,0,0,0.1)'
                },
                'layout': {
                    'visibility': document.getElementById('layer-10k').checked ? 'visible' : 'none'
                }
            }, 'z-index-3-hazards_10k'); // Place in 10k shelf
            // Click & cursor handlers are managed by the unified canvas click listener (no per-layer binding needed)
        }
    }

    // Kegalle Hybrid ML Susceptibility (2m 512px lossless WebP PMTiles) - lazy loaded
    window.hazardMlKegalleLoaded = false;
    window.loadHazardMlKegalle = function () {
        if (window.hazardMlKegalleLoaded) return;
        window.hazardMlKegalleLoaded = true;

        if (!map.getSource('hazard_ml_kegalle')) {
            map.addSource('hazard_ml_kegalle', {
                type: 'raster',
                url: `pmtiles://${DATA_BASE_URL}/kegalle_ml_susceptibility.pmtiles`,
                tileSize: 512,
                bounds: [80.1458, 6.8288, 80.5487, 7.3967],
                minzoom: 5,
                maxzoom: 15,
                attribution: 'NBRO (ML Hybrid 2m)'
            });

            const opEl = document.getElementById('opacity-ml-kegalle');
            const initOpacity = opEl ? (parseInt(opEl.value, 10) / 100) : 0.6;
            const cbEl = document.getElementById('layer-ml-kegalle');

            map.addLayer({
                'id': 'hazard_ml_kegalle_layer',
                'type': 'raster',
                'source': 'hazard_ml_kegalle',
                'paint': {
                    'raster-opacity': initOpacity,
                    'raster-resampling': 'nearest',
                    'raster-fade-duration': 0
                },
                'layout': {
                    'visibility': (cbEl && cbEl.checked) ? 'visible' : 'none'
                }
            }, 'z-index-3b-hazards_ml');
        }
    };

    // ALOS Hybrid ML Susceptibility (12.5m Clipped outside Kegalle, 512px lossless WebP PMTiles) - lazy loaded
    window.hazardMlAlosLoaded = false;
    window.loadHazardMlAlos = function () {
        if (window.hazardMlAlosLoaded) return;
        window.hazardMlAlosLoaded = true;

        if (!map.getSource('hazard_ml_alos')) {
            map.addSource('hazard_ml_alos', {
                type: 'raster',
                url: `pmtiles://${DATA_BASE_URL}/alos_ml_susceptibility.pmtiles`,
                tileSize: 512,
                bounds: [79.8966, 6.5399, 81.2739, 8.2005],
                minzoom: 5,
                maxzoom: 13,
                attribution: 'NBRO (ML Hybrid ALOS 12.5m)'
            });

            const opEl = document.getElementById('opacity-ml-alos');
            const initOpacity = opEl ? (parseInt(opEl.value, 10) / 100) : 0.6;
            const cbEl = document.getElementById('layer-ml-alos');
            const beforeLayer = map.getLayer('hazard_ml_kegalle_layer') ? 'hazard_ml_kegalle_layer' : 'z-index-3b-hazards_ml';

            map.addLayer({
                'id': 'hazard_ml_alos_layer',
                'type': 'raster',
                'source': 'hazard_ml_alos',
                'paint': {
                    'raster-opacity': initOpacity,
                    'raster-resampling': 'nearest',
                    'raster-fade-duration': 0
                },
                'layout': {
                    'visibility': (cbEl && cbEl.checked) ? 'visible' : 'none'
                }
            }, beforeLayer);
        }
    };

    // Auto-load 1:10k when zoomed in (zoom level 12+) — B6 FIX: fast inline flag check before getZoom()
    // UX-ZOOM-HINT: Smart layer zoom hint banner manager for all constrained layers
    map.on('zoom', () => {
        const z = map.getZoom();

        // 1. Auto-load 10k layer
        if (!window.hazard10kLoaded && z >= 12) {
            window.loadHazard10k();
        }

        // 2. Check and update zoom hints for active layers
        if (typeof checkLayerZoomHints === 'function') {
            checkLayerZoomHints();
        }
    });

    // --- LAZY LOADERS ---

    // 1. INSPECTION REPORTS (LOAD CLUSTERED GEOJSON)
    window.inspectionLoaded = false;
    window.loadInspection = function () {
        if (window.inspectionLoaded) return;
        window.inspectionLoaded = true;

        map.addSource('inspection_reports', {
            type: 'vector',
            url: `pmtiles://${DATA_BASE_URL}/inspection_reports.pmtiles`,
            maxzoom: 14 // LAYER-FIX-2: Tile data ends at z14; overzoom from z14 beyond that
        });

        // Inspection Report Points (Individual dots via PMTiles vector stream)
        // DESKTOP: show from zoom 7 so full island view works for presentations
        // MOBILE:  minzoom:9 guards GPU from rendering 9k+ invisible dots at island zoom
        const isDesktop = window.innerWidth >= 1024;
        map.addLayer({
            'id': 'inspection_points',
            'type': 'circle',
            'source': 'inspection_reports',
            'source-layer': 'inspection_reports',
            ...(isDesktop ? {} : { 'minzoom': 9 }), // mobile-only zoom guard
            'paint': {
                // Desktop: starts at 3px at z7, grows to 7px at z16
                // Mobile:  starts at 4px at z9 (first visible zoom)
                'circle-radius': isDesktop
                    ? ['interpolate', ['linear'], ['zoom'], 7, 3, 10, 4.5, 14, 6, 16, 7]
                    : ['interpolate', ['linear'], ['zoom'], 9, 4, 12, 5.5, 16, 7],
                'circle-color': [
                    'case',
                    /* ================= PRIORITY 1 ================= */
                    ['any', 
                        ['in', 'HR1', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'HR 1', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'P1', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'HR1', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'HR 1', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'P1', ['upcase', ['coalesce', ['get', 'Risk level'], '']]]
                    ], '#7f1d1d', // Dark Red

                    /* ================= PRIORITY 2 ================= */
                    ['any', 
                        ['in', 'HR2', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'HR 2', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'P2', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'HR2', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'HR 2', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'P2', ['upcase', ['coalesce', ['get', 'Risk level'], '']]]
                    ], '#dc2626', // Medium Red

                    /* ================= PRIORITY 3 ================= */
                    ['any', 
                        ['in', 'HR3', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'HR 3', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'P3', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'HR3', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'HR 3', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'P3', ['upcase', ['coalesce', ['get', 'Risk level'], '']]]
                    ], '#f87171', // Light Red

                    /* ================= GENERIC HIGH ================= */
                    ['any', 
                        ['in', 'HR', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'HR', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'HIGH', ['upcase', ['coalesce', ['get', 'Risk level'], '']]]
                    ], '#ef4444', 

                    /* ================= MEDIUM MATCHES ================= */
                    ['any', 
                        ['in', 'MR', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'MR', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'MEDIUM', ['upcase', ['coalesce', ['get', 'Risk level'], '']]]
                    ], '#eab308',

                    /* ================= LOW MATCHES ================= */
                    ['any', 
                        ['in', 'LR', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                        ['in', 'LR', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                        ['in', 'LOW', ['upcase', ['coalesce', ['get', 'Risk level'], '']]]
                    ], '#22c55e',

                    '#2563eb' // Default Blue
                ],
                'circle-stroke-width': 1.5, 
                'circle-stroke-color': '#ffffff'
            },
            'layout': { 'visibility': 'visible' }
        }, 'z-index-6-top'); // Top shelf
        // Re-apply any active filter that was set before inspection_points finished loading
        if (window._activeMapFilter) {
            map.setFilter('inspection_points', window._activeMapFilter);
        }
        // Click & cursor handlers are managed by the unified canvas click listener
        attachLayerHover('inspection_points'); // IMP 5 FIX: attach hover immediately after layer is added

        // Setup orientation / resize listener to update inspection layer dynamically without page refresh
        if (!window._orientationListenerAttached && window.matchMedia) {
            window._orientationListenerAttached = true;
            const mql = window.matchMedia('(min-width: 1024px)');
            const handleMediaChange = (e) => {
                if (!map || !map.getLayer('inspection_points')) return;
                const desktop = e.matches;
                try {
                    map.setLayerZoomRange('inspection_points', desktop ? 7 : 9, 24);
                    map.setPaintProperty('inspection_points', 'circle-radius', desktop
                        ? ['interpolate', ['linear'], ['zoom'], 7, 3, 10, 4.5, 14, 6, 16, 7]
                        : ['interpolate', ['linear'], ['zoom'], 9, 4, 12, 5.5, 16, 7]
                    );
                } catch (err) {
                    console.warn('Could not update inspection zoom range on resize:', err);
                }
                if (typeof checkLayerZoomHints === 'function') checkLayerZoomHints();
            };
            if (mql.addEventListener) {
                mql.addEventListener('change', handleMediaChange);
            } else if (mql.addListener) {
                mql.addListener(handleMediaChange);
            }
        }
    };

    function addTizRasterLayer(sourceId, layerId, fileName, bounds, maxzoom, checkboxId) {
        if (!map.getSource(sourceId)) {
            map.addSource(sourceId, {
                type: 'raster',
                url: `pmtiles://${DATA_BASE_URL}/${fileName}`,
                tileSize: 512,
                bounds: bounds,
                minzoom: 5,
                maxzoom: maxzoom,
                attribution: 'NBRO (TIZ)'
            });
        }
        if (!map.getLayer(layerId)) {
            const opEl = document.getElementById('opacity-tiz');
            const initOpacity = opEl ? (parseInt(opEl.value, 10) / 100) : 0.65;
            const cbEl = document.getElementById(checkboxId);
            map.addLayer({
                'id': layerId,
                'type': 'raster',
                'source': sourceId,
                'paint': {
                    'raster-opacity': initOpacity,
                    'raster-resampling': 'nearest',
                    'raster-fade-duration': 0
                },
                'layout': { 'visibility': (cbEl && cbEl.checked) ? 'visible' : 'none' }
            }, 'z-index-4-zones');
        }
    }

    // 2. TOTAL IMPACT ZONE (TIZ) — 1:10,000 (Merged LiDAR & ALOS 5m Raster PMTiles)
    window.tizZonesLoaded = false;
    window.loadTizzones = function () {
        if (window.tizZonesLoaded) return;
        window.tizZonesLoaded = true;
        addTizRasterLayer('tiz_zones', 'tiz_zones_fill', 'tiz_10k.pmtiles', [79.8109, 5.9172, 81.7130, 8.2006], 14, 'layer-tiz');
    };

    // 2b. TOTAL IMPACT ZONE (TIZ) — 1:50,000 (Merged LiDAR & ALOS 5m Raster PMTiles)
    window.tizZones50kLoaded = false;
    window.loadTizzones50k = function () {
        if (window.tizZones50kLoaded) return;
        window.tizZones50kLoaded = true;
        addTizRasterLayer('tiz_zones_50k', 'tiz_50k_fill', 'tiz_50k.pmtiles', [79.8109, 5.9172, 81.7130, 8.2006], 14, 'layer-tiz-50k');
    };

    // 2c. TOTAL IMPACT ZONE (TIZ) — ML Kegalle (LiDAR 5m Raster PMTiles)
    window.tizMlKegalleLoaded = false;
    window.loadTizMlKegalle = function () {
        if (window.tizMlKegalleLoaded) return;
        window.tizMlKegalleLoaded = true;
        addTizRasterLayer('tiz_ml_kegalle', 'tiz_ml_kegalle_layer', 'tiz_ml_kegalle.pmtiles', [80.2245, 7.0209, 80.5368, 7.2721], 14, 'layer-tiz-ml-kegalle');
    };

    // 2d. TOTAL IMPACT ZONE (TIZ) — ML ALOS (12.5m Raster PMTiles)
    window.tizMlAlosLoaded = false;
    window.loadTizMlAlos = function () {
        if (window.tizMlAlosLoaded) return;
        window.tizMlAlosLoaded = true;
        addTizRasterLayer('tiz_ml_alos', 'tiz_ml_alos_layer', 'tiz_ml_alos.pmtiles', [79.8109, 6.0693, 81.7130, 8.2006], 13, 'layer-tiz-ml-alos');
    };

    // ARG Rain Gauges & Thiessen Polygons
    window.argLayersLoaded = false;
    window.loadARGLayers = function () {
        if (window.argLayersLoaded) return;
        window.argLayersLoaded = true;

        const thiessenVisible = (DOM.layerThiess || document.getElementById('layer-arg-thiessen'))?.checked ? 'visible' : 'none';
        const locationsVisible = (DOM.layerArg || document.getElementById('layer-arg-locations'))?.checked ? 'visible' : 'none';

        // Thiessen Polygons Source & Layer
        map.addSource('arg_thiessen', {
            type: 'geojson',
            data: `${DATA_BASE_URL}/arg_thiessen.geojson`,
            tolerance: 1.5
        });
        map.addLayer({
            'id': 'arg_thiessen_fill',
            'type': 'fill', 'source': 'arg_thiessen',
            'paint': {
                'fill-color': ['get', '_color'], // Distinct color per polygon
                'fill-opacity': 0.35, 
                'fill-outline-color': '#1e293b'
            },
            'layout': { 'visibility': thiessenVisible }
        }, 'z-index-4-zones'); 

        // Create a square icon for rain gauges (distinct from Inspection circles)
        const sqSize = 14;
        const sqCanvas = document.createElement('canvas');
        sqCanvas.width = sqSize;
        sqCanvas.height = sqSize;
        const sqCtx = sqCanvas.getContext('2d');
        sqCtx.fillStyle = '#1e293b'; // Dark/black fill
        sqCtx.fillRect(0, 0, sqSize, sqSize);
        sqCtx.strokeStyle = '#ffffff'; // White border
        sqCtx.lineWidth = 2;
        sqCtx.strokeRect(1, 1, sqSize - 2, sqSize - 2);
        const sqImgData = sqCtx.getImageData(0, 0, sqSize, sqSize);
        if (!map.hasImage('square-marker')) {
            map.addImage('square-marker', { width: sqSize, height: sqSize, data: new Uint8Array(sqImgData.data.buffer) });
        }

        // Point Locations Source & Layer (Symbol with square icon)
        map.addSource('arg_locations', {
            type: 'geojson',
            data: `${DATA_BASE_URL}/arg_locations.geojson`
        });
        map.addLayer({
            'id': 'arg_locations_points',
            'type': 'symbol', 'source': 'arg_locations',
            'layout': {
                'icon-image': 'square-marker',
                'icon-size': 1,
                'icon-allow-overlap': true,
                'visibility': locationsVisible
            }
        }, 'z-index-6-top');
        attachLayerHover('arg_locations_points'); // IMP 5 FIX
    };

    // 4. CONTOURS & SATELLITE LAYERS

    // Contours Lazy
    window.contoursLoaded = false;
    window.loadContours = function () {
        if (window.contoursLoaded) return;
        window.contoursLoaded = true;

        // Check if source exists (satellite might share it? no)
        map.addSource('contours', {
            type: 'vector',
            url: `pmtiles://${DATA_BASE_URL}/Contour_20M.pmtiles`,
            attribution: 'NBRO',
            minzoom: 11,
            maxzoom: 12 // LAYER-FIX-4: PMTiles data ends at z12; overzoom beyond z12 to prevent vanishing at z13+
        });

        map.addLayer({
            'id': 'contours_line',
            'type': 'line', 'source': 'contours', 'source-layer': 'Contour_20M',
            'minzoom': 11,
            'paint': {
                'line-color': '#57534e', 'line-width': 1, 'line-opacity': 0.6
            },
            'layout': { 'visibility': 'visible' }
        }, 'z-index-5-overlays');
    };


    // 5. SATELLITE LANDSLIDES (Lazy — vector PMTiles from Cloudflare R2)
    window.satelliteLsLoaded = false;
    window.loadSatelliteLs = function () {
        if (window.satelliteLsLoaded) return;
        window.satelliteLsLoaded = true;

        map.addSource('satellite_landslides', {
            type: 'vector',
            url: `pmtiles://${DATA_BASE_URL}/satellite_landslides.pmtiles`,
            attribution: 'Human Settlement & Planning Division',
            minzoom: 7,
            maxzoom: 18
        });

        // 1. Semi-transparent Orange Polygon Fill
        map.addLayer({
            'id': 'satellite_polygons_fill',
            'type': 'fill',
            'source': 'satellite_landslides',
            'source-layer': 'satellite_landslides',
            'filter': ['==', ['get', 'type'], 'landslide_polygon'],
            'paint': {
                'fill-color': '#f97316',
                'fill-opacity': 0.45
            },
            'layout': { 'visibility': 'visible' }
        }, 'z-index-5-overlays');

        // 2. Crisp Solid Dark-Orange Outline
        map.addLayer({
            'id': 'satellite_polygons_line',
            'type': 'line',
            'source': 'satellite_landslides',
            'source-layer': 'satellite_landslides',
            'filter': ['==', ['get', 'type'], 'landslide_polygon'],
            'paint': {
                'line-color': '#c2410c',
                'line-width': 2
            },
            'layout': { 'visibility': 'visible' }
        }, 'z-index-5-overlays');

        // 3. Incident Points
        map.addLayer({
            'id': 'satellite_points',
            'type': 'circle',
            'source': 'satellite_landslides',
            'source-layer': 'satellite_landslides',
            'filter': ['==', ['get', 'type'], 'incident_point'],
            'paint': {
                'circle-radius': 6,
                'circle-color': '#ea580c',
                'circle-stroke-width': 1.5,
                'circle-stroke-color': '#ffffff'
            },
            'layout': { 'visibility': 'visible' }
        }, 'z-index-5-overlays');
        attachLayerHover('satellite_polygons_fill'); // IMP 5 FIX
        attachLayerHover('satellite_points'); // IMP 5 FIX
    };

    // 🛸 Drone 3D Surveys Layer Loader (LiDAR & Photogrammetry)
    window.droneSurveysLoaded = false;
    window.loadDroneSurveys = function () {
        if (window.droneSurveysLoaded) return;
        window.droneSurveysLoaded = true;

        const droneDataUrl = isLocal ? 'drone_surveys.geojson' : `${DATA_BASE_URL}/drone_surveys.geojson`;
        map.addSource('drone_surveys_source', {
            type: 'geojson',
            data: droneDataUrl
        });

        // 1. Soft pulsing cyan outer halo
        map.addLayer({
            'id': 'drone_surveys_glow',
            'type': 'circle',
            'source': 'drone_surveys_source',
            'paint': {
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 7, 10, 11, 14, 16],
                'circle-color': '#06b6d4',
                'circle-opacity': 0.35,
                'circle-stroke-width': 1.5,
                'circle-stroke-color': '#22d3ee',
                'circle-stroke-opacity': 0.7
            },
            'layout': { 'visibility': 'visible' }
        }, 'z-index-5-overlays');

        // 2. Crisp core point (Cyan for LiDAR, Violet for Photogrammetry)
        map.addLayer({
            'id': 'drone_surveys_points',
            'type': 'circle',
            'source': 'drone_surveys_source',
            'paint': {
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 4.5, 10, 6, 14, 8],
                'circle-color': [
                    'case',
                    ['==', ['get', 'survey_type'], 'Photogrammetry'],
                    '#a855f7',
                    '#06b6d4'
                ],
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff'
            },
            'layout': { 'visibility': 'visible' }
        }, 'z-index-5-overlays');

        attachLayerHover('drone_surveys_points');
    };


    // PERF-MOB-1: Defer dashboard/search fetch until AFTER the map renders its first frame.
    // This prevents summary.json + search_index.json (~1MB) from racing with initial PMTiles tile requests.
    map.once('idle', () => {
        // Use requestIdleCallback on mobile when available, else small timeout
        if (window.requestIdleCallback) {
            requestIdleCallback(() => loadDashboardAndSearchData(), { timeout: 3000 });
        } else {
            setTimeout(() => loadDashboardAndSearchData(), 600);
        }
    });

    // Smart unified canvas click listener that prioritizes point features (inspection points) over background polygons
    map.on('click', (e) => {
        // Don't open popups while measurement tool is active
        if (isMeasuring) return;

        const isMobile = window.innerWidth <= 768;

        // 1. POINT LAYERS (Top Priority) — inspection points, drone survey points, satellite incident points, rain gauges
        const pointLayers = [
            'inspection_points',
            'drone_surveys_points',
            'satellite_points',
            'arg_locations_points'
        ].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');

        // Generous touch hit radius for small point markers (32px on mobile = 64x64px comfortable tap box)
        const pointRadius = isMobile ? 32 : 16;
        const pointBbox = [
            [e.point.x - pointRadius, e.point.y - pointRadius],
            [e.point.x + pointRadius, e.point.y + pointRadius]
        ];

        let pointFeatures = [];
        if (pointLayers.length > 0) {
            pointFeatures = map.queryRenderedFeatures(pointBbox, { layers: pointLayers });
        }

        if (pointFeatures && pointFeatures.length > 0) {
            // Find the closest point feature to where the user actually touched
            let bestFeature = pointFeatures[0];
            let minDistance = Infinity;

            for (const feat of pointFeatures) {
                if (feat.geometry && feat.geometry.type === 'Point') {
                    const screenPt = map.project(feat.geometry.coordinates);
                    const dist = Math.hypot(screenPt.x - e.point.x, screenPt.y - e.point.y);
                    // Priority bonus for inspection_points
                    const bonus = (feat.layer && feat.layer.id === 'inspection_points') ? -5 : 0;
                    if (dist + bonus < minDistance) {
                        minDistance = dist + bonus;
                        bestFeature = feat;
                    }
                }
            }

            // Always anchor popup directly on the feature's true coordinates for pixel-perfect positioning
            const coords = (bestFeature.geometry && bestFeature.geometry.coordinates) 
                ? bestFeature.geometry.coordinates 
                : e.lngLat;
            showPopupForFeature(bestFeature, coords);
            return; // Point was found and displayed — stop here! Background polygons NEVER intercept!
        }

        // 2. POLYGON OVERLAYS (Secondary Priority — ONLY when clicking clear open space away from points)
        // NOTE: hazard_10k_fill and hazard_50k_fill are visual zonation basemaps (explained in Legend)
        // and are excluded to avoid unwanted raw "Feature Information" debug popups on map taps.
        const polygonLayers = [
            'satellite_polygons_fill',
            'satellite_polygons_line'
        ].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');

        if (polygonLayers.length > 0) {
            const polyBbox = [
                [e.point.x - 6, e.point.y - 6],
                [e.point.x + 6, e.point.y + 6]
            ];
            const polyFeatures = map.queryRenderedFeatures(polyBbox, { layers: polygonLayers });
            if (polyFeatures && polyFeatures.length > 0) {
                const selectedPoly = polyFeatures.find(f => f.layer && (f.layer.id === 'satellite_polygons_fill' || f.layer.id === 'satellite_polygons_line')) ||
                                     polyFeatures[0];
                showPopupForFeature(selectedPoly, e.lngLat);
                return;
            }
        }
    });

    // Right-click (desktop) / long-press (mobile) Site Hazard & Rainfall Context inspector on any location
    map.on('contextmenu', (e) => {
        if (isMeasuring) return;
        const { lng, lat } = e.lngLat;
        if (lng >= 79.2 && lng <= 82.5 && lat >= 5.5 && lat <= 10.1 && typeof window.showSiteHazardContextPopup === 'function') {
            window.showSiteHazardContextPopup(e.point, e.lngLat);
        }
    });

    // Cursor hover feedback across interactive layers (attached safely to existing or lazy-loaded layers)
    function attachLayerHover(layerId) {
        if (!map.getLayer(layerId) || (map._hoverBound && map._hoverBound[layerId])) return;
        map._hoverBound = map._hoverBound || {};
        map._hoverBound[layerId] = true;
        map.on('mouseenter', layerId, () => { if (map.getLayer(layerId)) map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', layerId, () => { if (map.getLayer(layerId)) map.getCanvas().style.cursor = ''; });
    }

    ['inspection_points', 'drone_surveys_points', 'satellite_points', 'arg_locations_points', 'satellite_polygons_fill', 'satellite_polygons_line'].forEach(layerId => {
        if (map.getLayer(layerId)) attachLayerHover(layerId);
    });

    // Check for newly added layers on style data changes
    map.on('styledata', () => {
        ['inspection_points', 'drone_surveys_points', 'satellite_points', 'arg_locations_points', 'satellite_polygons_fill', 'satellite_polygons_line'].forEach(layerId => {
            if (map.getLayer(layerId)) attachLayerHover(layerId);
        });
    });

    // Auto-load any lazy layers whose checkboxes were checked before map.on('load') fired
    const lazyBootLoaders = [
        ['layer-10k', () => !window.hazard10kLoaded && window.loadHazard10k && window.loadHazard10k()],
        ['layer-ml-kegalle', () => !window.hazardMlKegalleLoaded && window.loadHazardMlKegalle && window.loadHazardMlKegalle()],
        ['layer-ml-alos', () => !window.hazardMlAlosLoaded && window.loadHazardMlAlos && window.loadHazardMlAlos()],
        ['layer-contours', () => !window.contoursLoaded && window.loadContours && window.loadContours()],
        ['layer-inspection', () => !window.inspectionLoaded && window.loadInspection && window.loadInspection()],
        ['layer-tiz', () => !window.tizZonesLoaded && window.loadTizzones && window.loadTizzones()],
        ['layer-tiz-50k', () => !window.tizZones50kLoaded && window.loadTizzones50k && window.loadTizzones50k()],
        ['layer-tiz-ml-kegalle', () => !window.tizMlKegalleLoaded && window.loadTizMlKegalle && window.loadTizMlKegalle()],
        ['layer-tiz-ml-alos', () => !window.tizMlAlosLoaded && window.loadTizMlAlos && window.loadTizMlAlos()],
        ['layer-arg-locations', () => !window.argLayersLoaded && window.loadARGLayers && window.loadARGLayers()],
        ['layer-arg-thiessen', () => !window.argLayersLoaded && window.loadARGLayers && window.loadARGLayers()],
        ['layer-satellite-ls', () => !window.satelliteLsLoaded && window.loadSatelliteLs && window.loadSatelliteLs()],
        ['layer-drone-surveys', () => !window.droneSurveysLoaded && window.loadDroneSurveys && window.loadDroneSurveys()]
    ];
    for (const [cbId, runLoader] of lazyBootLoaders) {
        const cbEl = document.getElementById(cbId);
        if (cbEl && cbEl.checked) runLoader();
    }

    // Map loaded - hide loading indicator with smooth transition
    updateProgress(100, 'Map ready!');
    setTimeout(() => {
        const loader = document.getElementById('loading-indicator');
        if (loader) loader.classList.remove('active');
    }, 500);

    // Notify user if a data source fails to load
    map.on('error', (e) => {
        const msg = (e.error && e.error.message) ? e.error.message : '';
        if (msg.includes('inspection_reports')) {
            showToast('⚠️ Inspection Reports failed to load. Check R2 bucket.', 'error');
        } else if (msg.includes('kegalle_ml_susceptibility')) {
            showToast('⚠️ Kegalle ML Map failed to load. Check R2 bucket.', 'error');
        } else if (msg.includes('alos_ml_susceptibility')) {
            showToast('⚠️ ALOS ML Map failed to load. Check R2 bucket.', 'error');
        } else if (msg.includes('tiz_')) {
            showToast('⚠️ TIZ layer failed to load. Check R2 bucket.', 'error');
        } else if (msg.includes('404')) {
            console.warn('Map source error (404):', msg);
        }
    });
});

// FAILSAFE: Force remove loader after 10 seconds if it gets stuck
setTimeout(() => {
    const loader = document.getElementById('loading-indicator');
    if (loader && loader.classList.contains('active')) {
        console.warn('Loader stuck, forcing removal.');
        loader.classList.remove('active');
        showToast('Network slow, but map is usable.', 'info');
    }
}, 10000);

// BUG 2 FIX: Stop GPS watch when user navigates away to prevent battery drain
window.addEventListener('beforeunload', () => {
    if (window.watchId !== null && window.watchId !== undefined) {
        navigator.geolocation.clearWatch(window.watchId);
        window.watchId = null;
    }
});

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getPropVal(props, targetKeys) {
    if (!props) return '';
    for (const key in props) {
        const cleanKey = key.trim().toLowerCase();
        for (const tk of targetKeys) {
            if (cleanKey === tk.trim().toLowerCase()) {
                const val = props[key];
                if (val !== null && val !== undefined && String(val).trim() !== '' && String(val).trim() !== 'N/A') {
                    return String(val).trim();
                }
            }
        }
    }
    return '';
}

function showPopupForFeature(feature, coordinates) {
    if (!feature || !coordinates) return;
    const props = feature.properties || {};
    const layerId = feature.layer ? feature.layer.id : '';

    let content = '';

    if (layerId === 'inspection_points') {
        const rawRef = getPropVal(props, ['Ref. Code', 'Ref. No.', 'Reference Number', 'Ref No', 'Name']) || 'N/A';
        const refNo = String(rawRef).replace(/NBRO/g, 'NBRI');
        const risk = getPropVal(props, ['HR (Priority level)', 'Risk level', 'Risk']) || 'N/A';

        // Badge styling based on risk (HR1, HR2, HR3 use 3 distinct shades of Red)
        let badgeColor = '#3b82f6'; // default blue
        let badgeBg = 'rgba(59, 130, 246, 0.15)';
        const riskUpper = risk.toString().toUpperCase();
        if (riskUpper.includes('P1') || riskUpper.includes('HR1') || riskUpper.includes('HR 1')) {
            badgeColor = '#7f1d1d'; // Dark Crimson Red
            badgeBg = 'rgba(127, 29, 29, 0.25)';
        } else if (riskUpper.includes('P2') || riskUpper.includes('HR2') || riskUpper.includes('HR 2')) {
            badgeColor = '#dc2626'; // Pure Medium Red
            badgeBg = 'rgba(220, 38, 38, 0.25)';
        } else if (riskUpper.includes('P3') || riskUpper.includes('HR3') || riskUpper.includes('HR 3')) {
            badgeColor = '#f87171'; // Light Coral Red
            badgeBg = 'rgba(248, 113, 113, 0.25)';
        } else if (riskUpper.includes('HR')) {
            badgeColor = '#dc2626'; // Generic HR Red
            badgeBg = 'rgba(220, 38, 38, 0.25)';
        } else if (riskUpper.includes('MR') || riskUpper.includes('MEDIUM')) {
            badgeColor = '#eab308'; // Gold Yellow
            badgeBg = 'rgba(234, 179, 8, 0.15)';
        } else if (riskUpper.includes('LR') || riskUpper.includes('LOW')) {
            badgeColor = '#10b981'; // Green
            badgeBg = 'rgba(16, 185, 129, 0.15)';
        }

        // Build list of details dynamically
        let detailsHtml = '';
        const skipKeys = [
            'latitude', 'longitude', 'gps', 'e', 'n', 'x', 'y', 'coordinate', 'coordinates', 'geometry', 'fid', 'objectid', 
            'source file', 'source sheet', 'typing', 'name', 'name of landslide victim', 'nic'
        ];

        for (const key in props) {
            if (props[key] !== null && props[key] !== undefined) {
                const valStr = props[key].toString().trim();
                const lowerVal = valStr.toLowerCase();
                
                // Hide empty, null, N/A, nan, None, or zero placeholder values completely
                if (valStr === '' || lowerVal === 'n/a' || lowerVal === 'nan' || lowerVal === 'none' || 
                    lowerVal === 'null' || lowerVal === '<null>' || lowerVal === '-' || lowerVal === '0' || lowerVal === '0.0') {
                    continue;
                }

                const cleanKey = key.trim();
                const lowerKey = cleanKey.toLowerCase();
                
                // Skip coordinates, person name, and duplicate _1/_2/unnamed columns
                if (skipKeys.includes(lowerKey) || 
                    lowerKey.includes('gps') || lowerKey.startsWith('unnamed') || lowerKey.endsWith('_1') || lowerKey.endsWith('_2') ||
                    lowerKey === 'e' || lowerKey === 'n' || lowerKey === 'x' || lowerKey === 'y') {
                    continue;
                }

                // If key is Ref. Code or Ref. No., it is already shown in the popup header
                if (lowerKey === 'ref. code' || lowerKey === 'ref. no.' || lowerKey === 'ref no' || lowerKey === 'reference number') {
                    continue;
                }

                detailsHtml += `
                    <div style="margin-bottom: 8px; display: flex; flex-direction: column; gap: 2px; border-bottom: 1px solid rgba(255,255,255,0.05); padding-bottom: 6px;">
                        <span style="color: #94a3b8; font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;">${escapeHtml(cleanKey)}</span>
                        <span style="color: #fff; font-size: 0.8rem; line-height: 1.4; word-break: break-word;">${escapeHtml(valStr)}</span>
                    </div>
                `;
            }
        }

        content = `
            <div class="custom-popup-container" style="display: flex; flex-direction: column; max-height: min(420px, 60vh); width: 290px; box-sizing: border-box; overflow: hidden;">
                <div style="padding: 12px 14px 8px 14px; display: flex; align-items: center; justify-content: space-between; gap: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); background: rgba(15, 23, 42, 0.98); flex-shrink: 0; padding-right: 28px;">
                    <span style="font-weight: 700; color: #fff; font-size: 0.85rem; word-break: break-all; flex: 1; min-width: 0;">📍 Ref: ${escapeHtml(refNo)}</span>
                    <span style="padding: 2px 8px; border-radius: 20px; font-size: 0.65rem; font-weight: 700; border: 1px solid ${badgeColor}; color: ${badgeColor}; background: ${badgeBg}; white-space: nowrap; flex-shrink: 0;">${escapeHtml(risk)}</span>
                </div>
                <div class="custom-popup-scroll" style="padding: 10px 14px 14px 14px; flex: 1 1 auto; overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior: contain;">
                    ${detailsHtml || '<div style="color:#94a3b8; font-size:0.75rem;">No details available</div>'}
                </div>
            </div>
        `;
    } else if (layerId === 'tiz_zones_fill' || layerId === 'tiz_50k_fill') {
        const dn = parseInt(props.DN);
        const riskLevel = dn === 10 ? 'Red Zone' : (dn === 20 ? 'Yellow Zone' : 'Unknown');
        const badgeColor = dn === 10 ? '#ef4444' : '#facc15';
        const badgeBg = dn === 10 ? 'rgba(239, 68, 68, 0.15)' : 'rgba(250, 204, 21, 0.15)';
        content = `
            <div style="padding: 14px; font-family: system-ui, -apple-system, sans-serif; min-width: 200px;">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px;">
                    <span style="padding: 2px 8px; border-radius: 20px; font-size: 0.65rem; font-weight: 700; border: 1px solid ${badgeColor}; color: ${badgeColor}; background: ${badgeBg}; white-space: nowrap;">${riskLevel}</span>
                </div>
                <div style="font-size: 0.8rem; color: #e2e8f0;"><b>Total Impact Zone (TIZ)</b></div>
            </div>
        `;
    } else if (layerId === 'satellite_polygons_fill' || layerId === 'satellite_polygons_line' || layerId === 'satellite_points') {
        const featType = props.type === 'incident_point' ? 'Incident Point' : 'Landslide Polygon';
        const name = props.Name || props.name || props.ID || 'Satellite Detected Landslide';
        const dist = props.District || props.district || '';
        const dsd = props.DSD || props.dsd || '';
        const gnd = props.GND || props.gnd || '';

        // Measurements & Topography
        const areaHa = props.Area_ha != null ? Number(props.Area_ha).toFixed(3) : null;
        const areaSqm = props.Area_sqm != null ? Math.round(Number(props.Area_sqm)).toLocaleString() : null;
        const perim = props.Perim_m != null ? Math.round(Number(props.Perim_m)).toLocaleString() : null;
        const maxLen = props.MaxLen_m != null ? Math.round(Number(props.MaxLen_m)).toLocaleString() : null;
        const maxWid = props.MaxWid_m != null ? Math.round(Number(props.MaxWid_m)).toLocaleString() : null;
        const elevDrop = props.ElevDrop_m != null ? Math.round(Number(props.ElevDrop_m)).toLocaleString() : null;
        const minElev = props.MinElev_m != null ? Math.round(Number(props.MinElev_m)).toLocaleString() : null;
        const maxElev = props.MaxElev_m != null ? Math.round(Number(props.MaxElev_m)).toLocaleString() : null;

        content = `
            <div style="padding: 12px 14px; font-family: system-ui, -apple-system, sans-serif; min-width: 240px; max-width: 310px;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px; padding-right: 20px;">
                    <span style="font-weight: 700; color: #fff; font-size: 0.85rem;">🛰️ ${escapeHtml(name)}</span>
                    <span style="padding: 2px 8px; border-radius: 20px; font-size: 0.65rem; font-weight: 700; border: 1px solid #f97316; color: #f97316; background: rgba(249, 115, 22, 0.15); white-space: nowrap;">${escapeHtml(featType)}</span>
                </div>
                <div style="font-size: 0.75rem; color: #cbd5e1; line-height: 1.55; display: flex; flex-direction: column; gap: 3px;">
                    ${(dist || dsd || gnd) ? `
                    <div style="border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 5px; margin-bottom: 3px;">
                        ${dist ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">District:</span> <b style="color:#fff;">${escapeHtml(dist)}</b></div>` : ''}
                        ${dsd ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">DSD:</span> <b style="color:#fff;">${escapeHtml(dsd)}</b></div>` : ''}
                        ${gnd ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">GND:</span> <b style="color:#fff;">${escapeHtml(gnd)}</b></div>` : ''}
                    </div>
                    ` : ''}
                    ${areaHa ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">Area:</span> <b style="color:#38bdf8;">${areaHa} ha</b> ${areaSqm ? `<span style="color:#64748b; font-size:0.68rem;">(${areaSqm} m²)</span>` : ''}</div>` : ''}
                    ${(maxLen || maxWid) ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">Dimensions:</span> <b style="color:#fff;">${maxLen ? maxLen + 'm (L)' : ''} ${maxWid ? '× ' + maxWid + 'm (W)' : ''}</b></div>` : ''}
                    ${perim ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">Perimeter:</span> <b style="color:#fff;">${perim} m</b></div>` : ''}
                    ${elevDrop ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">Elevation Drop:</span> <b style="color:#fff;">${elevDrop} m</b> ${minElev && maxElev ? `<span style="color:#64748b; font-size:0.68rem;">(${minElev}m – ${maxElev}m)</span>` : ''}</div>` : ''}
                    <div style="margin-top: 4px; padding-top: 4px; border-top: 1px solid rgba(255,255,255,0.06); color:#64748b; font-size:0.68rem;"><b>Source:</b> Satellite Imagery Analysis</div>
                </div>
            </div>
        `;
    } else if (layerId === 'drone_surveys_points') {
        const siteName = props.site_name || 'Drone Damage Survey';
        const district = props.district || '';
        const dsd = props.dsd || '';
        const gnd = props.gnd || '';
        const village = props.village || '';
        const surveyType = props.survey_type || 'UAV Survey';
        const surveyDate = props.survey_date || 'N/A';
        const officer = props.officer || '';
        const modelLink = props.model_link || '';
        const matchStatus = props.match_status || '';
        const initH = props.init_height_m ? `${props.init_height_m} m` : null;
        const lengthM = props.length_m ? `${props.length_m} m` : null;
        const widthM = props.init_width_m ? `${props.init_width_m} m` : null;
        const depH = props.deposition_height_m ? `${props.deposition_height_m} m` : null;

        const isLidar = surveyType.toLowerCase().includes('lidar');
        const badgeColor = isLidar ? '#06b6d4' : '#a855f7';
        const badgeBg = isLidar ? 'rgba(6, 182, 212, 0.2)' : 'rgba(168, 85, 247, 0.2)';

        let actionBtnHtml = '';
        if (modelLink && /^https?:\/\//i.test(modelLink.trim())) {
            actionBtnHtml = `
                <a href="${escapeHtml(modelLink.trim())}" target="_blank" rel="noopener noreferrer" 
                   style="display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 10px; padding: 10px 14px; background: linear-gradient(135deg, #06b6d4, #2563eb); color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 0.82rem; box-shadow: 0 4px 12px rgba(6, 182, 212, 0.4); transition: transform 0.2s, box-shadow 0.2s;">
                    <span>🌐 Open 3D Model (Agisoft)</span>
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                </a>
            `;
        } else {
            actionBtnHtml = `
                <div style="margin-top: 8px; padding: 6px 10px; background: rgba(255,255,255,0.06); border-radius: 6px; text-align: center; font-size: 0.72rem; color: #94a3b8;">
                    ⏳ 3D Model Processing / Field Record
                </div>
            `;
        }

        content = `
            <div style="padding: 12px 14px; font-family: system-ui, -apple-system, sans-serif; min-width: 260px; max-width: 320px;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px; padding-right: 20px;">
                    <div style="display: flex; align-items: center; gap: 6px; min-width: 0;">
                        <span style="font-size: 1rem;">🛸</span>
                        <span style="font-weight: 700; color: #fff; font-size: 0.85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(siteName)}</span>
                    </div>
                    <span style="padding: 2px 8px; border-radius: 20px; font-size: 0.65rem; font-weight: 700; border: 1px solid ${badgeColor}; color: ${badgeColor}; background: ${badgeBg}; white-space: nowrap; flex-shrink: 0;">${escapeHtml(surveyType)}</span>
                </div>
                <div style="font-size: 0.75rem; color: #cbd5e1; line-height: 1.5; display: flex; flex-direction: column; gap: 3px;">
                    <div style="border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 5px; margin-bottom: 3px;">
                        <div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">Location:</span> <b style="color:#fff;">${escapeHtml(district)}</b> &bull; ${escapeHtml(dsd)}${gnd ? ` &bull; ${escapeHtml(gnd)}` : ''}</div>
                        ${village ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">Village:</span> <b style="color:#fff;">${escapeHtml(village)}</b></div>` : ''}
                    </div>
                    ${matchStatus ? `
                        <div style="margin-bottom: 4px; padding: 4px 8px; background: rgba(249, 115, 22, 0.15); border: 1px solid rgba(249, 115, 22, 0.3); border-radius: 6px; font-size: 0.7rem; color: #fdba74;">
                            🛰️ <b>Satellite Landslide:</b> ${escapeHtml(matchStatus)}
                        </div>
                    ` : ''}
                    ${(lengthM || widthM || initH || depH) ? `
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin: 4px 0; background: rgba(255,255,255,0.03); padding: 6px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.06);">
                        ${lengthM ? `<div><span style="color:#94a3b8; font-size:0.65rem; display:block;">Length</span><b style="color:#fff;">${escapeHtml(lengthM)}</b></div>` : ''}
                        ${widthM ? `<div><span style="color:#94a3b8; font-size:0.65rem; display:block;">Width</span><b style="color:#fff;">${escapeHtml(widthM)}</b></div>` : ''}
                        ${initH ? `<div><span style="color:#94a3b8; font-size:0.65rem; display:block;">Initiation Ht</span><b style="color:#fff;">${escapeHtml(initH)}</b></div>` : ''}
                        ${depH ? `<div><span style="color:#94a3b8; font-size:0.65rem; display:block;">Deposition Ht</span><b style="color:#fff;">${escapeHtml(depH)}</b></div>` : ''}
                    </div>
                    ` : ''}
                    <div style="font-size: 0.68rem; color: #94a3b8; margin-top: 2px;">
                        <span>📅 Survey Date: ${escapeHtml(surveyDate)}</span>
                        ${officer ? `<br><span>👷 Officer: ${escapeHtml(officer)}</span>` : ''}
                    </div>
                    ${actionBtnHtml}
                </div>
            </div>
        `;
    } else if (layerId === 'arg_locations_points') {
        const stationName = getPropVal(props, ['Location', 'Station', 'Name', 'ARG_Name', 'Site']) || 'ARG Weather Station';
        const district = getPropVal(props, ['District', 'district']);
        const dsd = getPropVal(props, ['DSD', 'dsd']);
        const stationId = getPropVal(props, ['Station_ID', 'ID', 'Code', 'Ref']);
        const extraRows = Object.entries(props)
            .filter(([k, v]) => {
                const lk = k.toLowerCase();
                return !['objectid', 'fid', 'geometry', 'location', 'station', 'name', 'district', 'dsd', 'latitude', 'longitude', 'lat', 'lon', 'x', 'y'].includes(lk)
                    && v !== null && v !== undefined && String(v).trim() !== '' && String(v).trim().toLowerCase() !== 'n/a';
            })
            .slice(0, 6)
            .map(([k, v]) => `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">${escapeHtml(k)}:</span> <b style="color:#fff;">${escapeHtml(v)}</b></div>`)
            .join('');
        content = `
            <div style="padding: 12px 14px; font-family: system-ui, -apple-system, sans-serif; min-width: 220px; max-width: 300px;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px; padding-right: 20px;">
                    <span style="font-weight: 700; color: #fff; font-size: 0.85rem;">🌦️ ${escapeHtml(stationName)}</span>
                    <span style="padding: 2px 8px; border-radius: 20px; font-size: 0.65rem; font-weight: 700; border: 1px solid #38bdf8; color: #38bdf8; background: rgba(56, 189, 248, 0.15); white-space: nowrap;">ARG Gauge</span>
                </div>
                <div style="font-size: 0.75rem; color: #cbd5e1; line-height: 1.55; display: flex; flex-direction: column; gap: 3px;">
                    ${stationId ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">Station Code:</span> <b style="color:#fff;">${escapeHtml(stationId)}</b></div>` : ''}
                    ${district ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">District:</span> <b style="color:#fff;">${escapeHtml(district)}</b></div>` : ''}
                    ${dsd ? `<div><span style="color:#94a3b8; font-size:0.7rem; font-weight:600;">DSD:</span> <b style="color:#fff;">${escapeHtml(dsd)}</b></div>` : ''}
                    ${extraRows}
                    <div style="margin-top: 4px; padding-top: 4px; border-top: 1px solid rgba(255,255,255,0.06); color:#64748b; font-size:0.68rem;">Automatic Rain Gauge Station (NBRO)</div>
                </div>
            </div>
        `;
    } else {
        // Clean fallback for any other layer, filtering out raw database IDs
        const cleanProps = Object.entries(props).filter(([k, v]) => {
            const lk = k.toLowerCase();
            return !['objectid', 'fid', 'gridcode', 'shape_length', 'shape_area', 'geometry'].includes(lk) && v !== null && v !== undefined && String(v).trim() !== '';
        });
        if (cleanProps.length === 0) return; // Don't pop up empty or raw internal metadata
        content = '<div class="popup-title">Feature Information</div><div class="popup-info">';
        for (const [k, v] of cleanProps) {
            content += `<b>${escapeHtml(k)}:</b> ${escapeHtml(v)}<br>`;
        }
        content += '</div>';
    }

    if (window.activeFeaturePopup) {
        window.activeFeaturePopup.remove();
        window.activeFeaturePopup = null;
    }
    if (typeof window.closeWeatherPopup === 'function') {
        window.closeWeatherPopup();
    }

    const popup = new maplibregl.Popup({ 
        className: 'custom-modern-popup',
        maxWidth: '320px',
        closeButton: true,
        closeOnClick: true
    })
        .setLngLat(coordinates)
        .setHTML(content)
        .addTo(map);
    window.activeFeaturePopup = popup;

    // CRITICAL MOBILE FIX: Stop touch/wheel propagation so swiping scrolls the popup
    // instead of panning the underlying MapLibre canvas!
    const popupElem = popup.getElement();
    if (popupElem) {
        ['touchstart', 'touchmove', 'touchend', 'wheel'].forEach(evtType => {
            popupElem.addEventListener(evtType, (ev) => {
                ev.stopPropagation();
            }, { passive: true });
        });
    }
}

function safeAddEventListener(id, event, callback) {
    const el = document.getElementById(id);
    if (el) el.addEventListener(event, callback);
}

safeAddEventListener('layer-10k', 'change', (e) => {
    // Load 1:10k on demand if user toggles it
    if (e.target.checked) {
        if (!window.hazard10kLoaded && typeof window.loadHazard10k === 'function') window.loadHazard10k();
        if (map.getZoom() < 12) {
            showToast('ℹ️ <b>Zoom 12+ Required for 1:10,000 Detail</b><br><br>Please zoom in closer on the map to view the 1:10,000 hazard map layer.', 'info');
        }
    }
    if (map.getLayer('hazard_10k_fill')) {
        map.setLayoutProperty('hazard_10k_fill', 'visibility', e.target.checked ? 'visible' : 'none');
    }

    // Dynamic zoom restriction: max zoom 18
    updateMaxZoom();
});

safeAddEventListener('opacity-10k', 'input', (e) => {
    const opacity = parseInt(e.target.value) / 100;
    if (map.getLayer('hazard_10k_fill')) {
        map.setPaintProperty('hazard_10k_fill', 'fill-opacity', opacity);
    }
});

safeAddEventListener('layer-50k', 'change', (e) => {
    if (map.getLayer('hazard_50k_fill')) {
        map.setLayoutProperty('hazard_50k_fill', 'visibility', e.target.checked ? 'visible' : 'none');
    }
    updateMaxZoom();
});

safeAddEventListener('opacity-50k', 'input', (e) => {
    const opacity = parseInt(e.target.value) / 100;
    if (map.getLayer('hazard_50k_fill')) {
        map.setPaintProperty('hazard_50k_fill', 'fill-opacity', opacity);
    }
});

const KEGALLE_ML_BOUNDS = [[80.1458, 6.8288], [80.5487, 7.3967]];
const ALOS_ML_BOUNDS = [[79.8966, 6.5399], [81.2739, 8.2005]];

safeAddEventListener('layer-ml-kegalle', 'change', (e) => {
    if (e.target.checked) {
        showToast(
            '⚠️ <b>INTERNAL USE ONLY</b><br><br>The ML Susceptibility Map (Kegalle) is a preliminary, machine-learning-derived product requiring field verification and further fine-tuning. This dataset is restricted to internal institutional use only as a decision-support tool and should not be used independently or considered as a final or authoritative assessment.',
            'warning'
        );
        if (!window.hazardMlKegalleLoaded && typeof window.loadHazardMlKegalle === 'function') {
            window.loadHazardMlKegalle();
        }
        const b = map.getBounds();
        const overlapsKegalle = b.getWest() <= 80.5487 && b.getEast() >= 80.1458 && b.getSouth() <= 7.3967 && b.getNorth() >= 6.8288;
        if (!overlapsKegalle || map.getZoom() < 9.5) {
            map.fitBounds(KEGALLE_ML_BOUNDS, { padding: window.innerWidth <= 768 ? 24 : 50, duration: 500 });
        }
    }
    if (map.getLayer('hazard_ml_kegalle_layer')) {
        map.setLayoutProperty('hazard_ml_kegalle_layer', 'visibility', e.target.checked ? 'visible' : 'none');
    }
    updateMaxZoom();
});

safeAddEventListener('zoom-ml-kegalle', 'click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cb = document.getElementById('layer-ml-kegalle');
    if (cb && !cb.checked) {
        cb.checked = true;
        cb.dispatchEvent(new Event('change'));
    } else {
        map.fitBounds(KEGALLE_ML_BOUNDS, { padding: window.innerWidth <= 768 ? 24 : 50, duration: 500 });
    }
});

safeAddEventListener('opacity-ml-kegalle', 'input', (e) => {
    const opacity = parseInt(e.target.value, 10) / 100;
    if (map.getLayer('hazard_ml_kegalle_layer')) {
        map.setPaintProperty('hazard_ml_kegalle_layer', 'raster-opacity', opacity);
    }
});

safeAddEventListener('layer-ml-alos', 'change', (e) => {
    if (e.target.checked) {
        showToast(
            '⚠️ <b>INTERNAL USE ONLY</b><br><br>The ML Susceptibility Map (ALOS · Clipped) is a preliminary, machine-learning-derived product requiring field verification and further fine-tuning. This dataset is restricted to internal institutional use only as a decision-support tool and should not be used independently or considered as a final or authoritative assessment.',
            'warning'
        );
        if (!window.hazardMlAlosLoaded && typeof window.loadHazardMlAlos === 'function') {
            window.loadHazardMlAlos();
        }
        const b = map.getBounds();
        const overlapsAlos = b.getWest() <= 81.2739 && b.getEast() >= 79.8966 && b.getSouth() <= 8.2005 && b.getNorth() >= 6.5399;
        if (!overlapsAlos || map.getZoom() < 7.5) {
            map.fitBounds(ALOS_ML_BOUNDS, { padding: window.innerWidth <= 768 ? 24 : 50, duration: 500 });
        }
    }
    if (map.getLayer('hazard_ml_alos_layer')) {
        map.setLayoutProperty('hazard_ml_alos_layer', 'visibility', e.target.checked ? 'visible' : 'none');
    }
    updateMaxZoom();
});

safeAddEventListener('zoom-ml-alos', 'click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cb = document.getElementById('layer-ml-alos');
    if (cb && !cb.checked) {
        cb.checked = true;
        cb.dispatchEvent(new Event('change'));
    } else {
        map.fitBounds(ALOS_ML_BOUNDS, { padding: window.innerWidth <= 768 ? 24 : 50, duration: 500 });
    }
});

safeAddEventListener('opacity-ml-alos', 'input', (e) => {
    const opacity = parseInt(e.target.value, 10) / 100;
    if (map.getLayer('hazard_ml_alos_layer')) {
        map.setPaintProperty('hazard_ml_alos_layer', 'raster-opacity', opacity);
    }
});

// Update max zoom based on active layers
function updateMaxZoom() {
    map.setMaxZoom(18);
}

// Update configuration toggles to use lazy loaders

safeAddEventListener('layer-contours', 'change', (e) => {
    if (e.target.checked && !window.contoursLoaded && typeof window.loadContours === 'function') window.loadContours();
    if (map.getLayer('contours_line')) map.setLayoutProperty('contours_line', 'visibility', e.target.checked ? 'visible' : 'none');
});


// B8 FIX: Track when user manually dismisses the filter panel — reset when inspection is toggled off
let userClosedQueryPanel = false;

safeAddEventListener('layer-inspection', 'change', (e) => {
    if (e.target.checked && !window.inspectionLoaded && typeof window.loadInspection === 'function') window.loadInspection();
    const visibility = e.target.checked ? 'visible' : 'none';
    if (map.getLayer('inspection_points')) map.setLayoutProperty('inspection_points', 'visibility', visibility);

    const advPanel        = document.getElementById('advanced-query-panel');
    const dashPanel       = document.getElementById('dashboard-panel');
    const mobileStrip     = document.getElementById('mobile-stats-strip');  // F7
    const hrBanner        = document.getElementById('hr-alert-banner');      // F3
    const toggleFilterBtn = document.getElementById('toggle-filter-btn');

    if (e.target.checked) {
        if (advPanel && !userClosedQueryPanel) {
            advPanel.style.display = 'flex';
            if (toggleFilterBtn) toggleFilterBtn.classList.add('active');
        }
        if (dashPanel)  dashPanel.style.display  = 'flex';
        if (mobileStrip) mobileStrip.style.display = 'flex'; // F7: show stats strip on mobile
    } else {
        if (advPanel)    advPanel.style.display    = 'none';
        if (dashPanel)   dashPanel.style.display   = 'none';
        if (mobileStrip) mobileStrip.style.display = 'none';  // F7
        if (hrBanner)    hrBanner.style.display    = 'none';  // F3
        if (toggleFilterBtn) toggleFilterBtn.classList.remove('active');
        userClosedQueryPanel = false; // Re-enabling layer fresh resets view
    }

    // Ensure search index is loaded so we can populate query dropdowns
    if (e.target.checked && localSearchIndex.length === 0) {
        loadSearchIndex();
    }
});

// Close button for Advanced Query Panel
const closeQueryBtn = document.getElementById('close-query-btn');
if (closeQueryBtn) {
    closeQueryBtn.addEventListener('click', () => {
        const advPanel = document.getElementById('advanced-query-panel');
        if (advPanel) advPanel.style.display = 'none';
        userClosedQueryPanel = true;
        const toggleFilterBtn = document.getElementById('toggle-filter-btn');
        if (toggleFilterBtn) toggleFilterBtn.classList.remove('active');
    });
}

// Toggle Filter button inside Executive Summary header
const toggleFilterBtn = document.getElementById('toggle-filter-btn');
if (toggleFilterBtn) {
    toggleFilterBtn.addEventListener('click', (e) => {
        e.stopPropagation(); // Avoid collapsing dashboard
        const advPanel = document.getElementById('advanced-query-panel');
        if (!advPanel) return;
        const isHidden = (advPanel.style.display === 'none' || !advPanel.style.display);
        advPanel.style.display = isHidden ? 'flex' : 'none';
        userClosedQueryPanel = !isHidden;
        toggleFilterBtn.classList.toggle('active', isHidden);
    });
}


const TIZ_WARNING_MSG = '⚠️ <b>INTERNAL USE ONLY</b><br><br>The Total Impact Zone (TIZ) layer is a preliminary, model-derived product and has not been field verified. This dataset is restricted to internal institutional use only and is provided solely as a decision-support tool. It should not be used independently or considered as a final or authoritative assessment.';
const TIZ_ML_KEGALLE_BOUNDS = [[80.2245, 7.0209], [80.5368, 7.2721]];
const TIZ_ML_ALOS_BOUNDS    = [[79.8109, 6.0693], [81.7130, 8.2006]];

const tizToggleBtn = document.getElementById('layer-tiz');
if (tizToggleBtn) {
    tizToggleBtn.addEventListener('change', (e) => {
        if (e.target.checked) {
            showToast(TIZ_WARNING_MSG, 'warning');
            if (!window.tizZonesLoaded && typeof window.loadTizzones === 'function') window.loadTizzones();
        }
        if (map.getLayer('tiz_zones_fill')) {
            map.setLayoutProperty('tiz_zones_fill', 'visibility', e.target.checked ? 'visible' : 'none');
        }
    });
}

const tiz50kToggleBtn = document.getElementById('layer-tiz-50k');
if (tiz50kToggleBtn) {
    tiz50kToggleBtn.addEventListener('change', (e) => {
        if (e.target.checked) {
            showToast(TIZ_WARNING_MSG, 'warning');
            if (!window.tizZones50kLoaded && typeof window.loadTizzones50k === 'function') window.loadTizzones50k();
        }
        if (map.getLayer('tiz_50k_fill')) {
            map.setLayoutProperty('tiz_50k_fill', 'visibility', e.target.checked ? 'visible' : 'none');
        }
    });
}

safeAddEventListener('layer-tiz-ml-kegalle', 'change', (e) => {
    if (e.target.checked) {
        showToast(TIZ_WARNING_MSG, 'warning');
        if (!window.tizMlKegalleLoaded && typeof window.loadTizMlKegalle === 'function') window.loadTizMlKegalle();
        const b = map.getBounds();
        const overlaps = b.getWest() <= 80.5368 && b.getEast() >= 80.2245 && b.getSouth() <= 7.2721 && b.getNorth() >= 7.0209;
        if (!overlaps || map.getZoom() < 9.5) {
            map.fitBounds(TIZ_ML_KEGALLE_BOUNDS, { padding: window.innerWidth <= 768 ? 24 : 50, duration: 1100 });
        }
    }
    if (map.getLayer('tiz_ml_kegalle_layer')) {
        map.setLayoutProperty('tiz_ml_kegalle_layer', 'visibility', e.target.checked ? 'visible' : 'none');
    }
});

safeAddEventListener('zoom-tiz-ml-kegalle', 'click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cb = document.getElementById('layer-tiz-ml-kegalle');
    if (cb && !cb.checked) {
        cb.checked = true;
        cb.dispatchEvent(new Event('change'));
    } else {
        map.fitBounds(TIZ_ML_KEGALLE_BOUNDS, { padding: window.innerWidth <= 768 ? 24 : 50, duration: 1100 });
    }
});

safeAddEventListener('layer-tiz-ml-alos', 'change', (e) => {
    if (e.target.checked) {
        showToast(TIZ_WARNING_MSG, 'warning');
        if (!window.tizMlAlosLoaded && typeof window.loadTizMlAlos === 'function') window.loadTizMlAlos();
        const b = map.getBounds();
        const overlaps = b.getWest() <= 81.7130 && b.getEast() >= 79.8109 && b.getSouth() <= 8.2006 && b.getNorth() >= 6.0693;
        if (!overlaps || map.getZoom() < 7.5) {
            map.fitBounds(TIZ_ML_ALOS_BOUNDS, { padding: window.innerWidth <= 768 ? 24 : 50, duration: 1100 });
        }
    }
    if (map.getLayer('tiz_ml_alos_layer')) {
        map.setLayoutProperty('tiz_ml_alos_layer', 'visibility', e.target.checked ? 'visible' : 'none');
    }
});

safeAddEventListener('zoom-tiz-ml-alos', 'click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cb = document.getElementById('layer-tiz-ml-alos');
    if (cb && !cb.checked) {
        cb.checked = true;
        cb.dispatchEvent(new Event('change'));
    } else {
        map.fitBounds(TIZ_ML_ALOS_BOUNDS, { padding: window.innerWidth <= 768 ? 24 : 50, duration: 1100 });
    }
});

safeAddEventListener('opacity-tiz', 'input', (e) => {
    const opacity = parseInt(e.target.value, 10) / 100;
    ['tiz_zones_fill', 'tiz_50k_fill', 'tiz_ml_kegalle_layer', 'tiz_ml_alos_layer'].forEach(layerId => {
        if (map.getLayer(layerId)) {
            map.setPaintProperty(layerId, 'raster-opacity', opacity);
        }
    });
});

safeAddEventListener('layer-arg-locations', 'change', (e) => {
    if (e.target.checked && !window.argLayersLoaded) {
        if (typeof window.loadARGLayers === 'function') window.loadARGLayers();
    } else if (map.getLayer('arg_locations_points')) {
        map.setLayoutProperty('arg_locations_points', 'visibility', e.target.checked ? 'visible' : 'none');
    }
    if (typeof updateLegend === 'function') updateLegend();
});

safeAddEventListener('layer-arg-thiessen', 'change', (e) => {
    if (e.target.checked && !window.argLayersLoaded) {
        if (typeof window.loadARGLayers === 'function') window.loadARGLayers();
    } else if (map.getLayer('arg_thiessen_fill')) {
        map.setLayoutProperty('arg_thiessen_fill', 'visibility', e.target.checked ? 'visible' : 'none');
    }
    if (typeof updateLegend === 'function') updateLegend();
});

safeAddEventListener('layer-satellite-ls', 'change', (e) => {
    if (e.target.checked && !window.satelliteLsLoaded && typeof window.loadSatelliteLs === 'function') window.loadSatelliteLs();
    const visibility = e.target.checked ? 'visible' : 'none';
    if (map.getLayer('satellite_polygons_fill')) map.setLayoutProperty('satellite_polygons_fill', 'visibility', visibility);
    if (map.getLayer('satellite_polygons_line')) map.setLayoutProperty('satellite_polygons_line', 'visibility', visibility);
    if (map.getLayer('satellite_points')) map.setLayoutProperty('satellite_points', 'visibility', visibility);
});

function setDroneSurveysVisibility(visible) {
    if (visible && !window.droneSurveysLoaded && typeof window.loadDroneSurveys === 'function') window.loadDroneSurveys();
    const visibility = visible ? 'visible' : 'none';
    if (map.getLayer('drone_surveys_glow')) map.setLayoutProperty('drone_surveys_glow', 'visibility', visibility);
    if (map.getLayer('drone_surveys_points')) map.setLayoutProperty('drone_surveys_points', 'visibility', visibility);

    const chk1 = document.getElementById('layer-drone-surveys');
    const chk2 = document.getElementById('legend-toggle-drone');
    if (chk1 && chk1.checked !== visible) chk1.checked = visible;
    if (chk2 && chk2.checked !== visible) chk2.checked = visible;
    if (typeof updateLegend === 'function') updateLegend();
}

safeAddEventListener('layer-drone-surveys', 'change', (e) => {
    setDroneSurveysVisibility(e.target.checked);
});

safeAddEventListener('legend-toggle-drone', 'change', (e) => {
    setDroneSurveysVisibility(e.target.checked);
});



// Basemap toggle controls with lazy loading
let satelliteLoaded = false;
let hillshadeLoaded = false;
let hybridLabelsLoaded = false;
let roadsLoaded = false;
let buildingsLoaded = false;

function ensureLayersLoaded(layers, callback) {
    let toLoad = [];

    if (layers.includes('satellite') && !satelliteLoaded) {
        toLoad.push({
            source: 'satellite',
            config: {
                type: 'raster',
                tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
                tileSize: 256,
                attribution: 'Tiles &copy; Esri',
                maxzoom: 17 // Clamp zoom to prevent "Map data not available"
            },
            layer: {
                id: 'satellite',
                type: 'raster',
                source: 'satellite',
                layout: { visibility: 'none' }
            }
        });
    }

    if (layers.includes('hillshade') && !hillshadeLoaded) {
        // Original Esri Hillshade (user prefers this)
        toLoad.push({
            source: 'hillshade',
            config: {
                type: 'raster',
                tiles:
                    ['https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}'],
                tileSize: 256,
                attribution: 'Tiles &copy; Esri',
                maxzoom: 14
            },
            layer: {
                id: 'hillshade',
                type: 'raster',
                source: 'hillshade',
                paint: {
                    'raster-opacity': 1.0,
                    'raster-contrast': 0.1
                },
                layout: { visibility: 'none' }
            }
        });
    }

    if (layers.includes('hybrid-labels') && !hybridLabelsLoaded) {
        toLoad.push({
            source: 'hybrid-labels',
            config: {
                type: 'raster',
                tiles:
                    ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
                tileSize: 256,
                attribution: 'Tiles &copy; Esri',
                maxzoom: 19
            },
            layer: {
                id: 'hybrid-labels',
                type: 'raster',
                source: 'hybrid-labels',
                layout: { visibility: 'none' }
            }
        });
    }

    if (toLoad.length > 0) {
        toLoad.forEach(item => {
            if (item.source && !map.getSource(item.source)) {
                map.addSource(item.source, item.config);
            }
            if (item.layer) {
                let beforeId = 'z-index-1-base'; // Default basemap behind all hazards
                if (item.layer.id === 'hybrid-labels') {
                    beforeId = 'z-index-5-overlays'; // Labels above hazards
                }
                map.addLayer(item.layer, beforeId);
            }
        });

        if (layers.includes('satellite')) satelliteLoaded = true;
        if (layers.includes('hillshade')) hillshadeLoaded = true;
        if (layers.includes('hybrid-labels')) hybridLabelsLoaded = true;
    }





    if (callback) callback();
}

// Basemap card click handlers
document.querySelectorAll('.basemap-card').forEach(card => {
    card.addEventListener('click', () => {
        const basemapType = card.dataset.basemap;

        // Update active state visually
        document.querySelectorAll('.basemap-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');

        // Switch basemap logic
        if (basemapType === 'osm') {
            map.setLayoutProperty('osm', 'visibility', 'visible');
            if (satelliteLoaded) map.setLayoutProperty('satellite', 'visibility', 'none');
            if (hybridLabelsLoaded) map.setLayoutProperty('hybrid-labels', 'visibility', 'none');
        } else if (basemapType === 'satellite') {
            ensureLayersLoaded(['satellite'], () => {
                map.setLayoutProperty('osm', 'visibility', 'none');
                map.setLayoutProperty('satellite', 'visibility', 'visible');
                if (hybridLabelsLoaded) map.setLayoutProperty('hybrid-labels', 'visibility', 'none');
            });
        } else if (basemapType === 'hybrid') {
            ensureLayersLoaded(['satellite', 'hybrid-labels'], () => {
                map.setLayoutProperty('osm', 'visibility', 'none');
                map.setLayoutProperty('satellite', 'visibility', 'visible');
                map.setLayoutProperty('hybrid-labels', 'visibility', 'visible');
            });
        }
    });
});





const locateBtnGlobal = document.getElementById('locate-btn');
if (locateBtnGlobal) {
    locateBtnGlobal.addEventListener('click', () => {
        if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
            showToast("Geo-Location requires HTTPS.", 'error');
            return;
        }


    if ("geolocation" in navigator) {
        const locateBtn = document.getElementById('locate-btn');
        const loadingIndicator = document.getElementById('loading-indicator');

        // FIX: If already watching, just re-center
        if (window.watchId) {
            if (window.gpsMarker) {
                map.flyTo({ center: window.gpsMarker.getLngLat(), zoom: 17 });
                // Visual feedback
                locateBtn.classList.add('active'); // Ensure active
                setTimeout(() => locateBtn.classList.remove('active'), 200); // Blink effect
                setTimeout(() => locateBtn.classList.add('active'), 400);
            } else {
                showToast("Signal weak. Still locating...", 'info');
            }
            return; // Don't stop, just return
        }

        // loadingIndicator.classList.add('active'); // REMOVED: Blocking loader is bad UX for GPS
        showToast("Acquiring GPS...", 'info');
        locateBtn.classList.add('active');
        locateBtn.innerHTML = ICONS.locating + '<span class="fab-tooltip">Locating...</span>';

        let startTime = Date.now();
        const TIMEOUT_MS = 60000; // Increase to 60s for better persistence

        // Clear any existing markers
        if (searchMarker) { searchMarker.remove(); searchMarker = null; }
        if (window.gpsMarker) { window.gpsMarker.remove(); }

        window.stopLocationWatch = function () {
            if (window._gpsSafetyTimer) {
                clearTimeout(window._gpsSafetyTimer);
                window._gpsSafetyTimer = null;
            }
            if (window.watchId !== null) {
                navigator.geolocation.clearWatch(window.watchId);
                window.watchId = null;
            }
            if (loadingIndicator) loadingIndicator.classList.remove('active'); // B4 FIX: null guard
            locateBtn.classList.remove('active');
            locateBtn.innerHTML = ICONS.locate + '<span class="fab-tooltip">Find Location</span>';
        }

        window.watchId = navigator.geolocation.watchPosition(
            (position) => {
                const lat = position.coords.latitude;
                const lng = position.coords.longitude;
                const accuracy = position.coords.accuracy;
                const rainInfo = (typeof window.queryRainForecastAt === 'function') ? window.queryRainForecastAt(lng, lat) : null;
                const rainLine = rainInfo ? `<br><b>ECMWF 24h Rain:</b> ${rainInfo.acc24} mm` : '';
                const gpsPopupHtml = `<div class="popup-title">📍 Your Location</div>
    <div class="popup-info">
        <b>Latitude:</b> ${lat.toFixed(6)}<br>
        <b>Longitude:</b> ${lng.toFixed(6)}<br>
        <b>Accuracy:</b> ±${Math.round(accuracy)}m${rainLine}
        <button type="button" onclick="window.stopLocationWatch && window.stopLocationWatch()" style="margin-top:8px;width:100%;padding:5px 8px;background:rgba(239,68,68,0.2);border:1px solid rgba(239,68,68,0.45);border-radius:6px;color:#fca5a5;cursor:pointer;font-size:0.75rem;font-weight:600;">🛑 Stop GPS Tracking</button>
    </div>`;

                // Create/Update marker
                if (window.gpsMarker) {
                    window.gpsMarker.setLngLat([lng, lat]);
                    window.gpsMarker.getPopup().setHTML(gpsPopupHtml);
                } else {
                    window.gpsMarker = new maplibregl.Marker({ color: '#8b5cf6' })
                        .setLngLat([lng, lat])
                        .setPopup(new maplibregl.Popup().setHTML(gpsPopupHtml))
                        .addTo(map);

                    // Ensure GPS marker doesn't block underlying incident point clicks
                    const gpsEl = window.gpsMarker.getElement();
                    if (gpsEl) {
                        gpsEl.style.cursor = 'pointer';
                        gpsEl.addEventListener('click', (ev) => {
                            const curPos = window.gpsMarker ? window.gpsMarker.getLngLat() : { lng, lat };
                            const pt = map.project(curPos);
                            const _r = window.innerWidth <= 768 ? 32 : 16; // B7 FIX: match canvas click radius
                            const bbox = [[pt.x - _r, pt.y - _r], [pt.x + _r, pt.y + _r]];
                            const activeLayers = ['inspection_points', 'satellite_points'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
                            const hits = activeLayers.length > 0 ? map.queryRenderedFeatures(bbox, { layers: activeLayers }) : [];
                            if (hits && hits.length > 0) {
                                ev.stopPropagation();
                                showPopupForFeature(hits[0], [curPos.lng, curPos.lat]);
                            }
                        });
                    }

                    // Fly to location on first fix
                    map.flyTo({ center: [lng, lat], zoom: 16 });
                }

                // Remove auto-stop on accuracy to keep usage continuous if user desires
                // if (accuracy <= 5 || (Date.now() - startTime) > TIMEOUT_MS) {
                //     stopLocationWatch();
                // }
                // Check timeout only? Or let it run?
                // Let's stop only on timeout to save battery eventually
                if ((Date.now() - startTime) > TIMEOUT_MS) {
                    window.stopLocationWatch();
                    // Notify user it timed out/stopped to save battery
                    showToast("GPS tracking stopped to save battery.", 'info');
                }
            },
            (error) => {
                console.error("GPS Error:", error);
                // Only alert on fatal errors, ignore timeout of cached pos
                if (Date.now() - startTime > TIMEOUT_MS) {
                    window.stopLocationWatch();
                    showToast("Location check timed out. Please check GPS reception.", 'error');
                }
            },
            { enableHighAccuracy: true, timeout: TIMEOUT_MS, maximumAge: 0 }
        );

        // Safety timeout just in case (stored so stopLocationWatch clears it cleanly)
        if (window._gpsSafetyTimer) clearTimeout(window._gpsSafetyTimer);
        window._gpsSafetyTimer = setTimeout(() => {
            if (window.watchId !== null) window.stopLocationWatch();
        }, TIMEOUT_MS + 1000);

    } else {
        showToast('Geolocation is not supported by your browser', 'error');
    }
    });
}

// Search functionality with local autocompletion & web fallback
searchInput = document.getElementById('search-input');
searchResults = document.getElementById('search-results');
clearBtn = document.getElementById('clear-search');
let searchTimeout;

searchInput.addEventListener('input', (e) => {
    const query = e.target.value.trim();

    if (query.length > 0) {
        clearBtn.style.display = 'block';
        // Lazily load search index on first keystroke
        if (localSearchIndex.length === 0) loadSearchIndex();
    } else {
        clearBtn.style.display = 'none';
        searchResults.style.display = 'none';
        return;
    }

    clearTimeout(searchTimeout);

    // If query is too short, don't trigger auto-search yet
    if (query.length < 3) {
        searchResults.style.display = 'none';
        return;
    }

    // Faster debounce for local index searches (300ms)
    searchTimeout = setTimeout(() => {
        searchLocation(query);
    }, 300);
});

// Keyboard selection state for search dropdown
let _searchHighlightIdx = -1;

function updateSearchHighlight(items) {
    items.forEach((el, idx) => {
        if (idx === _searchHighlightIdx) {
            el.classList.add('active-result');
            el.style.outline = '1px solid rgba(139, 92, 246, 0.8)';
            el.style.background = 'rgba(139, 92, 246, 0.18)';
            el.scrollIntoView({ block: 'nearest' });
        } else {
            el.classList.remove('active-result');
            el.style.outline = '';
            el.style.background = '';
        }
    });
}

// Allow immediate search, Arrow key navigation, Escape dismiss, and Enter selection
searchInput.addEventListener('keydown', (e) => {
    const isVisible = searchResults.style.display !== 'none';
    const items = isVisible ? Array.from(searchResults.querySelectorAll('.search-result-item')) : [];

    if (e.key === 'ArrowDown' && items.length > 0) {
        e.preventDefault();
        _searchHighlightIdx = (_searchHighlightIdx + 1) % items.length;
        updateSearchHighlight(items);
        return;
    }
    if (e.key === 'ArrowUp' && items.length > 0) {
        e.preventDefault();
        _searchHighlightIdx = (_searchHighlightIdx <= 0 ? items.length - 1 : _searchHighlightIdx - 1);
        updateSearchHighlight(items);
        return;
    }
    if (e.key === 'Escape') {
        searchResults.style.display = 'none';
        _searchHighlightIdx = -1;
        return;
    }
    if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(searchTimeout);

        const chosen = (_searchHighlightIdx >= 0 && items[_searchHighlightIdx]) ? items[_searchHighlightIdx] : items[0];
        if (chosen && isVisible) {
            chosen.click();
            _searchHighlightIdx = -1;
            return;
        }

        const query = searchInput.value.trim();
        if (query.length >= 1) {
            searchLocation(query);
        }
    }
});

clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    clearBtn.style.display = 'none';
    searchResults.style.display = 'none';
    if (searchMarker) {
        searchMarker.remove();
        searchMarker = null;
    }
});

let _nominatimAbort = null;

async function searchLocation(query) {
    if (_nominatimAbort) {
        _nominatimAbort.abort();
        _nominatimAbort = null;
    }
    // Visual feedback
    searchResults.style.display = 'block';
    searchResults.innerHTML = '<div class="no-results" style="color:#8b5cf6;">Searching...</div>';

    // 1. Check if query is GPS coordinates (Latitude first, Longitude second)
    const coordPattern = /^(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)$/;
    const match = query.trim().match(coordPattern);

    if (match) {
        let lat = parseFloat(match[1]);
        let lon = parseFloat(match[2]);

        // Auto-detect swapped (Lon, Lat) order if user pasted GIS/GeoJSON coordinates
        if (lat >= 79.2 && lat <= 82.5 && lon >= 5.5 && lon <= 10.1) {
            const tmp = lat;
            lat = lon;
            lon = tmp;
        }

        if (lon >= 79.2 && lon <= 82.5 && lat >= 5.5 && lat <= 10.1) {
            displayResults([{
                display_name: `GPS Location - Lat: ${lat.toFixed(6)}, Lon: ${lon.toFixed(6)}`,
                lat: lat,
                lon: lon,
                isLocal: false,
                risk: 'N/A'
            }]);
            return;
        } else {
            searchResults.innerHTML = '<div class="no-results" style="color:#f59e0b;">⚠️ Coordinates are outside Sri Lanka bounds (Lat 5.5–10.1°N, Lon 79.2–82.5°E)</div>';
            return;
        }
    }

    // 2. Search Local Index (Ref Numbers, GND name, DSD, District)
    // Handle punctuation/spaces variations (e.g. LRR-YTP-80 vs LRR YTP-80 vs YTP80) & NBRI/NBRO equivalence
    const rawQ = query.trim();
    const q = rawQ.toLowerCase().replace(/nbri/g, 'nbro');
    const qCanon = rawQ.toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/nbri/g, 'nbro').replace(/[^a-z0-9]/g, '');
    const qTokens = q.split(/[\s,+/_\-]+/).filter(t => t.length > 0);

    const scoredMatches = [];
    if (localSearchIndex && localSearchIndex.length > 0) {
        for (let i = 0; i < localSearchIndex.length; i++) {
            const item = localSearchIndex[i];
            const nLower = item._nLower !== undefined ? item._nLower : (item.n || '').toLowerCase();
            const gLower = item._gLower !== undefined ? item._gLower : (item.g || '').toLowerCase();
            const dLower = item._dLower !== undefined ? item._dLower : (item.d || '').toLowerCase();
            const disLower = item._disLower !== undefined ? item._disLower : (item.dis || '').toLowerCase();
            const mCanon = item._nCanon !== undefined ? item._nCanon : nLower.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/nbri/g, 'nbro').replace(/[^a-z0-9]/g, '');

            let score = 0;

            // A. Punctuation-agnostic reference matching (e.g. LRR-YTP-80 vs LRR YTP-80 vs YTP80)
            if (qCanon.length >= 2 && mCanon.length >= 2) {
                if (mCanon === qCanon) {
                    score += 2000; // Exact canonical ref match
                } else if (mCanon.startsWith(qCanon)) {
                    score += 1000; // Prefix match
                } else if (mCanon.includes(qCanon)) {
                    score += 500;  // Substring match
                }
            }

            // B. Direct substring matches on raw fields
            if (nLower.includes(q))   score += 400;
            if (gLower.includes(q))   score += 150;
            if (dLower.includes(q))   score += 100;
            if (disLower.includes(q)) score += 50;

            // C. Multi-token match across all fields (e.g. "Kegalle YTP-80" or "Ududumbara SUJ")
            if (qTokens.length > 1) {
                const combined = item._qRaw || `${nLower} ${gLower} ${dLower} ${disLower}`;
                if (qTokens.every(tok => combined.includes(tok))) {
                    score += 300;
                }
            }

            if (score > 0) {
                scoredMatches.push({ score, item });
            }
        }

        // Sort highest relevance first and take top 10
        scoredMatches.sort((a, b) => b.score - a.score);
    }

    const localMatches = scoredMatches.slice(0, 10).map(s => s.item);

    const formattedLocal = localMatches.map(m => {
        const refLabel = m.n ? m.n.replace(/NBRO/g, 'NBRI') : 'Site';
        return {
            display_name: `${refLabel} - GND: ${m.g || 'N/A'}, DSD: ${m.d || 'N/A'} (${m.dis} District)`,
            lat: m.lat,
            lon: m.lon,
            isLocal: true,
            risk: m.r
        };
    });

    if (formattedLocal.length > 0) {
        displayResults(formattedLocal);

        // If query is long (>= 10 characters) and local matches are few, search Nominatim to enrich
        if (query.length >= 10 && formattedLocal.length < 5) {
            try {
                _nominatimAbort = new AbortController();
                const response = await fetch(
                    `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query + ', Sri Lanka')}&limit=3&countrycodes=lk`,
                    { headers: { 'Accept-Language': 'en' }, signal: _nominatimAbort.signal }
                );
                if (response.ok) {
                    const webData = await response.json();
                    if (webData && webData.length > 0) {
                        const combined = [...formattedLocal];
                        webData.forEach(w => {
                            const lat = parseFloat(w.lat);
                            const lon = parseFloat(w.lon);
                            // Avoid adding coordinates already matching a local site
                            if (!combined.some(c => Math.abs(c.lat - lat) < 0.001 && Math.abs(c.lon - lon) < 0.001)) {
                                combined.push({
                                    display_name: w.display_name,
                                    lat: lat,
                                    lon: lon,
                                    isLocal: false
                                });
                            }
                        });
                        displayResults(combined);
                    }
                }
            } catch (err) {
                if (err.name !== 'AbortError') console.warn("Nominatim fallback skipped:", err);
            }
        }
        return;
    }

    // 3. Fallback to Nominatim Web Geocoding (only for 4+ character queries)
    if (q.length >= 4) {
        try {
            const cacheKey = `geocode_${query}`;
            const cached = sessionStorage.getItem(cacheKey);

            if (cached) {
                const data = JSON.parse(cached);
                displayResults(data);
                return;
            }

            _nominatimAbort = new AbortController();
            const response = await fetch(
                `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query + ', Sri Lanka')}&limit=5&countrycodes=lk`,
                { headers: { 'Accept-Language': 'en' }, signal: _nominatimAbort.signal }
            );

            if (!response.ok) throw new Error("Network response was not ok");

            const data = await response.json();

            if (data && data.length > 0) {
                sessionStorage.setItem(cacheKey, JSON.stringify(data));
                displayResults(data);
            } else {
                showNoResults();
            }
        } catch (error) {
            if (error.name === 'AbortError') return;
            console.error('Search error:', error);
            searchResults.innerHTML = `<div class="no-results" style="color:#ef4444;">No results found. Check network connection.</div>`;
        }
    } else {
        showNoResults();
    }
}

function displayResults(results) {
    _searchHighlightIdx = -1;
    searchResults.innerHTML = '';
    searchResults.style.display = 'block';

    results.forEach(result => {
        const item = document.createElement('div');
        item.className = 'search-result-item';

        const title = document.createElement('div');
        title.className = 'result-title';
        if (result.isLocal) {
            title.innerHTML = `<span style="background: rgba(139, 92, 246, 0.2); color: #a78bfa; font-size: 0.65rem; padding: 2px 6px; border-radius: 4px; margin-right: 6px; font-weight: 600;">Local Site</span>${escapeHtml(result.display_name.split(' - ')[0])}`;
        } else {
            title.textContent = result.display_name.split(',')[0];
        }

        const subtitle = document.createElement('div');
        subtitle.className = 'result-subtitle';
        if (result.isLocal) {
            subtitle.textContent = result.display_name.split(' - ').slice(1).join(' - ').trim();
        } else {
            subtitle.textContent = result.display_name.split(',').slice(1).join(',').trim();
        }

        item.appendChild(title);
        item.appendChild(subtitle);

        item.addEventListener('click', () => {
            const lat = parseFloat(result.lat);
            const lon = parseFloat(result.lon);

            if (isNaN(lat) || isNaN(lon)) {
                showToast("Error: Could not parse location coordinates.", 'error');
                return;
            }

            map.flyTo({
                center: [lon, lat],
                zoom: 14,
                duration: 1500
            });

            if (searchMarker) {
                searchMarker.remove();
            }

            const markerColor = result.isLocal ? '#8b5cf6' : '#06b6d4';
            searchMarker = new maplibregl.Marker({ color: markerColor })
                .setLngLat([lon, lat])
                .setPopup(
                    new maplibregl.Popup().setHTML(
                        result.isLocal 
                            ? `<div class="popup-title">${escapeHtml(result.display_name.split(' - ')[0])}</div>
                               <div class="popup-info"><b>Location:</b> ${escapeHtml(result.display_name.split(' - ').slice(1).join(' - '))}<br><b>Risk level:</b> ${escapeHtml(result.risk || 'N/A')}</div>`
                            : `<div class="popup-title">${escapeHtml(result.display_name.split(',')[0])}</div>
                               <div class="popup-info">${escapeHtml(subtitle.textContent)}</div>`
                    )
                )
                .addTo(map);

            // Allow clicks on search marker element to trigger underlying incident point popup
            const searchEl = searchMarker.getElement();
            if (searchEl) {
                searchEl.style.cursor = 'pointer';
                searchEl.addEventListener('click', (ev) => {
                    const pt = map.project([lon, lat]);
                    const _r = window.innerWidth <= 768 ? 32 : 16; // B7 FIX: match canvas click radius
                    const bbox = [[pt.x - _r, pt.y - _r], [pt.x + _r, pt.y + _r]];
                    const activeLayers = ['inspection_points', 'satellite_points'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
                    const hits = activeLayers.length > 0 ? map.queryRenderedFeatures(bbox, { layers: activeLayers }) : [];
                    if (hits && hits.length > 0) {
                        ev.stopPropagation();
                        showPopupForFeature(hits[0], [lon, lat]);
                    }
                });
            }

            searchResults.style.display = 'none';
            searchInput.value = result.isLocal ? result.display_name.split(' - ')[0] : result.display_name.split(',')[0];

            // For local site search, ensure inspection layer is loaded/visible and automatically open the rich incident report popup
            if (result.isLocal) {
                if (!window.inspectionLoaded && window.loadInspection) {
                    window.loadInspection();
                }
                const layerBox = document.getElementById('layer-inspection');
                if (layerBox && !layerBox.checked) {
                    layerBox.checked = true;
                    if (map.getLayer('inspection_points')) {
                        map.setLayoutProperty('inspection_points', 'visibility', 'visible');
                    }
                    updateLegend();
                }
                setTimeout(() => {
                    const pt = map.project([lon, lat]);
                    const _r = window.innerWidth <= 768 ? 32 : 16; // B7 FIX: match canvas click radius
                    const bbox = [[pt.x - _r, pt.y - _r], [pt.x + _r, pt.y + _r]];
                    const activeLayers = ['inspection_points', 'satellite_points'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
                    const hits = activeLayers.length > 0 ? map.queryRenderedFeatures(bbox, { layers: activeLayers }) : [];
                    if (hits && hits.length > 0) {
                        showPopupForFeature(hits[0], [lon, lat]);
                    } else if (searchMarker) {
                        searchMarker.togglePopup();
                    }
                }, 1200);
            } else {
                if (searchMarker) searchMarker.togglePopup();
            }
        });

        searchResults.appendChild(item);
    });
}

function showNoResults() {
    searchResults.innerHTML = '<div class="no-results" style="padding:16px;text-align:center;color:#ef4444;font-size:0.9rem;display:flex;flex-direction:column;align-items:center;gap:8px;"><span style="font-size:1.5rem">🔍</span>No locations found. Try checking your spelling.</div>';
    searchResults.style.display = 'block';
}

document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-box')) {
        // On mobile, only close results when user explicitly clicks the map canvas (not toolbar/controls)
        if (window.innerWidth <= 768 && !e.target.closest('#map canvas')) return;
        searchResults.style.display = 'none';
    }
});

// Legend toggle functionality
const legendToggle = document.getElementById('legend-toggle');
const legend = document.querySelector('.legend');

legendToggle.addEventListener('click', () => {
    legend.classList.toggle('collapsed');

    // Mutual-exclusion on mobile so top-right legend never overlaps bottom controls sheet
    if (!legend.classList.contains('collapsed') && window.innerWidth <= 768 && controlsPanel && !controlsPanel.classList.contains('collapsed')) {
        controlsPanel.classList.add('collapsed');
        localStorage.setItem('controlsCollapsed', 'true');
    }

    // Save preference to localStorage
    if (legend.classList.contains('collapsed')) {
        localStorage.setItem('legendCollapsed', 'true');
    } else {
        localStorage.setItem('legendCollapsed', 'false');
    }
});

// Restore legend state on page load
window.addEventListener('load', () => {
    const isLegendCollapsed = localStorage.getItem('legendCollapsed') === 'true';
    // Default to collapsed on mobile if no preference is saved
    const isMobile = window.innerWidth <= 768;

    if (isLegendCollapsed || (isMobile && localStorage.getItem('legendCollapsed') === null)) {
        legend.classList.add('collapsed');
    }

    if (controlsPanel) {
        const isControlsCollapsed = localStorage.getItem('controlsCollapsed') === 'true';
        if (isControlsCollapsed || (isMobile && localStorage.getItem('controlsCollapsed') === null)) {
            controlsPanel.classList.add('collapsed');
        }
    }

    setTimeout(updateLegend, 100);
    updateLayerSectionBadges();
});

// Controls toggle functionality
const controlsToggle = document.getElementById('controls-toggle');
if (!controlsPanel) controlsPanel = document.querySelector('.controls-panel');

controlsToggle.addEventListener('click', () => {
    controlsPanel.classList.toggle('collapsed');

    // Mutual-exclusion on mobile so open bottom controls sheet never overlaps expanded legend
    if (!controlsPanel.classList.contains('collapsed') && window.innerWidth <= 768 && legend && !legend.classList.contains('collapsed')) {
        legend.classList.add('collapsed');
        localStorage.setItem('legendCollapsed', 'true');
    }

    // Save preference to localStorage
    if (controlsPanel.classList.contains('collapsed')) {
        localStorage.setItem('controlsCollapsed', 'true');
    } else {
        localStorage.setItem('controlsCollapsed', 'false');
    }
});

// Swipe-down-to-dismiss: mobile controls panel
(function () {
    let _swipeStartY = 0;
    controlsPanel.addEventListener('touchstart', (e) => {
        _swipeStartY = e.touches[0].clientY;
    }, { passive: true });
    controlsPanel.addEventListener('touchend', (e) => {
        const dy = e.changedTouches[0].clientY - _swipeStartY;
        if (dy > 60 && window.innerWidth <= 768) {
            controlsPanel.classList.add('collapsed');
            localStorage.setItem('controlsCollapsed', 'true');
        }
    }, { passive: true });
})();


// PWA Installation Logic
let deferredPrompt;
const installBtn = document.createElement('button');
installBtn.className = 'tool-menu-item';
installBtn.id = 'install-btn';
installBtn.style.display = 'none'; // Hidden by default
installBtn.innerHTML = `
    <span class="tool-icon" style="background: linear-gradient(135deg, #0f172a, #334155);">
        ${ICONS.install}
    </span>
    <span class="tool-label">Install App</span>
`;

// Append to Tools Menu
document.getElementById('tools-panel-content').appendChild(installBtn);

// Tools Menu Toggle Logic
const toolsMenuBtn = document.getElementById('tools-menu-btn');
const toolsPanel = document.getElementById('tools-panel');
const closeToolsBtn = document.getElementById('close-tools-btn');

toolsMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toolsPanel.classList.add('active');
});

closeToolsBtn.addEventListener('click', () => {
    toolsPanel.classList.remove('active');
});

const fitSriLankaBtn = document.getElementById('fit-srilanka-btn');
if (fitSriLankaBtn) {
    fitSriLankaBtn.addEventListener('click', () => {
        fitEntireSriLanka();
        toolsPanel.classList.remove('active');
    });
}

document.addEventListener('click', (e) => {
    if (toolsPanel.classList.contains('active') && !toolsPanel.contains(e.target) && e.target !== toolsMenuBtn) {
        toolsPanel.classList.remove('active');
    }
});

window.addEventListener('beforeinstallprompt', (e) => {
    // Prevent Chrome 67 and earlier from automatically showing the prompt
    e.preventDefault();
    // Stash the event so it can be triggered later.
    deferredPrompt = e;
    // Update UI to notify the user they can add to home screen
    installBtn.style.display = 'flex';
});

installBtn.addEventListener('click', (e) => {
    installBtn.style.display = 'none';
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(() => {
        deferredPrompt = null;
    });
});

// Register Service Worker
// Accordion Functionality
document.querySelectorAll('.layer-header').forEach(header => {
    header.addEventListener('click', () => {
        const section = header.parentElement;

        // Toggle active class
        section.classList.toggle('active');
    });
});

// Active layer count badge per collapsible Map Controls section
function updateLayerSectionBadges() {
    document.querySelectorAll('.controls-panel .layer-section').forEach(section => {
        const header = section.querySelector('.layer-header');
        const content = section.querySelector('.layer-content');
        if (!header || !content) return;
        const checkedCount = content.querySelectorAll('input[type="checkbox"]:checked').length;
        let badge = header.querySelector('.section-active-badge');
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'section-active-badge';
            const icon = header.querySelector('.icon');
            if (icon) header.insertBefore(badge, icon);
            else header.appendChild(badge);
        }
        badge.textContent = checkedCount;
        badge.classList.toggle('has-active', checkedCount > 0);
    });
}
updateLayerSectionBadges();

// Legend collapsible subheadings
document.querySelectorAll('.legend-sub-header').forEach(header => {
    header.addEventListener('click', (e) => {
        e.stopPropagation();
        const subSection = header.closest('.legend-sub-section');
        if (subSection) subSection.classList.toggle('open');
    });
});

// Helper to update tool-menu-item buttons without overwriting .tool-icon / .tool-label markup
function setToolMenuBtnState(btn, isActive, iconHtml, labelText, activeIconBg) {
    if (!btn) return;
    btn.classList.toggle('active', !!isActive);
    const iconEl = btn.querySelector('.tool-icon');
    const labelEl = btn.querySelector('.tool-label');
    if (iconEl) {
        if (iconHtml) iconEl.innerHTML = iconHtml;
        if (activeIconBg !== undefined) iconEl.style.background = activeIconBg;
    } else if (iconHtml) {
        btn.innerHTML = iconHtml + `<span class="tool-label">${escapeHtml(labelText || '')}</span>`;
    }
    if (labelEl && labelText) labelEl.textContent = labelText;
}

// 3D View Toggle
let is3DMode = false;
const view3dBtn = document.getElementById('view3d-btn');

view3dBtn.addEventListener('click', () => {
    is3DMode = !is3DMode;

    if (is3DMode) {
        const safeZoom = Math.min(map.getZoom(), 14);
        map.easeTo({
            pitch: 60,
            bearing: map.getBearing() || 0,
            zoom: safeZoom,
            duration: 1000
        });
        setToolMenuBtnState(view3dBtn, true, ICONS.view2d, '2D Flat View', 'linear-gradient(135deg, #10b981, #06b6d4)');
        ensureLayersLoaded(['hillshade'], () => {
            if (map.getLayer('hillshade')) map.setLayoutProperty('hillshade', 'visibility', 'visible');
        });
    } else {
        map.easeTo({
            pitch: 0,
            bearing: 0,
            duration: 1000
        });
        setToolMenuBtnState(view3dBtn, false, ICONS.view3d, '3D Terrain View', 'linear-gradient(135deg, #f59e0b, #ef4444)');
        if (hillshadeLoaded && map.getLayer('hillshade')) {
            map.setLayoutProperty('hillshade', 'visibility', 'none');
        }
    }
    if (toolsPanel) toolsPanel.classList.remove('active');
});

// Measurement Tool Logic
let isMeasuring = false;
let measurePoints = [];
let measureMarkers = [];
const measureBtn = document.getElementById('measure-btn');
const measureResult = document.getElementById('measure-result');
const distanceValue = document.getElementById('distance-value');
const clearMeasureBtn = document.getElementById('clear-measure');
const undoMeasureBtn = document.getElementById('undo-measure');

// Haversine formula for distance (km)
function getDistance(coord1, coord2) {
    const R = 6371; // Radius of the earth in km
    const dLat = deg2rad(coord2.lat - coord1.lat);
    const dLon = deg2rad(coord2.lng - coord1.lng);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(deg2rad(coord1.lat)) * Math.cos(deg2rad(coord2.lat)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function deg2rad(deg) {
    return deg * (Math.PI / 180);
}

function updateMeasurementDisplay() {
    const coordinates = measurePoints.map(p => [p.lng, p.lat]);
    if (map.getSource('measure-line')) {
        map.getSource('measure-line').setData({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates }
        });
    }
    const unitEl = document.getElementById('measure-unit');
    if (measurePoints.length > 1) {
        let totalDist = 0;
        for (let i = 0; i < measurePoints.length - 1; i++) {
            totalDist += getDistance(measurePoints[i], measurePoints[i + 1]);
        }
        if (totalDist < 1) {
            distanceValue.textContent = (totalDist * 1000).toFixed(0);
            if (unitEl) unitEl.textContent = 'm';
        } else {
            distanceValue.textContent = totalDist.toFixed(2);
            if (unitEl) unitEl.textContent = 'km';
        }
    } else {
        distanceValue.textContent = '0.00';
        if (unitEl) unitEl.textContent = 'km';
    }
}

measureBtn.addEventListener('click', () => {
    isMeasuring = !isMeasuring;
    if (isMeasuring) {
        setToolMenuBtnState(measureBtn, true, ICONS.measureStop, 'Stop Measuring', 'linear-gradient(135deg, #ef4444, #f59e0b)');
        map.getCanvas().style.cursor = 'crosshair';
        if (map.doubleClickZoom) map.doubleClickZoom.disable();
        measureResult.style.display = 'block';
    } else {
        stopMeasuring();
    }
    if (toolsPanel) toolsPanel.classList.remove('active');
});

function stopMeasuring() {
    isMeasuring = false;
    setToolMenuBtnState(measureBtn, false, ICONS.measure, 'Measure Distance', 'linear-gradient(135deg, #06b6d4, #0891b2)');
    map.getCanvas().style.cursor = '';
    if (map.doubleClickZoom) map.doubleClickZoom.enable();
}

if (undoMeasureBtn) {
    undoMeasureBtn.addEventListener('click', () => {
        if (measurePoints.length === 0) return;
        measurePoints.pop();
        const lastMarker = measureMarkers.pop();
        if (lastMarker) lastMarker.remove();
        updateMeasurementDisplay();
    });
}

clearMeasureBtn.addEventListener('click', clearMeasurement);

function clearMeasurement() {
    measurePoints = [];
    measureMarkers.forEach(marker => marker.remove());
    measureMarkers = [];
    measureResult.style.display = 'none';
    updateMeasurementDisplay();
    stopMeasuring();
}

map.on('click', (e) => {
    if (!isMeasuring) return;

    const point = e.lngLat;
    measurePoints.push(point);

    // Add marker
    const marker = new maplibregl.Marker({ color: '#10b981', scale: 0.8 })
        .setLngLat(point)
        .addTo(map);
    measureMarkers.push(marker);

    // Ensure source/layer exist before updating line
    const coordinates = measurePoints.map(p => [p.lng, p.lat]);
    if (!map.getSource('measure-line')) {
        map.addSource('measure-line', {
            type: 'geojson',
            data: {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates }
            }
        });
        map.addLayer({
            id: 'measure-line',
            type: 'line',
            source: 'measure-line',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
                'line-color': '#10b981',
                'line-width': 3,
                'line-dasharray': [2, 2]
            }
        });
    }
    updateMeasurementDisplay();
});



// =============================================
// GPS BOOKMARKS FUNCTIONALITY
// =============================================
const bookmarkBtn = document.getElementById('bookmark-btn');
const bookmarksPanel = document.getElementById('bookmarks-panel');
const bookmarksList = document.getElementById('bookmarks-list');
const closeBookmarksBtn = document.getElementById('close-bookmarks');
const saveLocationBtn = document.getElementById('save-current-location');

function getBookmarks() {
    try {
        const stored = localStorage.getItem('mapBookmarks');
        const parsed = stored ? JSON.parse(stored) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function saveBookmarks(bookmarks) {
    try {
        localStorage.setItem('mapBookmarks', JSON.stringify(bookmarks));
    } catch (_) {}
}

// Global markers array
window.bookmarkMarkers = window.bookmarkMarkers || [];
let _bookmarksLastSaved = null; // B5 FIX: Dirty flag to skip redundant marker rebuilds

function updateBookmarkMarkers() {
    const bookmarks = getBookmarks();
    const currentJson = JSON.stringify(bookmarks);
    // B5 FIX: Skip full rebuild if bookmarks haven't changed — prevents flicker/jank on panel open
    if (_bookmarksLastSaved === currentJson) return;
    _bookmarksLastSaved = currentJson;

    // Clear existing markers
    window.bookmarkMarkers.forEach(m => m.remove());
    window.bookmarkMarkers = [];

    bookmarks.forEach(b => {
        const el = document.createElement('div');
        el.innerHTML = '<div style="color:#f59e0b; filter:drop-shadow(0 2px 4px rgba(0,0,0,0.5)); cursor:pointer;">' + ICONS.bookmark + '</div>';
        el.addEventListener('click', () => {
            map.flyTo({ center: [b.lon, b.lat], zoom: 16 });
        });

        const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
            .setLngLat([b.lon, b.lat])
            .setPopup(new maplibregl.Popup({ offset: 25 }).setHTML(`<b>${escapeHtml(b.name)}</b>`))
            .addTo(map);

        window.bookmarkMarkers.push(marker);
    });
}

function renderBookmarks() {
    updateBookmarkMarkers(); // Sync map markers
    const bookmarks = getBookmarks();
    if (bookmarks.length === 0) {
        bookmarksList.innerHTML = '<div style="color:#94a3b8; text-align:center; padding:20px; font-size:0.85rem;">No saved locations yet</div>';
        return;
    }
    bookmarksList.innerHTML = bookmarks.map((b, i) =>
        '<div style="display:flex; align-items:center; justify-content:space-between; padding:8px 0; border-bottom:1px solid rgba(255,255,255,0.05);">' +
        '<div style="flex:1; display:flex; align-items:center; gap:8px; cursor:pointer;" onclick="flyToBookmark(' + i + ')">' +
        '<div style="color:#f59e0b;">' + ICONS.bookmark + '</div>' +
        '<div><div style="color:#e2e8f0; font-size:0.85rem; font-weight:500;">' + escapeHtml(b.name) + '</div>' +
        '<div style="color:#94a3b8; font-size:0.7rem;">' + Number(b.lat).toFixed(5) + ', ' + Number(b.lon).toFixed(5) + '</div></div></div>' +
        '<button onclick="deleteBookmark(' + i + ')" style="background:none; border:none; color:#ef4444; cursor:pointer; padding:4px;">' + ICONS.trash + '</button></div>'
    ).join('');
}

window.flyToBookmark = function (index) {
    const bookmarks = getBookmarks();
    const b = bookmarks[index];
    if (b) { map.flyTo({ center: [b.lon, b.lat], zoom: b.zoom || 14, duration: 1500 }); bookmarksPanel.style.display = 'none'; }
};

window.deleteBookmark = function (index) {
    const bookmarks = getBookmarks();
    bookmarks.splice(index, 1);
    saveBookmarks(bookmarks);
    renderBookmarks();
};

bookmarkBtn.addEventListener('click', () => {
    if (bookmarksPanel.style.display === 'none') { renderBookmarks(); bookmarksPanel.style.display = 'block'; }
    else { bookmarksPanel.style.display = 'none'; }
});

closeBookmarksBtn.addEventListener('click', () => { bookmarksPanel.style.display = 'none'; });

saveLocationBtn.addEventListener('click', () => {
    const center = map.getCenter();
    const defaultName = 'Location ' + (getBookmarks().length + 1);

    // Use inline input instead of native browser prompt()
    const existing = document.getElementById('bookmark-name-row');
    if (existing) existing.remove();

    const row = document.createElement('div');
    row.id = 'bookmark-name-row';
    row.style.cssText = 'display:flex;gap:6px;padding:8px 12px 4px;';
    row.innerHTML = `
        <input id="bm-name-input" type="text" value="${defaultName}"
            style="flex:1;background:rgba(255,255,255,0.08);border:1px solid rgba(139,92,246,0.4);border-radius:8px;color:#e2e8f0;padding:6px 10px;font-size:0.82rem;outline:none;"
            placeholder="Enter location name" />
        <button id="bm-save-confirm"
            style="background:linear-gradient(135deg,#8b5cf6,#06b6d4);border:none;border-radius:8px;color:#fff;padding:6px 12px;cursor:pointer;font-size:0.82rem;font-weight:600;">Save</button>`;

    const panel = document.getElementById('bookmarks-panel');
    const footer = panel.querySelector('[style*="border-top"]');
    if (footer) footer.before(row); else panel.appendChild(row);

    const input = row.querySelector('#bm-name-input');
    input.focus(); input.select();

    const doSave = () => {
        const name = input.value.trim() || defaultName;
        const bookmarks = getBookmarks();
        bookmarks.push({ name, lat: center.lat, lon: center.lng, zoom: map.getZoom(), timestamp: Date.now() });
        saveBookmarks(bookmarks);
        row.remove();
        renderBookmarks();
        showToast('\u2705 Location saved!', 'success');
    };
    row.querySelector('#bm-save-confirm').addEventListener('click', doSave);
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') doSave(); });
});

// Deep-Link Share View functionality (encodes view hash + active layers + active filters)
const shareBtn = document.getElementById('share-btn');
const SHARE_LAYER_MAP = {
    '10k': 'layer-10k',
    '50k': 'layer-50k',
    'mlkeg': 'layer-ml-kegalle',
    'mlalos': 'layer-ml-alos',
    'insp': 'layer-inspection',
    'drone': 'layer-drone-surveys',
    'arg': 'layer-arg-locations',
    'thiessen': 'layer-arg-thiessen',
    'tiz': 'layer-tiz',
    'tiz50': 'layer-tiz-50k',
    'tizmlkeg': 'layer-tiz-ml-kegalle',
    'tizmlalos': 'layer-tiz-ml-alos',
    'satls': 'layer-satellite-ls',
    'contours': 'layer-contours',
    'rain': 'layer-ecmwf-rain'
};

if (shareBtn) {
    shareBtn.addEventListener('click', () => {
        const shareUrl = new URL(window.location.href);
        shareUrl.searchParams.delete('update');
        const activeLayers = [];
        for (const [key, id] of Object.entries(SHARE_LAYER_MAP)) {
            const cb = document.getElementById(id);
            if (cb && cb.checked) activeLayers.push(key);
        }
        shareUrl.searchParams.set('layers', activeLayers.join(','));
        ['dis', 'd', 'r', 'cat'].forEach(k => {
            if (currentFilters && currentFilters[k]) shareUrl.searchParams.set(k, currentFilters[k]);
            else shareUrl.searchParams.delete(k);
        });
        navigator.clipboard.writeText(shareUrl.toString()).then(() => {
            showToast('✅ Deep-link copied! Includes map position, layers & active filters.', 'success');
        }).catch(err => {
            console.error('Failed to copy link: ', err);
            showToast('❌ Failed to copy link.', 'error');
        });
        if (toolsPanel) toolsPanel.classList.remove('active');
    });
}

// Restore shared URL layers & filters seamlessly on load
let _pendingUrlFilters = null;
window.restorePendingUrlFilters = function () {
    if (!_pendingUrlFilters) return;
    const f = _pendingUrlFilters;
    _pendingUrlFilters = null;
    const inspCb = document.getElementById('layer-inspection');
    if (inspCb && !inspCb.checked) {
        inspCb.checked = true;
        inspCb.dispatchEvent(new Event('change'));
    }
    if (f.dis && DOM.distSelect) DOM.distSelect.value = f.dis;
    if (typeof updateDropdownStates === 'function') updateDropdownStates();
    if (f.d && DOM.dsdSelect) DOM.dsdSelect.value = f.d;
    if (f.r && DOM.riskSelect) DOM.riskSelect.value = f.r;
    if (f.cat && DOM.natSelect) DOM.natSelect.value = f.cat;
    if (typeof applyAdvancedFilters === 'function') applyAdvancedFilters();
    if (typeof zoomToFilteredBounds === 'function') zoomToFilteredBounds();
};

function applyUrlParamsOnBoot() {
    try {
        const params = new URLSearchParams(window.location.search);
        const layersParam = params.get('layers');
        if (layersParam !== null) {
            const wanted = new Set(layersParam.split(',').map(s => s.trim()).filter(Boolean));
            const applySharedLayers = () => {
                for (const [key, id] of Object.entries(SHARE_LAYER_MAP)) {
                    const cb = document.getElementById(id);
                    if (!cb) continue;
                    const shouldCheck = wanted.has(key);
                    if (cb.checked !== shouldCheck) {
                        cb.checked = shouldCheck;
                        cb.dispatchEvent(new Event('change'));
                    }
                }
            };
            if (map && map.loaded && map.loaded()) applySharedLayers();
            else if (map) map.once('load', applySharedLayers);
        }
        const fDis = params.get('dis') || '';
        const fD = params.get('d') || '';
        const fR = params.get('r') || '';
        const fCat = params.get('cat') || '';
        if (fDis || fD || fR || fCat) {
            _pendingUrlFilters = { dis: fDis, d: fD, r: fR, cat: fCat };
            if (typeof loadSearchIndex === 'function') loadSearchIndex();
        }
    } catch (_) {}
}
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyUrlParamsOnBoot);
} else {
    setTimeout(applyUrlParamsOnBoot, 0);
}

// Open-Space "Site Hazard & Rainfall Check" Popup
window.showSiteHazardContextPopup = function (point, lngLat) {
    if (!map || !lngLat) return;
    const { lng, lat } = lngLat;

    // 1. Check rendered Base Hazard zone polygon (1:10k preferred over 1:50k)
    let hazardZone = '';
    let hazardScale = '';
    try {
        const hazLayers = ['hazard_10k_fill', 'hazard_50k_fill']
            .filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
        if (hazLayers.length > 0 && point) {
            const hHits = map.queryRenderedFeatures(point, { layers: hazLayers });
            const h10 = hHits.find(f => f.layer && f.layer.id === 'hazard_10k_fill' && f.properties && f.properties.Hazard);
            const h50 = hHits.find(f => f.layer && f.layer.id === 'hazard_50k_fill' && f.properties && f.properties.Hazard);
            if (h10) { hazardZone = h10.properties.Hazard; hazardScale = '1:10,000'; }
            else if (h50) { hazardZone = h50.properties.Hazard; hazardScale = '1:50,000'; }
        }
    } catch (_) {}

    // 2. Find nearest recorded inspection site within ~3km from spatialGrid / localSearchIndex
    let nearestSite = null;
    let nearestKm = Infinity;
    let nearbyCount = 0;
    if (localSearchIndex && localSearchIndex.length > 0) {
        const deltaDeg = 0.03; // ~3.3 km box
        const candidates = (typeof spatialGrid !== 'undefined' && Object.keys(spatialGrid).length > 0)
            ? queryGrid(lng - deltaDeg, lng + deltaDeg, lat - deltaDeg, lat + deltaDeg)
            : localSearchIndex;
        const R = 6371;
        for (let i = 0; i < candidates.length; i++) {
            const it = candidates[i];
            const dLat = (it.lat - lat) * Math.PI / 180;
            const dLon = (it.lon - lng) * Math.PI / 180;
            const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat * Math.PI / 180) * Math.cos(it.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
            const km = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            if (km <= 3.0) {
                nearbyCount++;
                if (km < nearestKm) {
                    nearestKm = km;
                    nearestSite = it;
                }
            }
        }
    }

    // 3. Optional 24h forecast summary if weather module has loaded data
    const rainInfo = (typeof window.queryRainForecastAt === 'function') ? window.queryRainForecastAt(lng, lat) : null;

    if (!hazardZone && !nearestSite && !rainInfo) return;

    const nearestRef = nearestSite ? escapeHtml((nearestSite.n || 'Site').replace(/NBRO/g, 'NBRI')) : '';
    const html = `
        <div style="padding: 12px 14px; font-family: system-ui, -apple-system, sans-serif; min-width: 235px; max-width: 300px;">
            <div style="display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid rgba(255,255,255,0.1); padding-bottom:6px; margin-bottom:8px; padding-right:20px;">
                <span style="font-weight:700; color:#38bdf8; font-size:0.84rem;">🧭 Site Hazard & Context</span>
                <span style="font-size:0.62rem; color:#94a3b8;">${lat.toFixed(4)}, ${lng.toFixed(4)}</span>
            </div>
            <div style="font-size:0.74rem; color:#cbd5e1; line-height:1.5; display:flex; flex-direction:column; gap:5px;">
                ${hazardZone ? `<div><span style="color:#94a3b8;">Base Zone (${hazardScale}):</span><br><b style="color:#fff;">${escapeHtml(hazardZone)}</b></div>` : ''}
                ${nearestSite ? `<div><span style="color:#94a3b8;">Nearest Recorded Incident (${nearestKm < 1 ? Math.round(nearestKm * 1000) + 'm' : nearestKm.toFixed(2) + 'km'}):</span><br><b style="color:#fff;">${nearestRef}</b> ${riskBadge(nearestSite.r)}<div style="color:#94a3b8; font-size:0.68rem;">${nearbyCount} recorded site${nearbyCount > 1 ? 's' : ''} within 3 km</div></div>` : '<div style="color:#94a3b8;">No recorded incidents within 3 km.</div>'}
                ${rainInfo ? `<div><span style="color:#94a3b8;">ECMWF 24h Forecast:</span> <b style="color:#38bdf8;">${rainInfo.acc24} mm</b></div>` : ''}
            </div>
        </div>
    `;

    if (window.activeFeaturePopup) {
        window.activeFeaturePopup.remove();
        window.activeFeaturePopup = null;
    }
    window.activeFeaturePopup = new maplibregl.Popup({
        className: 'custom-modern-popup',
        maxWidth: '320px',
        closeButton: true,
        closeOnClick: true
    })
        .setLngLat([lng, lat])
        .setHTML(html)
        .addTo(map);
};

// Fullscreen functionality
const fullscreenBtn = document.getElementById('fullscreen-btn');
if (fullscreenBtn) {
    fullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(err => {
                showToast('❌ Fullscreen not supported.', 'error');
            });
        } else {
            if (document.exitFullscreen) {
                document.exitFullscreen();
            }
        }
    });
}
// =============================================
// COMPASS FUNCTIONALITY  
// =============================================
const compassIndicator = document.getElementById('compass-indicator');
const compassNeedle = document.getElementById('compass-needle');

map.on('rotate', () => {
    compassNeedle.style.transform = 'rotate(' + (-map.getBearing()) + 'deg)';
    // Show compass when map is rotated (even in 2D mode) OR pitched
    const hasBearing = Math.abs(map.getBearing()) > 0.5;
    const hasPitch   = map.getPitch() > 0;
    compassIndicator.style.display = (hasBearing || hasPitch) ? 'block' : 'none';
});
compassIndicator.addEventListener('click', () => { map.easeTo({ bearing: 0, pitch: 0, duration: 500 }); });
map.on('pitchend', () => {
    const hasBearing = Math.abs(map.getBearing()) > 0.5;
    compassIndicator.style.display = (hasBearing || map.getPitch() > 0) ? 'block' : 'none';
});

// Check if service worker is supported
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js')
        .then(() => { /* Service Worker registered */ })
        .catch(err => {
            console.error('ServiceWorker registration failed:', err);
        });

    // Notify user (not force-reload) when new service worker takes control
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        showToast('🔄 New version available — tap to refresh the page.', 'info');
        const toast = document.getElementById('app-toast');
        if (toast) {
            toast.addEventListener('click', () => window.location.reload(), { once: true });
        }
    });
}


// =============================================
// DYNAMIC LEGEND FUNCTIONALITY
// =============================================
function updateLegend() {
    // 1. LHZM Hazard Zones Group
    const show10k = (DOM.layer10k || document.getElementById('layer-10k'))?.checked || false;
    const show50k = (DOM.layer50k || document.getElementById('layer-50k'))?.checked || false;
    const showLhzm = show10k || show50k;

    const hazSec = DOM.legendHazard || document.getElementById('legend-section-hazard');
    if (hazSec) hazSec.style.display = showLhzm ? 'block' : 'none';

    // 2. ML Susceptibility Group (Separate Collapsible Subheading)
    const showMlKegalle = (DOM.layerMlKegalle || document.getElementById('layer-ml-kegalle'))?.checked || false;
    const showMlAlos = (DOM.layerMlAlos || document.getElementById('layer-ml-alos'))?.checked || false;
    const showMl = showMlKegalle || showMlAlos;

    const mlSec = DOM.legendMl || document.getElementById('legend-section-ml');
    if (mlSec) mlSec.style.display = showMl ? 'block' : 'none';
    const mlSub = DOM.legMlSubtitle || document.getElementById('leg-ml-subtitle');
    if (mlSub) {
        if (showMlKegalle && showMlAlos) {
            mlSub.textContent = 'Kegalle (2m) + ALOS Clipped (12.5m)';
        } else if (showMlKegalle) {
            mlSub.textContent = 'Kegalle (2m)';
        } else {
            mlSub.textContent = 'ALOS Clipped (12.5m)';
        }
    }

    // 3. Total Impact Zone (TIZ) Group (Separate Collapsible Subheading)
    const showTiz10k      = (DOM.layerTiz10k || document.getElementById('layer-tiz'))?.checked || false;
    const showTiz50k      = (DOM.layerTiz50k || document.getElementById('layer-tiz-50k'))?.checked || false;
    const showTizMlKegalle = (DOM.layerTizMlKegalle || document.getElementById('layer-tiz-ml-kegalle'))?.checked || false;
    const showTizMlAlos    = (DOM.layerTizMlAlos || document.getElementById('layer-tiz-ml-alos'))?.checked || false;
    const showTiz = showTiz10k || showTiz50k || showTizMlKegalle || showTizMlAlos;

    const tizSec = DOM.legendTiz || document.getElementById('legend-section-tiz');
    if (tizSec) tizSec.style.display = showTiz ? 'block' : 'none';
    const tizSub = DOM.legTizSubtitle || document.getElementById('leg-tiz-subtitle');
    if (tizSub) {
        const activeTizNames = [];
        if (showTiz10k) activeTizNames.push('1:10k (5m)');
        if (showTiz50k) activeTizNames.push('1:50k (5m)');
        if (showTizMlKegalle) activeTizNames.push('ML Kegalle (5m)');
        if (showTizMlAlos) activeTizNames.push('ML ALOS (12.5m)');
        tizSub.textContent = activeTizNames.join(' + ');
    }

    // 4. Context Group
    const showDrone = (DOM.layerDrone || document.getElementById('layer-drone-surveys'))?.checked || false;
    const showArg = (DOM.layerArg || document.getElementById('layer-arg-locations'))?.checked || false;
    const showThiessen = (DOM.layerThiess || document.getElementById('layer-arg-thiessen'))?.checked || false;
    const showSat = (DOM.layerSat || document.getElementById('layer-satellite-ls'))?.checked || false;
    const showContextGroup = showDrone || showArg || showThiessen || showSat;

    const ctxSec = DOM.legendContext || document.getElementById('legend-section-context');
    if (ctxSec) ctxSec.style.display = showContextGroup ? 'block' : 'none';
    const legDrone = DOM.legDrone || document.getElementById('leg-item-drone');
    if (legDrone) legDrone.style.display = showDrone ? 'flex' : 'none';
    const legArg = DOM.legArg || document.getElementById('leg-item-arg');
    if (legArg) legArg.style.display = showArg ? 'flex' : 'none';
    const legThiessen = DOM.legThiessen || document.getElementById('leg-item-thiessen');
    if (legThiessen) legThiessen.style.display = showThiessen ? 'flex' : 'none';
    const legSat = DOM.legSat || document.getElementById('leg-item-satellite');
    if (legSat) legSat.style.display = showSat ? 'inline-block' : 'none';

    // 5. Inspection Group
    const showInsp = (DOM.layerInsp || document.getElementById('layer-inspection'))?.checked || false;
    const inspSec = DOM.legendInsp || document.getElementById('legend-section-inspection');
    if (inspSec) inspSec.style.display = showInsp ? 'block' : 'none';

    // Keep clean single dividers (hide bottom border on the last visible sub-section)
    const visibleSections = [hazSec, mlSec, tizSec, ctxSec, inspSec].filter(
        el => el && el.style.display !== 'none'
    );
    [hazSec, mlSec, tizSec, ctxSec, inspSec].forEach(el => {
        if (el) el.style.borderBottom = '';
    });
    if (visibleSections.length > 0) {
        visibleSections[visibleSections.length - 1].style.borderBottom = 'none';
    }

    // Hide entire legend container if all sections are hidden
    const anyVisible = visibleSections.length > 0;
    const legendContainer = DOM.legendContainer || document.getElementById('legend');
    if (legendContainer) {
        if (!legendContainer.classList.contains('collapsed')) {
            legendContainer.style.display = anyVisible ? 'flex' : 'none';
            if (anyVisible) legendContainer.style.flexDirection = 'column';
        } else {
            legendContainer.style.display = anyVisible ? 'block' : 'none';
        }
    }
}

// Global listener for legend toggle & smart zoom hints
document.addEventListener('change', (e) => {
    if (e.target && e.target.type === 'checkbox' && e.target.id && e.target.id.startsWith('layer-')) {
        updateLegend();
        if (typeof updateLayerSectionBadges === 'function') updateLayerSectionBadges();
        // Reset manual dismiss for this layer when user explicitly toggles it
        if (_dismissedZoomHintId === e.target.id) {
            _dismissedZoomHintId = null;
        }
        checkLayerZoomHints();
    }
});

// =============================================
// TOAST NOTIFICATION SYSTEM
// =============================================
function showToast(message, type = 'info', customDuration = null) {
    if (typeof type === 'number') {
        customDuration = type;
        type = 'info';
    }
    let toast = document.getElementById('app-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'app-toast';
        toast.style.cssText = 'position:fixed; top:50%; left:50%; transform:translate(-50%,-50%) scale(0.9); background:rgba(15,23,42,0.97); backdrop-filter:blur(15px); color:#fff; padding:20px 28px; border-radius:12px; z-index:9999; box-shadow:0 15px 40px rgba(0,0,0,0.6); transition:transform 0.4s cubic-bezier(0.175,0.885,0.32,1.275),opacity 0.4s; opacity:0; pointer-events:auto; font-weight:400; text-align:center; width:90vw; max-width:420px; font-size:0.85rem; line-height:1.5; cursor:pointer;';
        toast.title = 'Click to dismiss';
        toast.addEventListener('click', dismissToast);
        document.body.appendChild(toast);
    }
    const borders = { warning:'2px solid rgba(239,68,68,0.8)', error:'2px solid rgba(239,68,68,0.8)', success:'1px solid rgba(34,197,94,0.6)', info:'1px solid rgba(139,92,246,0.4)' };
    toast.style.border = borders[type] || borders.info;
    toast.innerHTML = message + '<div style="font-size:0.7rem;color:#64748b;margin-top:10px;opacity:0.8;">Tap to dismiss</div>';
    toast.style.opacity = '1';
    toast.style.transform = 'translate(-50%,-50%) scale(1)';
    const duration = customDuration || ((type === 'warning' || type === 'error') ? 8000 : 5000);
    if (window.toastTimeout) clearTimeout(window.toastTimeout);
    window.toastTimeout = setTimeout(dismissToast, duration);
}

function dismissToast() {
    const toast = document.getElementById('app-toast');
    if (toast) { toast.style.opacity = '0'; toast.style.transform = 'translate(-50%,-50%) scale(0.9)'; }
    if (window.toastTimeout) { clearTimeout(window.toastTimeout); window.toastTimeout = null; }
}

// =============================================
// UNIVERSAL SMART LAYER ZOOM HINT BANNER
// Informs users when an enabled layer requires
// a closer zoom level to be visible (e.g. 1:10k
// hazard, 1:10k TIZ, 20m Contours, Inspection).
// Provides an instant 1-tap "Zoom In" button and
// auto-dismisses smoothly when zoomed in.
// =============================================
const ZOOM_HINT_RULES = [
    {
        id: 'layer-10k',
        name: '1:10k Hazard Map',
        minZoom: 12,
        targetZoom: 12.5,
        msg: '1:10k Hazard Map visible at <strong>Zoom 12+</strong>'
    },
    {
        id: 'layer-contours',
        name: '20m Contours',
        minZoom: 11,
        targetZoom: 11.5,
        msg: '20m Contours visible at <strong>Zoom 11+</strong>'
    },
    {
        id: 'layer-inspection',
        name: 'Inspection Points',
        minZoom: 9,
        targetZoom: 10,
        mobileOnly: true,
        msg: 'Inspection points visible at <strong>Zoom 9+</strong>'
    }
];

let _activeZoomHintRule = null;
let _dismissedZoomHintId = null;

function checkLayerZoomHints() {
    if (typeof map === 'undefined' || !map) return;
    const currentZoom = map.getZoom();
    const isDesktop = window.innerWidth >= 1024;

    // Find highest-detail active layer that is currently below minZoom
    let candidate = null;
    for (const rule of ZOOM_HINT_RULES) {
        if (rule.mobileOnly && isDesktop) continue;
        const cb = document.getElementById(rule.id);
        if (cb && cb.checked && currentZoom < rule.minZoom) {
            // Respect user dismiss unless they re-toggle the checkbox
            if (_dismissedZoomHintId === rule.id) continue;
            if (!candidate || rule.minZoom > candidate.minZoom) {
                candidate = rule;
            }
        }
    }

    if (candidate) {
        showLayerZoomHint(candidate);
    } else {
        dismissLayerZoomHint();
    }
}

function showLayerZoomHint(rule) {
    if (_activeZoomHintRule && _activeZoomHintRule.id === rule.id && document.getElementById('inspection-zoom-hint')) {
        return; // Already showing this exact zoom hint — avoid DOM rebuild on every pan/zoom
    }
    _activeZoomHintRule = rule;
    let hint = document.getElementById('inspection-zoom-hint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'inspection-zoom-hint';
        hint.style.cssText = [
            'position:fixed',
            'bottom:165px',
            'left:50%',
            'transform:translateX(-50%) translateY(20px)',
            'background:rgba(15,23,42,0.95)',
            'backdrop-filter:blur(12px)',
            '-webkit-backdrop-filter:blur(12px)',
            'color:#e2e8f0',
            'padding:10px 16px',
            'border-radius:40px',
            'z-index:9990',
            'box-shadow:0 4px 20px rgba(0,0,0,0.5)',
            'border:1px solid rgba(139,92,246,0.5)',
            'display:flex',
            'align-items:center',
            'gap:10px',
            'font-size:0.8rem',
            'font-weight:500',
            'pointer-events:auto',
            'transition:opacity 0.35s ease, transform 0.35s ease',
            'opacity:0',
            'white-space:nowrap',
            'max-width:90vw'
        ].join(';');
        document.body.appendChild(hint);
    }

    hint.innerHTML =
        '<span style="font-size:1rem;">🔍</span>' +
        `<span>${rule.msg} &nbsp;—&nbsp; currently too far out</span>` +
        '<button id="inspection-hint-zoom-btn" style="' +
            'background:linear-gradient(135deg,#8b5cf6,#06b6d4);' +
            'border:none;border-radius:20px;color:#fff;' +
            'padding:4px 12px;cursor:pointer;font-size:0.78rem;' +
            'font-weight:600;flex-shrink:0;' +
        '">Zoom In</button>' +
        '<button id="inspection-hint-close-btn" style="' +
            'background:none;border:none;color:#94a3b8;' +
            'cursor:pointer;padding:2px 4px;font-size:1rem;flex-shrink:0;' +
        '" title="Dismiss">×</button>';

    requestAnimationFrame(() => {
        hint.style.opacity = '1';
        hint.style.transform = 'translateX(-50%) translateY(0)';
    });

    const zoomBtn = document.getElementById('inspection-hint-zoom-btn');
    if (zoomBtn) {
        zoomBtn.onclick = () => {
            map.easeTo({ zoom: rule.targetZoom, duration: 900 });
        };
    }

    const closeBtn = document.getElementById('inspection-hint-close-btn');
    if (closeBtn) {
        closeBtn.onclick = () => {
            _dismissedZoomHintId = rule.id;
            dismissLayerZoomHint();
        };
    }
}

function dismissLayerZoomHint() {
    _activeZoomHintRule = null;
    const hint = document.getElementById('inspection-zoom-hint');
    if (!hint) return;
    hint.style.opacity = '0';
    hint.style.transform = 'translateX(-50%) translateY(20px)';
    setTimeout(() => { if (hint.parentNode) hint.parentNode.removeChild(hint); }, 400);
}

// Backward-compatible aliases for existing callers
function showInspectionZoomHint() { checkLayerZoomHints(); }
function dismissInspectionZoomHint() { dismissLayerZoomHint(); }



// =============================================
// EXECUTIVE SUMMARY DASHBOARD & LOCAL SEARCH LOGIC
// =============================================
// Precompute normalized filter & search fields once per index load (0 allocation during pan/search)
function matchesDisasterCategory(catLower, filterCat) {
    if (!filterCat) return true;
    if (!catLower) return false;
    if (filterCat === 'Landslide') return catLower.includes('landslide') || catLower.includes('නාය');
    if (filterCat === 'Cutting Failure') return catLower.includes('cutting') || catLower.includes('කණ්ඩි');
    if (filterCat === 'Slope Failure') return catLower.includes('slope') || catLower.includes('බැවුම්');
    if (filterCat === 'Rock Fall') return catLower.includes('rock') || catLower.includes('ගල්');
    if (filterCat === 'Subsidence') return catLower.includes('sink') || catLower.includes('subsid') || catLower.includes('ගිලා');
    if (filterCat === 'Other') return catLower.includes('other') || catLower.includes('වෙනත්');
    return catLower.includes(filterCat.toLowerCase());
}

function prepareSearchIndex(items) {
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        it._disNorm = cleanName(it.dis || '').toLowerCase();
        it._dsdNorm = cleanDsdName(it.d || '').toLowerCase();
        it._cls = classifyRisk(it.r);
        it._catNorm = (it.cat || '').toLowerCase();
        const nLower = (it.n || '').toLowerCase();
        const gLower = (it.g || '').toLowerCase();
        const dLower = (it.d || '').toLowerCase();
        const disLower = (it.dis || '').toLowerCase();
        it._nLower = nLower;
        it._gLower = gLower;
        it._dLower = dLower;
        it._disLower = disLower;
        it._nCanon = nLower.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/nbri/g, 'nbro').replace(/[^a-z0-9]/g, '');
        it._qRaw = `${nLower} ${gLower} ${dLower} ${disLower}`.replace(/nbri/g, 'nbro');
    }
}

function matchesActiveFilter(item, disNorm, dsdNorm, riskFilter, catFilter) {
    if (disNorm && item._disNorm !== disNorm) return false;
    if (dsdNorm && item._dsdNorm !== dsdNorm) return false;
    if (catFilter && !matchesDisasterCategory(item._catNorm, catFilter)) return false;
    if (riskFilter && item._cls !== riskFilter) return false;
    return true;
}

// Lazy-load search index on first keystroke / dashboard load
let _searchIndexLoading = false;
async function loadSearchIndex(forceNetwork = false) {
    if (!forceNetwork && (localSearchIndex.length > 0 || _searchIndexLoading)) return;
    _searchIndexLoading = true;
    try {
        let loaded = false;
        const targetStamp = summaryStats ? summaryStats.updated_at : null;
        const targetCount = summaryStats ? summaryStats.total_mapped : null;

        // PERF-3: Check IndexedDB with automatic cloud-sync validation
        if (!forceNetwork && window.indexedDB) {
            try {
                const cached = await idbGet('search_index_data');
                const cachedMeta = await idbGet('search_index_meta');
                if (cached && Array.isArray(cached) && cached.length > 0) {
                    // Check if local cache matches live Cloudflare dataset
                    if (targetCount && cached.length !== targetCount) {
                        loaded = false; // New data uploaded to cloud, reload freshly
                    } else if (targetStamp && cachedMeta && cachedMeta.updated_at !== targetStamp) {
                        loaded = false; // Timestamp updated on cloud, reload freshly
                    } else {
                        localSearchIndex = cached;
                        loaded = true;
                    }
                }
            } catch(e) { /* IndexedDB unavailable, fall through to fetch */ }
        }
        if (!loaded) {
            const url = `${DATA_BASE_URL}/search_index.json?v=${typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v88'}`;
            const res = await fetch(url);
            if (res.ok) {
                localSearchIndex = await res.json();
                // Cache in IndexedDB with cloud metadata for next session
                if (window.indexedDB) {
                    idbSet('search_index_data', localSearchIndex).catch(() => {});
                    idbSet('search_index_meta', {
                        updated_at: targetStamp || Date.now(),
                        total_mapped: localSearchIndex.length
                    }).catch(() => {});
                }
            }
        }
        prepareSearchIndex(localSearchIndex);
        // PERF-1: Build grid spatial index for fast viewport queries
        buildSpatialGrid();
        // PERF-2: Pre-compute island-wide district totals once (avoids full scan on every pan)
        _cacheBuiltForFilter = null;
        buildGlobalCache();
        updateViewportStats();
        initQueryDropdowns();
        if (typeof window.restorePendingUrlFilters === 'function') window.restorePendingUrlFilters();
        if (typeof window.refreshWeatherHrWarnings === 'function') window.refreshWeatherHrWarnings();
    } catch (e) {
        console.error('Failed to load search index:', e);
    } finally {
        _searchIndexLoading = false; // Allow retry on next keystroke after network failure
    }
}

// --- PERF-3: Simple IndexedDB helpers (key-value store) ---
let _idbPromise = null;
function idbOpen() {
    if (!_idbPromise) {
        _idbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open('lhzm_cache', 1);
            req.onupgradeneeded = () => req.result.createObjectStore('kv');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => { _idbPromise = null; reject(req.error); };
        });
    }
    return _idbPromise;
}
function idbGet(key) {
    return idbOpen().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction('kv', 'readonly');
        const req = tx.objectStore('kv').get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    }));
}
function idbSet(key, val) {
    return idbOpen().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(val, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    }));
}

// --- PERF-1: Grid-based spatial index for fast viewport queries ---
const GRID_SIZE = 0.1; // ~11km grid cells
let spatialGrid = {};

function buildSpatialGrid() {
    spatialGrid = {};
    for (let i = 0; i < localSearchIndex.length; i++) {
        const item = localSearchIndex[i];
        const gx = Math.floor(item.lon / GRID_SIZE);
        const gy = Math.floor(item.lat / GRID_SIZE);
        const key = gx + ',' + gy;
        if (!spatialGrid[key]) spatialGrid[key] = [];
        spatialGrid[key].push(i);
    }
}

// PERF-2: Build global district totals cache (runs once on load, and again when filters change)
function buildGlobalCache() {
    const filterKey = JSON.stringify(currentFilters);
    if (_cacheBuiltForFilter === filterKey) return; // already current
    _cacheBuiltForFilter = filterKey;
    _cachedDistrictMap = {};
    _cachedGlobalTotals = { total: 0, hr: 0, mr: 0, lr: 0, none: 0 };
    const disNorm = currentFilters.dis ? cleanName(currentFilters.dis).toLowerCase() : '';
    const dsdNorm = currentFilters.d ? cleanDsdName(currentFilters.d).toLowerCase() : '';
    const rFlt = currentFilters.r || '';
    const catFlt = currentFilters.cat || '';
    for (let i = 0; i < localSearchIndex.length; i++) {
        const item = localSearchIndex[i];
        if (!matchesActiveFilter(item, disNorm, dsdNorm, rFlt, catFlt)) continue;
        const cls = item._cls || classifyRisk(item.r);
        _cachedGlobalTotals.total++;
        if      (cls === 'HR') _cachedGlobalTotals.hr++;
        else if (cls === 'MR') _cachedGlobalTotals.mr++;
        else if (cls === 'LR') _cachedGlobalTotals.lr++;
        else                   _cachedGlobalTotals.none++;
        const distName = cleanName(item.dis || '') || 'Unknown';
        if (!_cachedDistrictMap[distName]) _cachedDistrictMap[distName] = { total:0, hr:0, mr:0, lr:0 };
        _cachedDistrictMap[distName].total++;
        if      (cls === 'HR') _cachedDistrictMap[distName].hr++;
        else if (cls === 'MR') _cachedDistrictMap[distName].mr++;
        else if (cls === 'LR') _cachedDistrictMap[distName].lr++;
    }
}

function queryGrid(west, east, south, north) {
    const gxMin = Math.floor(west / GRID_SIZE);
    const gxMax = Math.floor(east / GRID_SIZE);
    const gyMin = Math.floor(south / GRID_SIZE);
    const gyMax = Math.floor(north / GRID_SIZE);
    const results = [];
    for (let gx = gxMin; gx <= gxMax; gx++) {
        for (let gy = gyMin; gy <= gyMax; gy++) {
            const cell = spatialGrid[gx + ',' + gy];
            if (cell) {
                for (let k = 0; k < cell.length; k++) {
                    const item = localSearchIndex[cell[k]];
                    if (item.lon >= west && item.lon <= east && item.lat >= south && item.lat <= north) {
                        results.push(item);
                    }
                }
            }
        }
    }
    return results;
}

async function loadDashboardAndSearchData() {
    // L3 & B1 FIX: Instant cache load from IndexedDB first (stale-while-revalidate pattern)
    if (window.indexedDB) {
        try {
            const cached = await idbGet('summary_stats');
            if (cached) {
                summaryStats = cached;
                populateDashboard(cached);
            }
        } catch (_) { /* IDB error */ }
    }

    try {
        // PERF-MOB-3: Use default browser cache (IDB version-stamp already handles staleness detection).
        // cache:'no-cache' was forcing a full network revalidation on every single page load.
        const versionParam = typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v88';
        const res = await fetch(`${DATA_BASE_URL}/summary.json?v=${versionParam}`, { cache: 'default' });
        if (res.ok) {
            const freshStats = await res.json();
            summaryStats = freshStats;
            populateDashboard(freshStats);
            // Persist fresh summary to IndexedDB
            if (window.indexedDB) idbSet('summary_stats', freshStats).catch(() => {});
        }
    } catch (e) {
        console.warn('summary.json network fetch failed (offline mode active):', e);
    }
    // Force load search index immediately, checking for cloud-sync alignment
    const countMismatch = summaryStats && localSearchIndex.length > 0 && summaryStats.total_mapped && localSearchIndex.length !== summaryStats.total_mapped;
    if (countMismatch) {
        localSearchIndex = [];
    }
    await loadSearchIndex(!!countMismatch);
}

function populateDashboard(data) {
    if (!data) return;
    // Populate global KPIs from summary.json (used before search_index loads)
    // Use cached DOM refs where available; fall back to getElementById for early calls before DOMContentLoaded completes
    const kpiTotal   = DOM.kpiTotal  || document.getElementById('kpi-total');
    const kpiMapped  = DOM.kpiMapped || document.getElementById('kpi-mapped');
    const kpiHr      = DOM.kpiHr     || document.getElementById('kpi-hr');
    const tbody      = DOM.tbody     || document.getElementById('district-tbody');
    const footer     = DOM.footer    || document.getElementById('dashboard-footer');
    // Set the immutable total count from pre-built summary
    if (kpiTotal && data.total_mapped != null) {
        kpiTotal.innerHTML  = `${data.total_mapped.toLocaleString()}<span style="font-size:0.65rem;color:inherit;opacity:0.6;font-weight:normal;display:block;margin-top:1px;">total</span>`;
    }
    const hrLocCount = (data.total_hr_locations != null) ? data.total_hr_locations : data.total_hr;
    if (kpiHr && hrLocCount != null) {
        kpiHr.innerHTML     = `${hrLocCount.toLocaleString()}<span style="font-size:0.65rem;color:inherit;opacity:0.6;font-weight:normal;display:block;margin-top:1px;">total</span>`;
        if (data.total_hr_families != null && kpiHr.parentElement) {
            kpiHr.parentElement.title = `High Risk Sites in view (Total Island HR Families: ${data.total_hr_families.toLocaleString()})`;
        }
    }
    if (kpiMapped) kpiMapped.innerHTML = '—'; // will be updated by viewport stats
    if (tbody && (!localSearchIndex || localSearchIndex.length === 0)) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#475569;padding:12px 0;">Pan or zoom map to see incidents</td></tr>';
    }
    // Dashboard footer
    if (footer) {
        const now = new Date();
        const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
        const count = (data && data.total_mapped != null) ? data.total_mapped.toLocaleString() : '—';
        footer.textContent = `Updated ${dateStr} ${timeStr} · In view: ${count} of ${count}`;
    }
}


function flyToDistrict(districtName) {
    if (!localSearchIndex || localSearchIndex.length === 0) return;
    const targetNorm = cleanName(districtName).toLowerCase();
    const points = localSearchIndex.filter(p => (p._disNorm || cleanName(p.dis).toLowerCase()) === targetNorm);
    if (points.length === 0) return;
    
    let sumLat = 0, sumLon = 0;
    points.forEach(p => {
        sumLat += p.lat;
        sumLon += p.lon;
    });
    const avgLat = sumLat / points.length;
    const avgLon = sumLon / points.length;
    
    map.flyTo({
        center: [avgLon, avgLat],
        zoom: 10,
        duration: 1500
    });
    showToast(`Flying to ${districtName} District`, 'success');
}

// Collapsible widget hook
const dashboardPanel = document.getElementById('dashboard-panel');
const dashboardToggle = document.getElementById('dashboard-toggle');
if (dashboardToggle && dashboardPanel) {
    dashboardToggle.addEventListener('click', (e) => {
        if (e.target.closest('#toggle-filter-btn')) return;
        dashboardPanel.classList.toggle('collapsed');
    });
}

// =====================================================
// EXECUTIVE SUMMARY — LIVE INCIDENT AUTO-UPDATE
// Fires on every map pan/zoom + on data load
// =====================================================

// Risk classification helper
function classifyRisk(r) {
    const risk = (r || '').toString().toUpperCase().trim();
    if (risk.includes('HR1') || risk.includes('HR2') || risk.includes('HR3') ||
        risk.includes('P1')  || risk.includes('P2')  || risk.includes('P3')  ||
        risk.includes('HR') || risk.includes('HIGH')) return 'HR';
    if (risk.includes('MR') || risk.includes('MEDIUM') || risk.includes('MOD')) return 'MR';
    if (risk.includes('LR') || risk.includes('LOW')) return 'LR';
    return 'NONE';
}

// Risk badge HTML
function riskBadge(r) {
    const cls = classifyRisk(r);
    const styles = {
        HR:   'background:rgba(239,68,68,0.2);   color:#f87171; border:1px solid rgba(239,68,68,0.5);',
        MR:   'background:rgba(234,179,8,0.2);   color:#fbbf24; border:1px solid rgba(234,179,8,0.5);',
        LR:   'background:rgba(34,197,94,0.2);   color:#4ade80; border:1px solid rgba(34,197,94,0.5);',
        NONE: 'background:rgba(71,85,105,0.2);   color:#94a3b8; border:1px solid rgba(71,85,105,0.4);',
    };
    const labels = { HR: r || 'HR', MR: r || 'MR', LR: r || 'LR', NONE: r || '—' };
    return `<span style="font-size:0.7rem;font-weight:700;padding:2px 7px;border-radius:12px;${styles[cls]}">${labels[cls]}</span>`;
}

// Animate number change (zero innerHTML churn per animation frame)
function animateKpi(el, newVal) {
    if (!el) return;
    const current = parseInt(el.dataset.val || '0', 10);
    if (el.dataset.val !== undefined && current === newVal) return;
    el.dataset.val = newVal;
    if (el._animRaf) cancelAnimationFrame(el._animRaf);

    let numSpan = el.querySelector('.kpi-num');
    if (!numSpan) {
        el.innerHTML = `<span class="kpi-num">${current.toLocaleString()}</span><span style="font-size:0.65rem;color:inherit;opacity:0.6;font-weight:normal;display:block;margin-top:1px;">in view</span>`;
        numSpan = el.querySelector('.kpi-num');
    }
    const duration = 400;
    const start = performance.now();
    const from = current;
    function step(now) {
        const t = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
        const val = Math.round(from + (newVal - from) * eased);
        numSpan.textContent = val.toLocaleString();
        if (t < 1) el._animRaf = requestAnimationFrame(step);
        else el._animRaf = null;
    }
    el._animRaf = requestAnimationFrame(step);
}

let _lastRenderedTableFilterKey = null;

function updateViewportStats() {
    // Use pre-cached DOM refs (set once at DOMContentLoaded) — avoids 13 tree traversals per moveend
    const kpiMapped  = DOM.kpiMapped;
    const kpiHr      = DOM.kpiHr;
    const kpiMr      = DOM.kpiMr;
    const kpiLr      = DOM.kpiLr;
    const tbody       = DOM.tbody;
    const footer      = DOM.footer;
    const barHr       = DOM.barHr;
    const barMr       = DOM.barMr;
    const barLr       = DOM.barLr;
    const barNone     = DOM.barNone;
    const riskBarCont = DOM.riskBarCont;

    // Fallback to global summary if search index not loaded yet
    if (!localSearchIndex || localSearchIndex.length === 0) {
        if (summaryStats) {
            const kpiTotal = DOM.kpiTotal;
            if (kpiTotal) kpiTotal.innerHTML = summaryStats.total_mapped.toLocaleString() +
                '<span style="font-size:0.65rem;color:inherit;opacity:0.6;font-weight:normal;display:block;margin-top:1px;">total</span>';
            const hrLocs = (summaryStats.total_hr_locations != null) ? summaryStats.total_hr_locations : summaryStats.total_hr;
            if (kpiHr && hrLocs != null) kpiHr.innerHTML = hrLocs.toLocaleString() +
                '<span style="font-size:0.65rem;color:inherit;opacity:0.6;font-weight:normal;display:block;margin-top:1px;">total</span>';
        }
        return;
    }

    // Ensure global cache is current for the active filter state
    buildGlobalCache();

    // FAST: Only scan the viewport for the "In View" counter using spatial grid
    const bounds = map.getBounds();
    const west = bounds.getWest(), east = bounds.getEast();
    const south = bounds.getSouth(), north = bounds.getNorth();
    const disNorm = currentFilters.dis ? cleanName(currentFilters.dis).toLowerCase() : '';
    const dsdNorm = currentFilters.d ? cleanDsdName(currentFilters.d).toLowerCase() : '';
    const rFlt = currentFilters.r || '';
    const catFlt = currentFilters.cat || '';

    let totalInView = 0, hrInView = 0, mrInView = 0, lrInView = 0, hrP1InView = 0;
    const viewportItems = Object.keys(spatialGrid).length > 0
        ? queryGrid(west, east, south, north)
        : localSearchIndex.filter(it => it.lon >= west && it.lon <= east && it.lat >= south && it.lat <= north);

    for (let i = 0; i < viewportItems.length; i++) {
        const item = viewportItems[i];
        if (!matchesActiveFilter(item, disNorm, dsdNorm, rFlt, catFlt)) continue;
        const cls = item._cls || classifyRisk(item.r);
        totalInView++;
        if (cls === 'HR') {
            hrInView++;
            const rStr = (item.r || '').toUpperCase();
            if (rStr.includes('P1') || rStr.includes('HR1')) hrP1InView++;
        }
        else if (cls === 'MR') mrInView++;
        else if (cls === 'LR') lrInView++;
    }

    // Update In-View KPIs with animated count
    animateKpi(kpiMapped, totalInView);
    animateKpi(kpiHr,     hrInView);
    animateKpi(kpiMr,     mrInView);
    animateKpi(kpiLr,     lrInView);

    // F3: High-Risk Priority-1 Alert Banner
    const hrBanner = DOM.hrBanner || document.getElementById('hr-alert-banner');
    const hrText   = DOM.hrText   || document.getElementById('hr-alert-text');
    const inspLayerVisible = map.getLayer('inspection_points') && map.getLayoutProperty('inspection_points', 'visibility') === 'visible';
    if (hrBanner) {
        if (inspLayerVisible && hrP1InView > 0) {
            if (hrText) hrText.textContent = `⚠️ ${hrP1InView} HR Priority-1 site${hrP1InView > 1 ? 's' : ''} in view`;
            hrBanner.style.display = 'block';
        } else {
            hrBanner.style.display = 'none';
        }
    }

    // F7: Mobile Bottom Stats Strip
    const msStrip = DOM.msStrip || document.getElementById('mobile-stats-strip');
    const msTotal = DOM.msTotal || document.getElementById('ms-total');
    const msHr    = DOM.msHr    || document.getElementById('ms-hr');
    const msView  = DOM.msView  || document.getElementById('ms-view');
    if (msStrip) {
        if (inspLayerVisible) {
            msStrip.style.display = 'flex';
            const tot = (summaryStats && summaryStats.total_mapped) ? summaryStats.total_mapped : localSearchIndex.length;
            if (msTotal) msTotal.textContent = tot.toLocaleString();
            if (msHr)    msHr.textContent = hrInView.toLocaleString();
            if (msView)  msView.textContent = totalInView.toLocaleString();
        } else {
            msStrip.style.display = 'none';
        }
    }

    // Update TOTAL (ALL) KPI — persistent island-wide total, never changes on pan/zoom
    const kpiTotal = DOM.kpiTotal;
    if (kpiTotal) {
        const hasFilter = !!(currentFilters.dis || currentFilters.d || currentFilters.r || currentFilters.cat);
        if (hasFilter) {
            kpiTotal.innerHTML = _cachedGlobalTotals.total.toLocaleString() +
                '<span style="font-size:0.65rem;color:inherit;opacity:0.6;font-weight:normal;display:block;margin-top:1px;">filtered total</span>';
        } else {
            const tot = (summaryStats && summaryStats.total_mapped) ? summaryStats.total_mapped : localSearchIndex.length;
            kpiTotal.innerHTML = tot.toLocaleString() +
                '<span style="font-size:0.65rem;color:inherit;opacity:0.6;font-weight:normal;display:block;margin-top:1px;">total</span>';
        }
    }

    // Update proportional risk bar using global (not viewport) percentages
    const gTotal = _cachedGlobalTotals.total;
    if (riskBarCont && gTotal > 0) {
        riskBarCont.style.display = 'flex';
        const pct = (n) => (n / gTotal * 100).toFixed(1) + '%';
        if (barHr)   barHr.style.width   = pct(_cachedGlobalTotals.hr);
        if (barMr)   barMr.style.width   = pct(_cachedGlobalTotals.mr);
        if (barLr)   barLr.style.width   = pct(_cachedGlobalTotals.lr);
        if (barNone) barNone.style.width = pct(_cachedGlobalTotals.none);
    }

    // Populate district-wise table only when filter/dataset changed (avoids rebuilding DOM on every pan)
    if (tbody && (_lastRenderedTableFilterKey !== _cacheBuiltForFilter || tbody.children.length === 0)) {
        _lastRenderedTableFilterKey = _cacheBuiltForFilter;
        if (gTotal === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#475569;padding:12px 0;">No matching incidents</td></tr>';
        } else {
            const districts = Object.entries(_cachedDistrictMap).sort((a, b) => {
                if (b[1].hr !== a[1].hr) return b[1].hr - a[1].hr;
                if (b[1].total !== a[1].total) return b[1].total - a[1].total;
                return a[0].localeCompare(b[0]); // IMP 4 FIX: alphabetical tiebreaker for stable sort
            });
            const frag = document.createDocumentFragment();
            districts.forEach(([name, d]) => {
                const tr = document.createElement('tr');
                tr.style.cursor = 'pointer';
                tr.title = `Click to fly to ${name} District`;
                tr.addEventListener('click', () => flyToDistrict(name));
                const safeName = escapeHtml(name);
                tr.innerHTML = `
                    <td style="font-size:0.72rem;color:#e2e8f0;font-weight:500;">${safeName}</td>
                    <td style="font-size:0.72rem;color:#a78bfa;font-weight:600;">${d.total}</td>
                    <td style="font-size:0.72rem;color:#f87171;">${d.hr || '—'}</td>
                    <td style="font-size:0.72rem;color:#fbbf24;">${d.mr || '—'}</td>
                    <td style="font-size:0.72rem;color:#4ade80;">${d.lr || '—'}</td>
                `;
                frag.appendChild(tr);
            });
            tbody.innerHTML = '';
            tbody.appendChild(frag);
        }
    }

    // Footer: Display current date and time without raw sync timestamp
    if (footer) {
        const now = new Date();
        const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
        const fullTot = (summaryStats && summaryStats.total_mapped) ? summaryStats.total_mapped : localSearchIndex.length;
        footer.textContent = `Updated ${dateStr} ${timeStr} · In view: ${totalInView.toLocaleString()} of ${fullTot.toLocaleString()}`;
    }
}

// Register map viewport moveend listener for statistics (debounced for performance)
// PERF-MOB-4: Use longer debounce on mobile (saves CPU from rapid touch-pan events)
const _moveEndDebounceMs = window.innerWidth <= 768 ? 450 : 250;
let _moveEndTimer;
map.on('moveend', () => {
    clearTimeout(_moveEndTimer);
    _moveEndTimer = setTimeout(updateViewportStats, _moveEndDebounceMs);
});


// =====================================================
// MOBILE FAB TOUCH TOOLTIPS
// Show a brief label when FABs are tapped on mobile
// =====================================================
(function() {
    const fabDefs = [
        { id: 'locate-btn',     label: 'Find My Location' },
        { id: 'bookmark-btn',   label: 'Bookmarks' },
        { id: 'tools-menu-btn', label: 'Map Tools' },
        { id: 'fullscreen-btn', label: 'Toggle Fullscreen' }
    ];

    // Create shared tooltip element
    const tooltip = document.createElement('div');
    tooltip.className = 'fab-touch-label';
    document.body.appendChild(tooltip);

    let hideTimer = null;

    fabDefs.forEach(({ id, label }) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.addEventListener('touchstart', (e) => {
            // Only on mobile (touch device)
            const rect = btn.getBoundingClientRect();
            tooltip.textContent = label;
            tooltip.style.top = (rect.top + rect.height / 2 - 14) + 'px';
            tooltip.style.right = (window.innerWidth - rect.left + 8) + 'px';
            tooltip.classList.add('show');

            clearTimeout(hideTimer);
            hideTimer = setTimeout(() => {
                tooltip.classList.remove('show');
            }, 1500);
        }, { passive: true });
    });
})();

// =====================================================
// Advanced Query Logic (Cascading Dropdowns)
// =====================================================

function cleanName(str) {
    if (!str) return '';
    // 1. Remove Zero-Width Joiners (ZWJ/ZWNJ) & invisible unicode
    str = str.replace(/[\u200B-\u200D\uFEFF]/g, '');
    // 2. Convert hyphens/dashes to spaces between words
    str = str.replace(/(?<=\D)[\-\–\—\:](?=\D)/g, ' ');
    // 3. Replace multiple spaces with a single space
    str = str.replace(/\s+/g, ' ').trim();
    // 4. Remove leading/trailing punctuation
    str = str.replace(/^[\s\.\-\,\:\;\(\)]+|[\s\.\-\,\:\;\(\)]+$/g, '').trim();
    
    if (['nan', 'none', 'n/a', 'unknown', 'null', '0', '-'].includes(str.toLowerCase())) {
        return '';
    }
    
    return str.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function cleanDsdName(str) {
    if (!str) return '';
    let s = str.trim().replace(/^[\s\.\-\,\:\;\(\)]+|[\s\.\-\,\:\;\(\)]+$/g, '');
    s = s.replace(/[\s\-_–\.]*ප[\u0dca\u200d]*[ර්‍ර][\u0dcf\u0dca]*[\.\s]*ලේ[\.\s]*ක[ොෝ][\.\s]*$/g, '');
    s = s.replace(/[\s\-_–\.]*ප[\u0dca\u200d]*[ර්‍ර][\u0dcf\u0dca]*දේශීය\s*ලේකම්\s*(කොට්ඨාසය|කාර්යාලය)?/g, '');
    s = s.replace(/\s*(ds\s*division|dsd)$/gi, '');
    s = s.replace(/[\u200B-\u200D\uFEFF]/g, '');
    s = s.replace(/\s*[\-–—]\s*/g, ' - ');
    s = s.replace(/\s+/g, ' ').trim();
    
    const replacements = {
        'ගඟඉහළ කෝරලේ': 'ගඟ ඉහළ කෝරලේ',
        'ගඟඉහළකෝරලේ': 'ගඟ ඉහළ කෝරලේ',
        'ගඟවට කෝරලේ': 'ගඟ වට කෝරලේ',
        'ගඟවටකෝරලේ': 'ගඟ වට කෝරලේ',
        'ගඟවටකෝරළේ': 'ගඟ වට කෝරලේ',
        'උඩපලාත': 'උඩපළාත',
        'දොලුව': 'දොළුව',
        'මිණිපෙ': 'මිණිපේ',
        'මිනිපේ': 'මිණිපේ',
        'පුජාපිටිය': 'පූජාපිටිය',
        'කුන්ඩසාලේ': 'කුණ්ඩසාලේ',
        'පස්බාගේකෝරලේ': 'පස්බාගේ කෝරලේ'
    };
    return replacements[s] || s;
}

// Data structures to hold hierarchy
let districtToDSDs = {};
let districtToGNDs = {};
let districtDsdToGNDs = {};
let allDistricts = new Set();

function initQueryDropdowns() {
    if (!localSearchIndex || localSearchIndex.length === 0) return;
    
    districtToDSDs = {};
    allDistricts = new Set();

    // Build hierarchy
    localSearchIndex.forEach(item => {
        let dist = item.dis && item.dis !== 'nan' && item.dis !== 'Unknown' ? cleanName(item.dis) : '';
        let dsd = item.d && item.d !== 'nan' && item.d.trim() !== '' ? cleanDsdName(item.d) : '';
        
        if (dist) {
            allDistricts.add(dist);
            if (!districtToDSDs[dist]) districtToDSDs[dist] = new Set();
            if (dsd) {
                districtToDSDs[dist].add(dsd);
            }
        }
    });

    // Populate Districts
    const distSelect = document.getElementById('query-district');
    if (distSelect) {
        buildOptions(allDistricts, distSelect);
    }
    
    // Attach listeners
    ['query-district', 'query-risk', 'query-dsd', 'query-nature'].forEach(id => {
        const el = document.getElementById(id);
        if (el && !el.dataset.listenerAttached) {
            el.dataset.listenerAttached = "1";
            el.addEventListener('change', handleFilterChange);
        }
    });
    
    const resetBtn = document.getElementById('reset-filters');
    if (resetBtn && !resetBtn.dataset.listenerAttached) {
        resetBtn.dataset.listenerAttached = "1";
        resetBtn.addEventListener('click', resetAllFilters);
    }
    
    // Initial state
    updateDropdownStates();
}

function buildOptions(set, selectEl) {
    if (!selectEl) return;
    const currentVal = selectEl.value;
    const options = Array.from(set).sort();
    const defaultOption = selectEl.options[0].outerHTML;
    selectEl.innerHTML = defaultOption + options.map(opt => {
        const safe = escapeHtml(opt);
        return `<option value="${safe}">${safe}</option>`;
    }).join('');
    if (options.includes(currentVal)) selectEl.value = currentVal;
}

function updateDropdownStates() {
    const distSelect = DOM.distSelect || document.getElementById('query-district');
    const dsdSelect  = DOM.dsdSelect  || document.getElementById('query-dsd');
    if (!distSelect || !dsdSelect) return;
    
    const selectedDist = distSelect.value;
    
    // If no district selected, disable DSD
    if (!selectedDist) {
        dsdSelect.value = '';
        dsdSelect.disabled = true;
        dsdSelect.innerHTML = dsdSelect.options[0].outerHTML;
    } else {
        dsdSelect.disabled = false;
        // BUG 3 FIX: Always rebuild DSD options when district is set — stale check was unreliable
        const validDSDs = districtToDSDs[selectedDist] || new Set();
        buildOptions(validDSDs, dsdSelect);
    }
    
    dsdSelect.style.opacity = dsdSelect.disabled ? '0.5' : '1';
    dsdSelect.style.cursor  = dsdSelect.disabled ? 'not-allowed' : 'pointer';
}

function resetAllFilters() {
    if (DOM.distSelect) DOM.distSelect.value = '';
    if (DOM.riskSelect) DOM.riskSelect.value = '';
    if (DOM.dsdSelect)  DOM.dsdSelect.value  = '';
    if (DOM.natSelect)  DOM.natSelect.value  = '';
    
    updateDropdownStates();
    applyAdvancedFilters();
}

function zoomToFilteredBounds() {
    if (!localSearchIndex || localSearchIndex.length === 0) return;

    const disNorm = currentFilters.dis ? cleanName(currentFilters.dis).toLowerCase() : '';
    const dsdNorm = currentFilters.d ? cleanDsdName(currentFilters.d).toLowerCase() : '';
    const rFlt = currentFilters.r || '';
    const catFlt = currentFilters.cat || '';

    // Filter items according to currentFilters using normalized values
    const matchedItems = localSearchIndex.filter(item =>
        matchesActiveFilter(item, disNorm, dsdNorm, rFlt, catFlt)
    );

    if (matchedItems.length === 0) return;

    let minLon = 180, minLat = 90, maxLon = -180, maxLat = -90;
    matchedItems.forEach(item => {
        if (item.lon < minLon) minLon = item.lon;
        if (item.lat < minLat) minLat = item.lat;
        if (item.lon > maxLon) maxLon = item.lon;
        if (item.lat > maxLat) maxLat = item.lat;
    });

    // Auto-ensure inspection layer is loaded, visible & legend synced whenever user queries
    if (!window.inspectionLoaded && window.loadInspection) {
        window.loadInspection();
    }
    const layerBox = document.getElementById('layer-inspection');
    if (layerBox && !layerBox.checked) {
        layerBox.checked = true;
        if (map.getLayer('inspection_points')) {
            map.setLayoutProperty('inspection_points', 'visibility', 'visible');
        }
        const advPanel = document.getElementById('advanced-query-panel');
        const dashPanel = document.getElementById('dashboard-panel');
        if (advPanel) advPanel.style.display = 'flex';
        if (dashPanel) dashPanel.style.display = 'flex';
        if (typeof updateLegend === 'function') updateLegend();
    }

    if (matchedItems.length === 1) {
        map.flyTo({ center: [matchedItems[0].lon, matchedItems[0].lat], zoom: 15 });
    } else {
        map.fitBounds(
            [[minLon, minLat], [maxLon, maxLat]],
            { padding: { top: 60, bottom: 60, left: 60, right: 60 }, maxZoom: 15, duration: 1200 }
        );
    }
}

function handleFilterChange(e) {
    const targetId = e.target.id;
    if (targetId === 'query-district') {
        // Clear DSD selection when district changes
        if (DOM.dsdSelect) DOM.dsdSelect.value = '';
    }
    
    updateDropdownStates();
    applyAdvancedFilters();
    zoomToFilteredBounds();
}

function populateQueryDropdowns() {
    initQueryDropdowns();
}

function applyAdvancedFilters() {
    // Use cached dropdown refs
    const distEl = DOM.distSelect || document.getElementById('query-district');
    const riskEl = DOM.riskSelect || document.getElementById('query-risk');
    const dsdEl  = DOM.dsdSelect  || document.getElementById('query-dsd');
    const natEl  = DOM.natSelect  || document.getElementById('query-nature');

    currentFilters.dis = distEl ? distEl.value : '';
    currentFilters.r   = riskEl ? riskEl.value : '';
    currentFilters.d   = dsdEl  ? dsdEl.value : '';
    currentFilters.cat = natEl  ? natEl.value : '';
    
    // Invalidate the global cache whenever filters change so district table rebuilds
    buildGlobalCache();
    
    // Mapbox GL filter syntax
    const filterArray = ['all'];
    
    if (currentFilters.dis) {
        const dUp = currentFilters.dis.trim().toUpperCase();
        const dHyphen = dUp.replace(/ /g, '-');
        filterArray.push(['any',
            ['==', ['upcase', ['coalesce', ['get', 'District'], '']], dUp],
            ['==', ['upcase', ['coalesce', ['get', 'District'], '']], dHyphen]
        ]);
    }
    
    if (currentFilters.r) {
        if (currentFilters.r === 'HR') {
            filterArray.push(['any', 
                ['in', 'HR', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'HR', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                ['in', 'P1', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'P1', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                ['in', 'P2', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'P2', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                ['in', 'P3', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'P3', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                ['in', 'HIGH', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'HIGH', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]]
            ]);
        } else if (currentFilters.r === 'MR') {
            filterArray.push(['any', 
                ['in', 'MR', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'MR', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                ['in', 'MEDIUM', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'MEDIUM', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]]
            ]);
        } else if (currentFilters.r === 'LR') {
            filterArray.push(['any', 
                ['in', 'LR', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'LR', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]],
                ['in', 'LOW', ['upcase', ['coalesce', ['get', 'Risk level'], '']]],
                ['in', 'LOW', ['upcase', ['coalesce', ['get', 'HR (Priority level)'], '']]]
            ]);
        }
    }
    
    if (currentFilters.d) {
        const cleanD = currentFilters.d.trim();
        const cleanDUp = cleanD.toUpperCase();
        filterArray.push(['any',
            ['==', ['get', 'DSD'], cleanD],
            ['in', cleanDUp, ['upcase', ['coalesce', ['get', 'DSD'], '']]]
        ]);
    }
    
    if (currentFilters.cat) {
        if (currentFilters.cat === 'Landslide') {
            filterArray.push(['any',
                ['in', 'landslide', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]],
                ['in', 'නාය', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]]
            ]);
        } else if (currentFilters.cat === 'Cutting Failure') {
            filterArray.push(['any',
                ['in', 'cutting', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]],
                ['in', 'කණ්ඩි', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]]
            ]);
        } else if (currentFilters.cat === 'Slope Failure') {
            filterArray.push(['any',
                ['in', 'slope', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]],
                ['in', 'බැවුම්', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]]
            ]);
        } else if (currentFilters.cat === 'Rock Fall') {
            filterArray.push(['any',
                ['in', 'rock', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]],
                ['in', 'ගල්', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]]
            ]);
        } else if (currentFilters.cat === 'Subsidence') {
            filterArray.push(['any',
                ['in', 'sink', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]],
                ['in', 'subsid', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]],
                ['in', 'ගිලා', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]]
            ]);
        } else if (currentFilters.cat === 'Other') {
            filterArray.push(['any',
                ['in', 'other', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]],
                ['in', 'වෙනත්', ['downcase', ['coalesce', ['get', 'Nature of the disaster'], '']]]
            ]);
        }
    }
    
    // Apply filter to map (store globally so lazy-loaded inspection_points picks it up)
    window._activeMapFilter = filterArray.length > 1 ? filterArray : null;
    if (!window.inspectionLoaded && typeof window.loadInspection === 'function') {
        window.loadInspection();
    }
    if (map.getLayer('inspection_points')) {
        map.setFilter('inspection_points', window._activeMapFilter);
    }
    
    // Trigger viewport update so Executive Summary matches the filter!
    updateViewportStats();
}

// =====================================================
// LAYER LOADING SPINNER
// Show a small spinner on the toggle label while a
// lazy layer is being loaded for the first time
// =====================================================
(function() {
    const lazyLayers = [
        { toggleId: 'layer-ml-kegalle',    loaderFn: () => window.loadHazardMlKegalle && window.loadHazardMlKegalle(), layerId: 'hazard_ml_kegalle_layer' },
        { toggleId: 'layer-ml-alos',       loaderFn: () => window.loadHazardMlAlos && window.loadHazardMlAlos(),       layerId: 'hazard_ml_alos_layer' },
        { toggleId: 'layer-inspection',    loaderFn: () => window.loadInspection && window.loadInspection(),     layerId: 'inspection_points' },
        { toggleId: 'layer-drone-surveys', loaderFn: () => window.loadDroneSurveys && window.loadDroneSurveys(), layerId: 'drone_surveys_points' },
        { toggleId: 'layer-arg-locations', loaderFn: () => window.loadARGLayers && window.loadARGLayers(),       layerId: 'arg_locations_points' },
        { toggleId: 'layer-arg-thiessen',  loaderFn: () => window.loadARGLayers && window.loadARGLayers(),       layerId: 'arg_thiessen_fill' },
        { toggleId: 'layer-tiz',           loaderFn: () => window.loadTizzones && window.loadTizzones(),         layerId: 'tiz_zones_fill' },
        { toggleId: 'layer-tiz-50k',       loaderFn: () => window.loadTizzones50k && window.loadTizzones50k(),  layerId: 'tiz_50k_fill' },
        { toggleId: 'layer-tiz-ml-kegalle', loaderFn: () => window.loadTizMlKegalle && window.loadTizMlKegalle(), layerId: 'tiz_ml_kegalle_layer' },
        { toggleId: 'layer-tiz-ml-alos',   loaderFn: () => window.loadTizMlAlos && window.loadTizMlAlos(),      layerId: 'tiz_ml_alos_layer' },
        { toggleId: 'layer-satellite-ls',  loaderFn: () => window.loadSatelliteLs && window.loadSatelliteLs(),  layerId: 'satellite_polygons_fill' },
        { toggleId: 'layer-contours',      loaderFn: () => window.loadContours && window.loadContours(),         layerId: 'contours_line' }
    ];

    const activeSpinners = new Set();

    lazyLayers.forEach(({ toggleId, loaderFn, layerId }) => {
        const checkbox = document.getElementById(toggleId);
        if (!checkbox) return;

        checkbox.addEventListener('change', function() {
            if (!this.checked) return;
            if (map.getLayer(layerId)) return;

            const label = this.closest('.layer-toggle')?.querySelector('.layer-label');
            if (!label) return;

            if (!label.querySelector('#spinner-' + toggleId)) {
                const spinner = document.createElement('span');
                spinner.className = 'layer-loading-spinner';
                spinner.id = 'spinner-' + toggleId;
                label.appendChild(spinner);
                activeSpinners.add(toggleId);

                // Auto-cleanup failsafe after 15s
                setTimeout(() => {
                    spinner.remove();
                    activeSpinners.delete(toggleId);
                }, 15000);
            }
        });
    });

    // Event-driven removal: Remove spinners immediately when layer style is added
    map.on('styledata', () => {
        if (activeSpinners.size === 0) return;
        lazyLayers.forEach(({ toggleId, layerId }) => {
            if (activeSpinners.has(toggleId) && map.getLayer(layerId)) {
                const spinner = document.getElementById('spinner-' + toggleId);
                if (spinner) spinner.remove();
                activeSpinners.delete(toggleId);
            }
        });
    });
})();

// =====================================================
// F8: OFFLINE MODE INDICATOR
// =====================================================
(function () {
    function updateOnlineStatus() {
        const indicator = document.getElementById('offline-indicator');
        if (indicator) {
            indicator.style.display = navigator.onLine ? 'none' : 'block';
        }
    }
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    if (!navigator.onLine) updateOnlineStatus();
})();

// =====================================================
// ECMWF 9 KM RAINFALL DYNAMIC FORECAST ENGINE
// =====================================================
(function initECMWFRainfall() {
    const STATE = {
        loaded: false,
        loading: false,
        data: null,
        currentHour: 0,
        mode: 'rate', // 'rate' (1h mm/h), 'acc3' (3h accumulated mm), or 'acc24' (24h accumulated mm)
        isPlaying: false,
        isLooping: true,
        playInterval: null,
        opacity: 0.75,
        acc3Frames: null,
        acc24Frames: null,
        rawTimes: null,
        rawFrames: null,
        fullFutureTimes: null,
        fullFutureFrames: null,
        lastRefreshedAt: 0,
        canvas: null,
        ctx: null,
        imgData: null,
        width: 352,
        height: 496,
        activePopup: null
    };

    // Grid definition for full Sri Lanka (covers Jaffna, Galle, Colombo, Trincomalee, Batticaloa, Ampara)
    let BOUNDS = [79.20, 5.60, 82.35, 10.10]; // [West, South, East, North]
    let ROWS = 31;
    let COLS = 22;

    // Color Scales
    // Hourly Intensity Color Ramp (mm/h)
    const RATE_RAMP = [
        [0.0,    0,   0,   0,   0],
        [0.1,   80, 180, 240, 110],
        [0.5,   50, 160, 240, 140],
        [1.0,   30, 150, 240, 175],
        [2.5,   25, 200, 200, 200],
        [5.0,   50, 215, 120, 220],
        [10.0, 220, 230,  50, 230],
        [20.0, 255, 170,   0, 240],
        [35.0, 245,  60,  40, 250],
        [50.0, 180,  40, 220, 255],
        [75.0, 130,   0, 200, 255],
        [100.0, 255, 100, 220, 255]
    ];

    // 3-Hour Accumulated Rainfall Color Ramp (mm)
    const ACC3_RAMP = [
        [0.0,    0,   0,   0,   0],
        [0.5,   80, 180, 240, 100],
        [2.0,   30, 150, 240, 155],
        [5.0,   25, 200, 200, 190],
        [10.0,  50, 215, 120, 215],
        [20.0, 220, 230,  50, 230],
        [35.0, 255, 170,   0, 240],
        [50.0, 245,  60,  40, 250],
        [75.0, 180,  40, 220, 255],
        [100.0, 255, 100, 220, 255]
    ];

    // 24-Hour Accumulated Rainfall Color Ramp (mm) - Early Warning Thresholds
    const ACC24_RAMP = [
        [0.0,    0,   0,   0,   0],
        [2.0,   80, 180, 240,  90],
        [10.0,  30, 150, 240, 150],
        [25.0,  50, 215, 120, 190],
        [50.0, 220, 230,  50, 220],
        [75.0, 255, 170,   0, 245], // Level 1 Watch (75mm)
        [100.0, 245,  60,  40, 250], // Level 2 Alert (100mm)
        [150.0, 180,  40, 220, 255], // Level 3 Evacuation (150mm)
        [200.0, 255, 100, 220, 255]
    ];

    // Detect CPU endianness once for direct Uint32 ImageData writes
    const IS_LITTLE_ENDIAN = (() => {
        const u32 = new Uint32Array(1);
        const u8 = new Uint8Array(u32.buffer);
        u8[0] = 1; u8[1] = 2; u8[2] = 3; u8[3] = 4;
        return u32[0] === 0x04030201;
    })();

    // Build precomputed LUT for sub-millisecond pixel lookups (Uint32 + alpha LUT)
    function buildLUT(ramp, maxVal, step) {
        const count = Math.ceil(maxVal / step) + 1;
        const lut = new Uint8ClampedArray(count * 4);
        const lut32 = new Uint32Array(count);
        const lutRgb24 = new Uint32Array(count);
        const lutAlpha = new Uint8Array(count);
        for (let i = 0; i < count; i++) {
            const v = i * step;
            let r = 0, g = 0, b = 0, a = 0;
            if (v <= ramp[0][0]) {
                r = ramp[0][1]; g = ramp[0][2]; b = ramp[0][3]; a = ramp[0][4];
            } else if (v >= ramp[ramp.length - 1][0]) {
                const last = ramp[ramp.length - 1];
                r = last[1]; g = last[2]; b = last[3]; a = last[4];
            } else {
                for (let k = 0; k < ramp.length - 1; k++) {
                    if (v >= ramp[k][0] && v <= ramp[k + 1][0]) {
                        const t = (v - ramp[k][0]) / (ramp[k + 1][0] - ramp[k][0]);
                        r = Math.round(ramp[k][1] + t * (ramp[k + 1][1] - ramp[k][1]));
                        g = Math.round(ramp[k][2] + t * (ramp[k + 1][2] - ramp[k][2]));
                        b = Math.round(ramp[k][3] + t * (ramp[k + 1][3] - ramp[k][3]));
                        a = Math.round(ramp[k][4] + t * (ramp[k + 1][4] - ramp[k][4]));
                        break;
                    }
                }
            }
            const offset = i * 4;
            lut[offset] = r;
            lut[offset + 1] = g;
            lut[offset + 2] = b;
            lut[offset + 3] = a;
            lutAlpha[i] = a;
            if (IS_LITTLE_ENDIAN) {
                const rgb24 = r | (g << 8) | (b << 16);
                lutRgb24[i] = rgb24;
                lut32[i] = (rgb24 | (a << 24)) >>> 0;
            } else {
                const rgb24 = (r << 24) | (g << 16) | (b << 8);
                lutRgb24[i] = rgb24;
                lut32[i] = (rgb24 | a) >>> 0;
            }
        }
        return { lut, lut32, lutRgb24, lutAlpha, maxVal, step, count };
    }

    const RATE_LUT = buildLUT(RATE_RAMP, 100.0, 0.1);
    const ACC3_LUT = buildLUT(ACC3_RAMP, 150.0, 0.15);
    const ACC24_LUT = buildLUT(ACC24_RAMP, 250.0, 0.2);

    // Initialize Canvas
    function setupCanvas() {
        if (STATE.canvas) return;
        STATE.canvas = document.getElementById('ecmwf-rain-canvas');
        if (!STATE.canvas) {
            STATE.canvas = document.createElement('canvas');
            STATE.canvas.id = 'ecmwf-rain-canvas';
            STATE.canvas.style.display = 'none';
            document.body.appendChild(STATE.canvas);
        }
        STATE.canvas.width = STATE.width;
        STATE.canvas.height = STATE.height;
        STATE.ctx = STATE.canvas.getContext('2d', { willReadFrequently: true });
        STATE.imgData = STATE.ctx.createImageData(STATE.width, STATE.height);
        STATE.imgBuf32 = new Uint32Array(STATE.imgData.data.buffer);
    }

    // Precomputed typed spatial coordinate lookups for sub-millisecond bilinear rasterization
    let COL_C0 = null, COL_C1 = null, COL_FX = null, COL_EDGEX = null;
    let ROW_R0OFF = null, ROW_R1OFF = null, ROW_FY = null, ROW_EDGEY = null;

    function buildSpatialLUT() {
        const w = STATE.width;
        const h = STATE.height;
        const maxColIdx = COLS - 1;
        const maxRowIdx = ROWS - 1;
        const colScale = maxColIdx / (w - 1);
        const rowScale = maxRowIdx / (h - 1);

        COL_C0 = new Uint8Array(w);
        COL_C1 = new Uint8Array(w);
        COL_FX = new Float32Array(w);
        COL_EDGEX = new Uint8Array(w);
        for (let x = 0; x < w; x++) {
            const u = x * colScale;
            const c0 = Math.floor(u);
            COL_C0[x] = c0;
            COL_C1[x] = Math.min(maxColIdx, c0 + 1);
            COL_FX[x] = u - c0;
            COL_EDGEX[x] = Math.min(x, w - 1 - x);
        }

        ROW_R0OFF = new Uint16Array(h);
        ROW_R1OFF = new Uint16Array(h);
        ROW_FY = new Float32Array(h);
        ROW_EDGEY = new Uint8Array(h);
        for (let y = 0; y < h; y++) {
            const v = y * rowScale;
            const r0 = Math.floor(v);
            const r1 = Math.min(maxRowIdx, r0 + 1);
            ROW_R0OFF[y] = r0 * COLS;
            ROW_R1OFF[y] = r1 * COLS;
            ROW_FY[y] = v - r0;
            ROW_EDGEY[y] = Math.min(y, h - 1 - y);
        }
    }

    function refreshRainCanvasSource() {
        if (typeof map === 'undefined') return;
        const src = map.getSource('ecmwf-rain-source');
        if (!src) {
            map.triggerRepaint();
            return;
        }
        const hasActiveTiles = !!(src.tiles && Object.keys(src.tiles).length > 0);
        if (src.texture && hasActiveTiles && typeof src.play === 'function' && typeof src.pause === 'function') {
            src.play();
            src.pause();
        } else if (typeof src.play === 'function') {
            src.play();
            map.once('idle', () => {
                const s = map.getSource('ecmwf-rain-source');
                if (s && typeof s.pause === 'function') s.pause();
            });
        }
        map.triggerRepaint();
    }

    // Bilinear Interpolation High-Performance Uint32 Rasterizer onto Canvas
    function renderFrame(hourIdx) {
        if (!STATE.data || !STATE.data.frames) return;
        setupCanvas();
        if (!COL_C0 || !ROW_R0OFF) buildSpatialLUT();

        let activeFrames = STATE.data.frames;
        let lutObj = RATE_LUT;
        if (STATE.mode === 'acc3' && STATE.acc3Frames) {
            activeFrames = STATE.acc3Frames;
            lutObj = ACC3_LUT;
        } else if (STATE.mode === 'acc24' && STATE.acc24Frames) {
            activeFrames = STATE.acc24Frames;
            lutObj = ACC24_LUT;
        }

        const grid = activeFrames[hourIdx] || activeFrames[0];
        const { lut32, lutRgb24, lutAlpha, step, count } = lutObj;
        const invStep = 1.0 / step;
        const maxLutIdx = count - 1;

        const w = STATE.width;
        const h = STATE.height;
        const d32 = STATE.imgBuf32;

        let pixelIdx = 0;
        for (let y = 0; y < h; y++) {
            const r0Off = ROW_R0OFF[y];
            const r1Off = ROW_R1OFF[y];
            const fy = ROW_FY[y];
            const edgeDistY = ROW_EDGEY[y];

            for (let x = 0; x < w; x++) {
                const c0 = COL_C0[x];
                const c1 = COL_C1[x];
                const fx = COL_FX[x];

                const v00 = grid[r0Off + c0] || 0;
                const v10 = grid[r0Off + c1] || 0;
                const v01 = grid[r1Off + c0] || 0;
                const v11 = grid[r1Off + c1] || 0;

                const vTop = v00 + (v10 - v00) * fx;
                const vBottom = v01 + (v11 - v01) * fx;
                const val = vTop + (vBottom - vTop) * fy;

                if (val < 0.05) {
                    d32[pixelIdx++] = 0;
                } else {
                    const edgeDistX = COL_EDGEX[x];
                    const edgeDist = edgeDistX < edgeDistY ? edgeDistX : edgeDistY;
                    let cIdx = Math.round(val * invStep);
                    if (cIdx > maxLutIdx) cIdx = maxLutIdx;

                    if (edgeDist >= 10) {
                        d32[pixelIdx++] = lut32[cIdx];
                    } else {
                        const a = Math.round(lutAlpha[cIdx] * (edgeDist * 0.1));
                        d32[pixelIdx++] = IS_LITTLE_ENDIAN
                            ? ((lutRgb24[cIdx] | (a << 24)) >>> 0)
                            : ((lutRgb24[cIdx] | a) >>> 0);
                    }
                }
            }
        }

        STATE.ctx.putImageData(STATE.imgData, 0, 0);
        refreshRainCanvasSource();
    }

    // Precalculate forward 3h and 24h accumulated predictions for each forecast hour
    // Uses fullFutureFrames (up to 96-120h) so even step +72h has a complete 24-hour forward sum
    function calculateAccumulation() {
        if (!STATE.data || !STATE.data.frames) return;
        const sourceFrames = (STATE.fullFutureFrames && STATE.fullFutureFrames.length >= STATE.data.frames.length)
            ? STATE.fullFutureFrames
            : STATE.data.frames;
        const totalSourceHours = sourceFrames.length;
        const numSliderHours = STATE.data.frames.length;
        const numPts = sourceFrames[0].length;
        STATE.acc3Frames = [];
        STATE.acc24Frames = [];

        for (let h = 0; h < numSliderHours; h++) {
            // 3-hour forward accumulation (predicted sum of upcoming 3 hours: [h, h+1, h+2])
            const end3H = Math.min(totalSourceHours - 1, h + 2);
            const acc3 = new Float32Array(numPts);
            for (let ph = h; ph <= end3H; ph++) {
                const f = sourceFrames[ph];
                for (let p = 0; p < numPts; p++) acc3[p] += f[p];
            }
            const rounded3 = new Array(numPts);
            for (let p = 0; p < numPts; p++) rounded3[p] = Math.round(acc3[p] * 10) / 10;
            STATE.acc3Frames.push(rounded3);

            // 24-hour forward accumulation (predicted sum of upcoming 24 hours: [h ... h+23])
            const end24H = Math.min(totalSourceHours - 1, h + 23);
            const acc24 = new Float32Array(numPts);
            for (let ph = h; ph <= end24H; ph++) {
                const f = sourceFrames[ph];
                for (let p = 0; p < numPts; p++) acc24[p] += f[p];
            }
            const rounded24 = new Array(numPts);
            for (let p = 0; p < numPts; p++) rounded24[p] = Math.round(acc24[p] * 10) / 10;
            STATE.acc24Frames.push(rounded24);
        }
    }

    // Robust date parsing for ISO timestamps across all mobile browsers (iOS Safari & Android)
    function parseForecastTime(raw) {
        if (!raw) return new Date();
        let s = String(raw).trim();
        if (s.length === 16) s += ':00'; // Append seconds if missing (YYYY-MM-DDTHH:mm -> YYYY-MM-DDTHH:mm:ss)
        if (!s.includes('+') && !s.endsWith('Z')) s += '+05:30'; // Explicit Colombo SLST timezone
        const d = new Date(s);
        if (isNaN(d.getTime())) {
            const m = String(raw).match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
            if (m) {
                // Asia/Colombo is UTC+5:30 = 330 minutes
                return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - 330 * 60 * 1000);
            }
            return new Date();
        }
        return d;
    }

    // Format time in Sri Lanka Standard Time (Asia/Colombo) for all devices
    function formatColomboTime(date) {
        if (!date || isNaN(date.getTime())) return '—';
        try {
            const datePart = date.toLocaleDateString('en-GB', {
                timeZone: 'Asia/Colombo',
                weekday: 'short',
                day: 'numeric',
                month: 'short'
            });
            const timePart = date.toLocaleTimeString('en-GB', {
                timeZone: 'Asia/Colombo',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            });
            return `${datePart} · ${timePart}`;
        } catch (_) {
            const slMs = date.getTime() + (5.5 * 3600 * 1000);
            const slDate = new Date(slMs);
            const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            return `${days[slDate.getUTCDay()]} ${slDate.getUTCDate()} ${months[slDate.getUTCMonth()]} · ${String(slDate.getUTCHours()).padStart(2, '0')}:00`;
        }
    }

    function formatColomboHour(date) {
        if (!date || isNaN(date.getTime())) return '--:00';
        try {
            return date.toLocaleTimeString('en-GB', {
                timeZone: 'Asia/Colombo',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            });
        } catch (_) {
            const slMs = date.getTime() + (5.5 * 3600 * 1000);
            const slDate = new Date(slMs);
            return String(slDate.getUTCHours()).padStart(2, '0') + ':00';
        }
    }

    function formatColomboDateShort(date) {
        if (!date || isNaN(date.getTime())) return '—';
        try {
            return date.toLocaleDateString('en-GB', {
                timeZone: 'Asia/Colombo',
                weekday: 'short',
                day: 'numeric',
                month: 'short'
            });
        } catch (_) {
            const slMs = date.getTime() + (5.5 * 3600 * 1000);
            const slDate = new Date(slMs);
            const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            return `${days[slDate.getUTCDay()]} ${slDate.getUTCDate()}`;
        }
    }

    function formatColomboDay(date) {
        if (!date || isNaN(date.getTime())) return '—';
        try {
            return date.toLocaleDateString('en-GB', {
                timeZone: 'Asia/Colombo',
                weekday: 'short'
            });
        } catch (_) {
            const slMs = date.getTime() + (5.5 * 3600 * 1000);
            const slDate = new Date(slMs);
            const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            return days[slDate.getUTCDay()];
        }
    }

    // Check if forecast dataset has at least 72h of upcoming forecast hours relative to current real-world time
    function hasValidFutureData(data) {
        if (!data || !data.times || !data.frames || data.times.length === 0) return false;
        if (data.bounds && data.bounds[2] < 82.0) return false;
        
        const nowMs = Date.now();
        const lastTime = data.times[data.times.length - 1];
        const lastTimeMs = parseForecastTime(lastTime).getTime();
        // Requires at least 72 hours of future forecast ahead so slider is always full 72h
        return (lastTimeMs - nowMs >= 72 * 3600 * 1000);
    }

    // Store master raw dataset and bounds (reset spatial LUT if grid geometry changes)
    function setMasterDataset(data) {
        STATE.data = data;
        STATE.rawTimes = [...data.times];
        STATE.rawFrames = [...data.frames];
        STATE.lastRefreshedAt = Date.now();
        if (data.bounds) BOUNDS = data.bounds;
        if (data.rows) ROWS = data.rows;
        if (data.cols) COLS = data.cols;
        COL_C0 = null;
        ROW_R0OFF = null;
    }

    // Anchor working timeline dynamically to current real-time hour (NOW = 0, capped to 73 steps = +72h)
    function syncTimelineToCurrentHour() {
        if (!STATE.rawTimes || !STATE.rawFrames || STATE.rawTimes.length === 0) return false;
        
        const nowMs = Date.now();
        let bestIdx = 0;
        let foundFuture = false;

        for (let i = 0; i < STATE.rawTimes.length; i++) {
            const t = parseForecastTime(STATE.rawTimes[i]).getTime();
            if (t <= nowMs) {
                bestIdx = i;
            } else {
                foundFuture = true;
                break;
            }
        }

        // If dataset is completely in the past
        if (!foundFuture && bestIdx >= STATE.rawTimes.length - 1) {
            return false;
        }

        // Retain full future array (96-120h) so 24h accumulations at +72h have all 24 upcoming hours
        STATE.fullFutureTimes = STATE.rawTimes.slice(bestIdx);
        STATE.fullFutureFrames = STATE.rawFrames.slice(bestIdx);

        // Slice interactive slider timeline to 73 steps (NOW = 0 through +72h)
        const MAX_SLIDER_STEPS = 73;
        STATE.data.times = STATE.fullFutureTimes.slice(0, MAX_SLIDER_STEPS);
        STATE.data.frames = STATE.fullFutureFrames.slice(0, MAX_SLIDER_STEPS);

        // Precompute forward 3h and 24h accumulations using fullFutureFrames
        calculateAccumulation();

        STATE.nowIndex = 0;
        STATE.currentHour = 0;

        const slider = document.getElementById('weather-time-slider');
        if (slider && STATE.data.times) {
            slider.min = 0;
            slider.max = STATE.data.times.length - 1;
            slider.value = 0;
        }

        setupTimelineMarkers();
        updateUI();
        renderFrame(0);
        return true;
    }

    // Fetch helper with AbortController timeout and automatic retry for mobile resilience
    async function fetchChunkWithRetry(url, retries = 2, timeoutMs = 12000) {
        for (let attempt = 0; attempt <= retries; attempt++) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const res = await fetch(url, { signal: controller.signal });
                clearTimeout(timer);
                if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
                return await res.json();
            } catch (err) {
                clearTimeout(timer);
                if (attempt === retries) throw err;
                await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
            }
        }
    }

    // Load Forecast Data with Client Cache & Direct Live Open-Meteo API
    async function loadForecastData(forceRefresh = false) {
        if (STATE.loading) return;

        // If data is already loaded and within 2h TTL, re-anchor current hour instantly
        if (STATE.loaded && !forceRefresh && (Date.now() - STATE.lastRefreshedAt < 2 * 3600 * 1000)) {
            if (syncTimelineToCurrentHour()) {
                return;
            }
        }

        STATE.loading = true;
        const tagInfo = document.getElementById('weather-tag-info');
        if (tagInfo) tagInfo.textContent = 'Connecting...';

        const IDB_CACHE_KEY = 'ecmwf_rain_cache_v2';

        // Clean legacy localStorage rain caches once so quota isn't wasted by ~1MB JSON strings
        try {
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const k = localStorage.key(i);
                if (k && (k.startsWith('ecmwf_rain_cache_') || k.startsWith('ecmwf_rain_ts_'))) {
                    localStorage.removeItem(k);
                }
            }
        } catch (_) {}

        let gotData = false;

        // 1. Check IndexedDB cache (async, non-blocking, 2h TTL with instant preview if >2h old)
        let hasPreview = false;
        if (!forceRefresh && window.indexedDB && typeof idbGet === 'function') {
            try {
                const entry = await idbGet(IDB_CACHE_KEY);
                if (entry && entry.data && hasValidFutureData(entry.data)) {
                    setMasterDataset(entry.data);
                    const cachedTs = entry.ts || 0;
                    if (Date.now() - cachedTs < 2 * 3600 * 1000) {
                        STATE.lastRefreshedAt = cachedTs;
                        gotData = true;
                    } else {
                        syncTimelineToCurrentHour();
                        hasPreview = true;
                    }
                }
            } catch (e) {
                console.warn('🌧️ [ECMWF] IndexedDB cache read error:', e);
            }
        }

        // 2. Direct Live Open-Meteo ECMWF 9km API (Optimized parallel chunks)
        if (!gotData) {
            if (tagInfo) tagInfo.textContent = '⚡ Live 9km API...';
            try {
                const liveData = await fetchDirectFromOpenMeteo();
                if (liveData && liveData.times && liveData.times.length > 0) {
                    setMasterDataset(liveData);
                    gotData = true;
                    if (window.indexedDB && typeof idbSet === 'function') {
                        idbSet(IDB_CACHE_KEY, { ts: Date.now(), data: liveData }).catch(() => {});
                    }
                }
            } catch (apiErr) {
                console.error('🌧️ [ECMWF] Direct API fetch failed:', apiErr);
                if (hasPreview) {
                    gotData = true; // Fallback to remaining hours in cached preview if offline
                }
            }
        }

        STATE.loading = false;

        if (gotData) {
            STATE.loaded = true;
            syncTimelineToCurrentHour();
            if (tagInfo) {
                const isLive = STATE.data.model && STATE.data.model.includes('Direct API');
                tagInfo.textContent = isLive ? 'ECMWF 9km · Live API' : 'ECMWF IFS 0.1° · 72h+';
            }
        } else {
            // Offline / Error feedback
            if (tagInfo) tagInfo.textContent = '⚠️ Offline';
            const timeLabel = document.getElementById('weather-datetime-label');
            if (timeLabel) timeLabel.textContent = 'Forecast reconnecting...';
            const badgeNow = document.getElementById('weather-step-badge');
            if (badgeNow) {
                badgeNow.textContent = 'RETRY';
                badgeNow.style.background = '#f59e0b';
                badgeNow.style.cursor = 'pointer';
                badgeNow.title = 'Click to retry loading live ECMWF forecast';
                badgeNow.onclick = () => loadForecastData(true);
            }
        }
    }

    // Client-side Open-Meteo direct fetch with optimized parallel chunking
    // Requests forecast_days=5 (120h) so any hour of the day has a full 72h slider + 24h accumulation lookahead
    async function fetchDirectFromOpenMeteo() {
        const lats = [];
        const lons = [];
        for (let r = 0; r < ROWS; r++) {
            const lat = BOUNDS[3] - r * ((BOUNDS[3] - BOUNDS[1]) / (ROWS - 1));
            for (let c = 0; c < COLS; c++) {
                const lon = BOUNDS[0] + c * ((BOUNDS[2] - BOUNDS[0]) / (COLS - 1));
                lats.push(lat.toFixed(3));
                lons.push(lon.toFixed(3));
            }
        }

        // Chunk into 175 coordinates (~2.2 KB URL, safe for all mobile networks and proxies)
        const CHUNK_SIZE = 175;
        const urls = [];
        for (let i = 0; i < lats.length; i += CHUNK_SIZE) {
            const chunkLats = lats.slice(i, i + CHUNK_SIZE);
            const chunkLons = lons.slice(i, i + CHUNK_SIZE);
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${chunkLats.join(',')}&longitude=${chunkLons.join(',')}&hourly=precipitation&models=ecmwf_ifs&timezone=Asia/Colombo&forecast_days=5`;
            urls.push(url);
        }

        // Fetch in parallel with timeout + retry resilience
        const responses = await Promise.all(urls.map(url => fetchChunkWithRetry(url, 2, 12000)));

        const allPoints = [];
        for (const json of responses) {
            if (!Array.isArray(json) || !json[0] || !json[0].hourly || !json[0].hourly.time) {
                throw new Error('Invalid Open-Meteo response structure');
            }
            allPoints.push(...json);
        }

        const times = allPoints[0].hourly.time;
        const frames = [];
        // Open-Meteo hourly.precipitation[h] is preceding-hour accumulation (h-1 -> h).
        // Align each timestamp times[h] with the upcoming hour's precipitation (h -> h+1) at index h+1.
        for (let h = 0; h < times.length; h++) {
            const nextH = Math.min(times.length - 1, h + 1);
            const frame = [];
            for (let p = 0; p < allPoints.length; p++) {
                frame.push(Math.round((allPoints[p].hourly.precipitation[nextH] || 0) * 10) / 10);
            }
            frames.push(frame);
        }
        return {
            model: 'ECMWF IFS 9km (Direct API)',
            bounds: BOUNDS,
            rows: ROWS,
            cols: COLS,
            times: times,
            frames: frames,
            updated_at: new Date().toISOString()
        };
    }

    // Attach MapLibre Layer
    function attachMapLayer() {
        if (typeof map === 'undefined') return;

        setupCanvas();

        const src = map.getSource('ecmwf-rain-source');
        if (src) {
            src.setCoordinates([
                [BOUNDS[0], BOUNDS[3]], // Top Left (NW)
                [BOUNDS[2], BOUNDS[3]], // Top Right (NE)
                [BOUNDS[2], BOUNDS[1]], // Bottom Right (SE)
                [BOUNDS[0], BOUNDS[1]]  // Bottom Left (SW)
            ]);
        } else {
            map.addSource('ecmwf-rain-source', {
                type: 'canvas',
                canvas: 'ecmwf-rain-canvas',
                coordinates: [
                    [BOUNDS[0], BOUNDS[3]], // Top Left (NW)
                    [BOUNDS[2], BOUNDS[3]], // Top Right (NE)
                    [BOUNDS[2], BOUNDS[1]], // Bottom Right (SE)
                    [BOUNDS[0], BOUNDS[1]]  // Bottom Left (SW)
                ],
                animate: false
            });
        }

        if (!map.getLayer('ecmwf-rain-layer')) {
            // Place before inspection points so hazard points remain crisp and readable on top
            const beforeId = map.getLayer('z-index-6-top') ? 'z-index-6-top' : 
                            (map.getLayer('z-index-5-overlays') ? 'z-index-5-overlays' : undefined);

            map.addLayer({
                id: 'ecmwf-rain-layer',
                type: 'raster',
                source: 'ecmwf-rain-source',
                paint: {
                    'raster-opacity': STATE.opacity,
                    'raster-resampling': 'linear',
                    'raster-fade-duration': 0
                }
            }, beforeId);
        } else {
            map.setLayoutProperty('ecmwf-rain-layer', 'visibility', 'visible');
            map.setPaintProperty('ecmwf-rain-layer', 'raster-opacity', STATE.opacity);
        }
    }

    function detachMapLayer() {
        if (typeof map === 'undefined') return;
        const src = map.getSource('ecmwf-rain-source');
        if (src && typeof src.pause === 'function') src.pause();
        if (map.getLayer('ecmwf-rain-layer')) {
            map.setLayoutProperty('ecmwf-rain-layer', 'visibility', 'none');
        }
        if (STATE.activePopup) {
            STATE.activePopup.remove();
            STATE.activePopup = null;
        }
    }

    // Update UI Elements
    function updateUI() {
        const slider = document.getElementById('weather-time-slider');
        if (slider) slider.value = STATE.currentHour;

        const timeLabel = document.getElementById('weather-datetime-label');
        const offsetLabel = document.getElementById('weather-offset-label');
        const badgeNow = document.getElementById('weather-step-badge');
        const peakVal = document.getElementById('weather-peak-val');

        if (STATE.data && STATE.data.times && STATE.data.times[STATE.currentHour]) {
            const rawTime = STATE.data.times[STATE.currentHour];
            const d = parseForecastTime(rawTime);
            if (timeLabel) timeLabel.textContent = formatColomboTime(d);
            
            const nowIdx = (STATE.nowIndex !== undefined) ? STATE.nowIndex : 0;
            const offsetHours = STATE.currentHour - nowIdx;

            if (offsetLabel) {
                if (offsetHours === 0) offsetLabel.textContent = '(Now)';
                else if (offsetHours > 0) offsetLabel.textContent = `(+${offsetHours}h)`;
                else offsetLabel.textContent = `(${offsetHours}h)`;
            }

            if (badgeNow) {
                if (offsetHours === 0) {
                    badgeNow.textContent = 'NOW';
                    badgeNow.style.background = '#ef4444';
                    badgeNow.style.cursor = 'default';
                    badgeNow.title = 'Current real-time forecast hour';
                    badgeNow.onclick = null;
                } else {
                    badgeNow.textContent = offsetHours > 0 ? `+${offsetHours}h` : `${offsetHours}h`;
                    badgeNow.style.background = offsetHours > 0 ? '#0ea5e9' : '#64748b';
                    badgeNow.style.cursor = 'pointer';
                    badgeNow.title = 'Click to jump back to NOW';
                    badgeNow.onclick = () => {
                        pause();
                        STATE.currentHour = 0;
                        updateUI();
                        renderFrame(0);
                    };
                }
            }

            // Calculate current island peak
            let activeFrames = STATE.data.frames;
            let unit = 'mm/h';
            if (STATE.mode === 'acc3' && STATE.acc3Frames) {
                activeFrames = STATE.acc3Frames;
                unit = 'mm / 3h';
            } else if (STATE.mode === 'acc24' && STATE.acc24Frames) {
                activeFrames = STATE.acc24Frames;
                unit = 'mm / 24h';
            }

            const currentFrame = activeFrames[STATE.currentHour] || [];
            let maxP = 0;
            for (let i = 0; i < currentFrame.length; i++) {
                if (currentFrame[i] > maxP) maxP = currentFrame[i];
            }

            if (peakVal) {
                peakVal.textContent = `${maxP.toFixed(1)} ${unit}`;
                if (STATE.mode === 'acc24') {
                    if (maxP >= 150) {
                        peakVal.style.color = '#f87171'; // Red Level 3
                    } else if (maxP >= 100) {
                        peakVal.style.color = '#fb923c'; // Amber Level 2
                    } else if (maxP >= 75) {
                        peakVal.style.color = '#facc15'; // Yellow Level 1
                    } else {
                        peakVal.style.color = '#38bdf8';
                    }
                } else if (STATE.mode === 'acc3') {
                    if (maxP >= 75) {
                        peakVal.style.color = '#f87171';
                    } else if (maxP >= 40) {
                        peakVal.style.color = '#fb923c';
                    } else if (maxP >= 20) {
                        peakVal.style.color = '#facc15';
                    } else {
                        peakVal.style.color = '#38bdf8';
                    }
                } else {
                    if (maxP >= 35) {
                        peakVal.style.color = '#f87171';
                    } else if (maxP >= 15) {
                        peakVal.style.color = '#fb923c';
                    } else if (maxP >= 7.5) {
                        peakVal.style.color = '#facc15';
                    } else {
                        peakVal.style.color = '#38bdf8';
                    }
                }
            }

            // Keep open popup dynamically synchronized with timeline scrubber
            if (STATE.activePopup && STATE.activePopup.isOpen() && STATE.lastClickedCoord) {
                showWeatherPopup(STATE.lastClickedCoord.lng, STATE.lastClickedCoord.lat, true);
            }
            updateHrWeatherAlertSummary();
        }
    }

    // Cross-reference 24h forward rainfall grid with High-Risk sites in localSearchIndex
    let _hrWarnMatches = [];
    let _hrWarnCycleIdx = 0;

    function updateHrWeatherAlertSummary() {
        const pill = document.getElementById('weather-hr-warning-pill');
        if (!pill) return;
        if (!STATE.loaded || !STATE.acc24Frames || !localSearchIndex || localSearchIndex.length === 0) {
            pill.style.display = 'none';
            return;
        }
        const frame24 = STATE.acc24Frames[STATE.currentHour];
        if (!frame24) {
            pill.style.display = 'none';
            return;
        }

        const lonSpan = BOUNDS[2] - BOUNDS[0];
        const latSpan = BOUNDS[3] - BOUNDS[1];
        const maxC = COLS - 1;
        const maxR = ROWS - 1;

        const alerts = [];
        const byDistrict = {};
        let lvl3Count = 0, lvl2Count = 0, lvl1Count = 0;

        for (let i = 0; i < localSearchIndex.length; i++) {
            const it = localSearchIndex[i];
            const cls = it._cls || classifyRisk(it.r);
            if (cls !== 'HR') continue;
            if (it.lon < BOUNDS[0] || it.lon > BOUNDS[2] || it.lat < BOUNDS[1] || it.lat > BOUNDS[3]) continue;

            const cFrac = ((it.lon - BOUNDS[0]) / lonSpan) * maxC;
            const rFrac = ((BOUNDS[3] - it.lat) / latSpan) * maxR;
            const c0 = Math.floor(cFrac);
            const c1 = Math.min(maxC, c0 + 1);
            const fx = cFrac - c0;
            const r0 = Math.floor(rFrac);
            const r1 = Math.min(maxR, r0 + 1);
            const fy = rFrac - r0;

            const top = (frame24[r0 * COLS + c0] || 0) + ((frame24[r0 * COLS + c1] || 0) - (frame24[r0 * COLS + c0] || 0)) * fx;
            const bot = (frame24[r1 * COLS + c0] || 0) + ((frame24[r1 * COLS + c1] || 0) - (frame24[r1 * COLS + c0] || 0)) * fx;
            const mm24 = top + (bot - top) * fy;

            if (mm24 >= 75) {
                if (mm24 >= 150) lvl3Count++;
                else if (mm24 >= 100) lvl2Count++;
                else lvl1Count++;
                const dist = cleanName(it.dis || '') || 'Other';
                byDistrict[dist] = (byDistrict[dist] || 0) + 1;
                alerts.push({ item: it, mm24 });
            }
        }

        if (alerts.length === 0) {
            _hrWarnMatches = [];
            pill.style.display = 'none';
            return;
        }

        alerts.sort((a, b) => b.mm24 - a.mm24);
        _hrWarnMatches = alerts;
        _hrWarnCycleIdx = 0;

        const topDists = Object.entries(byDistrict)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([d, n]) => `${escapeHtml(d)}: ${n}`)
            .join(', ');

        let levelClass = 'warn-l1';
        let icon = '⚠️';
        let thresholdLabel = '≥75mm';
        if (lvl3Count > 0) { levelClass = 'warn-l3'; icon = '🛑'; thresholdLabel = '≥150mm'; }
        else if (lvl2Count > 0) { levelClass = 'warn-l2'; icon = '🚨'; thresholdLabel = '≥100mm'; }

        pill.className = `weather-hr-warning ${levelClass}`;
        pill.style.display = 'flex';
        const peakSiteName = ((alerts[0].item.n || 'HR site') + '').replace(/NBRO/g, 'NBRI');
        pill.innerHTML = `<span>${icon} <b>${alerts.length}</b> HR site${alerts.length > 1 ? 's' : ''} in 24h warning (${thresholdLabel} · ${topDists})</span><span class="weather-hr-cta">Inspect Peak →</span>`;
        pill.title = `Peak HR site: ${peakSiteName} (${alerts[0].mm24.toFixed(0)} mm/24h). Click to cycle high-risk sites.`;
        pill.onclick = () => {
            if (_hrWarnMatches.length === 0 || typeof map === 'undefined') return;
            const pick = _hrWarnMatches[_hrWarnCycleIdx % _hrWarnMatches.length];
            _hrWarnCycleIdx++;
            const cb = document.getElementById('layer-inspection');
            if (cb && !cb.checked) {
                cb.checked = true;
                cb.dispatchEvent(new Event('change'));
            }
            if (!window.inspectionLoaded && window.loadInspection) window.loadInspection();
            map.flyTo({ center: [pick.item.lon, pick.item.lat], zoom: 14, duration: 1000 });
            showWeatherPopup(pick.item.lon, pick.item.lat, false);
        };
    }

    window.refreshWeatherHrWarnings = updateHrWeatherAlertSummary;
    window.queryRainForecastAt = function (lng, lat) {
        if (!STATE.loaded) return null;
        return queryRainfallAtCoord(lng, lat);
    };

    function setupTimelineMarkers() {
        if (!STATE.data || !STATE.data.times) return;
        const d1 = document.getElementById('mark-day-1');
        const d2 = document.getElementById('mark-day-2');
        const d3 = document.getElementById('mark-day-3');
        const d4 = document.getElementById('mark-day-4');

        // Index 0 is NOW!
        if (d1) d1.textContent = 'NOW';

        const step24 = Math.min(24, STATE.data.times.length - 1);
        if (STATE.data.times[step24] && d2) {
            const dt2 = parseForecastTime(STATE.data.times[step24]);
            d2.textContent = `+24h (${formatColomboDay(dt2)})`;
        }
        const step48 = Math.min(48, STATE.data.times.length - 1);
        if (STATE.data.times[step48] && d3) {
            const dt3 = parseForecastTime(STATE.data.times[step48]);
            d3.textContent = `+48h (${formatColomboDay(dt3)})`;
        }
        const step72 = Math.min(72, STATE.data.times.length - 1);
        if (STATE.data.times[step72] && d4) {
            const dt4 = parseForecastTime(STATE.data.times[step72]);
            d4.textContent = `+72h (${formatColomboDay(dt4)})`;
        }
    }

    // Playback Controller
    function togglePlay() {
        if (STATE.isPlaying) {
            pause();
        } else {
            const totalHours = STATE.data && STATE.data.times ? STATE.data.times.length : 72;
            // If already at or past the end, restart from the beginning (Run Again!)
            if (STATE.currentHour >= totalHours - 1) {
                STATE.currentHour = 0;
                updateUI();
                renderFrame(STATE.currentHour);
            }
            play();
        }
    }

    function play() {
        const totalHours = STATE.data && STATE.data.times ? STATE.data.times.length : 72;
        // If at the end, immediately rewind to start and run again
        if (STATE.currentHour >= totalHours - 1) {
            STATE.currentHour = 0;
            updateUI();
            renderFrame(STATE.currentHour);
        }

        STATE.isPlaying = true;
        const icon = document.getElementById('weather-play-icon');
        if (icon) icon.textContent = '❚❚';
        const playBtn = document.getElementById('weather-play-btn');
        if (playBtn) playBtn.title = 'Pause forecast';

        if (STATE.playInterval) clearInterval(STATE.playInterval);
        STATE.playInterval = setInterval(() => {
            const numHours = STATE.data && STATE.data.times ? STATE.data.times.length : 72;
            if (STATE.currentHour + 1 >= numHours) {
                if (STATE.isLooping) {
                    // Loop back to NOW (index 0) smoothly
                    STATE.currentHour = 0;
                    updateUI();
                    renderFrame(STATE.currentHour);
                } else {
                    // Completed one full run! Stop at the end and present "Run again" state
                    STATE.currentHour = numHours - 1;
                    pause();
                    const pIcon = document.getElementById('weather-play-icon');
                    if (pIcon) pIcon.textContent = '🔁';
                    const pBtn = document.getElementById('weather-play-btn');
                    if (pBtn) pBtn.title = 'Run again from start (NOW)';
                    updateUI();
                    renderFrame(STATE.currentHour);
                }
            } else {
                STATE.currentHour += 1;
                updateUI();
                renderFrame(STATE.currentHour);
            }
        }, 750);
    }

    function pause() {
        STATE.isPlaying = false;
        const totalHours = STATE.data && STATE.data.times ? STATE.data.times.length : 72;
        const isAtEnd = STATE.currentHour >= totalHours - 1;
        const icon = document.getElementById('weather-play-icon');
        if (icon) {
            icon.textContent = (isAtEnd && !STATE.isLooping) ? '🔁' : '▶';
        }
        const playBtn = document.getElementById('weather-play-btn');
        if (playBtn) {
            playBtn.title = (isAtEnd && !STATE.isLooping) ? 'Run again from start (NOW)' : 'Play forecast';
        }
        if (STATE.playInterval) {
            clearInterval(STATE.playInterval);
            STATE.playInterval = null;
        }
    }

    function toggleLoop() {
        STATE.isLooping = !STATE.isLooping;
        const loopBtn = document.getElementById('weather-loop-btn');
        if (loopBtn) {
            if (STATE.isLooping) {
                loopBtn.classList.add('active');
                loopBtn.title = 'Repeat Mode: Continuous Loop (Click to Play Once)';
                if (typeof showToast === 'function') showToast('Rainfall animation: Continuous Loop ON', 'info', 2000);
            } else {
                loopBtn.classList.remove('active');
                loopBtn.title = 'Repeat Mode: Play Once & Stop (Click to Loop)';
                if (typeof showToast === 'function') showToast('Rainfall animation: Play Once & Stop', 'info', 2000);
            }
        }
    }

    function step(delta) {
        pause();
        const totalHours = STATE.data && STATE.data.times ? STATE.data.times.length : 72;
        STATE.currentHour = (STATE.currentHour + delta + totalHours) % totalHours;
        updateUI();
        renderFrame(STATE.currentHour);
    }

    // Switch between 1h Rate, 3h Rate, and 24h Total modes
    function setMode(newMode) {
        if (STATE.mode === newMode) return;
        STATE.mode = newMode;

        const btnRate = document.getElementById('btn-weather-mode-rate');
        const btnAcc3 = document.getElementById('btn-weather-mode-acc3');
        const btnAcc24 = document.getElementById('btn-weather-mode-acc24');
        const legendLabel = document.getElementById('weather-legend-label');
        const ticksWrap = document.getElementById('weather-ticks-wrap');

        // Reset pill active states
        if (btnRate) btnRate.classList.remove('active');
        if (btnAcc3) btnAcc3.classList.remove('active');
        if (btnAcc24) btnAcc24.classList.remove('active');

        if (newMode === 'rate') {
            if (btnRate) btnRate.classList.add('active');
            if (legendLabel) legendLabel.textContent = 'Predicted Intensity (mm/h):';
            if (ticksWrap) {
                ticksWrap.innerHTML = `
                    <span>0.1</span>
                    <span>1</span>
                    <span>2.5</span>
                    <span>5</span>
                    <span>10</span>
                    <span>20</span>
                    <span>35</span>
                    <span>50+</span>
                `;
            }
        } else if (newMode === 'acc3') {
            if (btnAcc3) btnAcc3.classList.add('active');
            if (legendLabel) legendLabel.textContent = '3h Predicted Accumulation (mm):';
            if (ticksWrap) {
                ticksWrap.innerHTML = `
                    <span>0.5</span>
                    <span>2</span>
                    <span>5</span>
                    <span>10</span>
                    <span>20</span>
                    <span>35</span>
                    <span>50</span>
                    <span>75+</span>
                `;
            }
        } else if (newMode === 'acc24') {
            if (btnAcc24) btnAcc24.classList.add('active');
            if (legendLabel) legendLabel.textContent = '24h Predicted Accumulation (mm):';
            if (ticksWrap) {
                ticksWrap.innerHTML = `
                    <span>2</span>
                    <span>10</span>
                    <span>25</span>
                    <span>50</span>
                    <span class="tick-nbro nbro-l1" title="Level 1: Watch (≥75mm)">75mm ⚠️</span>
                    <span class="tick-nbro nbro-l2" title="Level 2: Alert (≥100mm)">100mm 🚨</span>
                    <span class="tick-nbro nbro-l3" title="Level 3: Evacuation (≥150mm)">150mm+ 🛑</span>
                `;
            }
        }

        updateUI();
        renderFrame(STATE.currentHour);
    }

    // Query value at given [lng, lat]
    function queryRainfallAtCoord(lng, lat) {
        if (!STATE.data || !STATE.data.frames) return null;
        if (lng < BOUNDS[0] || lng > BOUNDS[2] || lat < BOUNDS[1] || lat > BOUNDS[3]) return null;

        const colFrac = (lng - BOUNDS[0]) / (BOUNDS[2] - BOUNDS[0]) * (COLS - 1);
        const rowFrac = (BOUNDS[3] - lat) / (BOUNDS[3] - BOUNDS[1]) * (ROWS - 1);

        const c0 = Math.floor(colFrac);
        const c1 = Math.min(COLS - 1, c0 + 1);
        const fx = colFrac - c0;

        const r0 = Math.floor(rowFrac);
        const r1 = Math.min(ROWS - 1, r0 + 1);
        const fy = rowFrac - r0;

        function interp(frame) {
            const v00 = frame[r0 * COLS + c0] || 0;
            const v10 = frame[r0 * COLS + c1] || 0;
            const v01 = frame[r1 * COLS + c0] || 0;
            const v11 = frame[r1 * COLS + c1] || 0;
            const top = v00 + (v10 - v00) * fx;
            const bot = v01 + (v11 - v01) * fx;
            return Math.max(0, top + (bot - top) * fy);
        }

        const rateVal = interp(STATE.data.frames[STATE.currentHour] || []);
        const acc3Val = (STATE.acc3Frames && STATE.acc3Frames[STATE.currentHour]) ?
                        interp(STATE.acc3Frames[STATE.currentHour]) : rateVal;
        const acc24Val = (STATE.acc24Frames && STATE.acc24Frames[STATE.currentHour]) ? 
                        interp(STATE.acc24Frames[STATE.currentHour]) : rateVal;

        // Extract 24-hour forward hourly series & peak arrival time from fullFutureFrames
        const sourceFrames = (STATE.fullFutureFrames && STATE.fullFutureFrames.length > 0)
            ? STATE.fullFutureFrames : STATE.data.frames;
        const sourceTimes = (STATE.fullFutureTimes && STATE.fullFutureTimes.length > 0)
            ? STATE.fullFutureTimes : STATE.data.times;

        const hourly24 = [];
        let peakRate24 = 0;
        let peakTime24 = sourceTimes[STATE.currentHour];
        const endH = Math.min(sourceFrames.length - 1, STATE.currentHour + 23);
        for (let ph = STATE.currentHour; ph <= endH; ph++) {
            const hrVal = Math.round(interp(sourceFrames[ph] || []) * 10) / 10;
            const hrTime = sourceTimes[ph];
            hourly24.push({ val: hrVal, time: hrTime });
            if (hrVal > peakRate24) {
                peakRate24 = hrVal;
                peakTime24 = hrTime;
            }
        }

        return {
            rate: Math.round(rateVal * 10) / 10,
            acc3: Math.round(acc3Val * 10) / 10,
            acc24: Math.round(acc24Val * 10) / 10,
            time: STATE.data.times[STATE.currentHour],
            hourly24,
            peakRate24,
            peakTime24
        };
    }

    // Display / Refresh Weather Popup at Coordinates
    function showWeatherPopup(lng, lat, isUpdate = false) {
        STATE.lastClickedCoord = { lng, lat };
        const res = queryRainfallAtCoord(lng, lat);
        if (!res) return;

        const rawTime = res.time;
        const d = parseForecastTime(rawTime);
        const formattedTime = formatColomboTime(d);
        const offsetHours = STATE.currentHour;
        const offsetLabel = offsetHours === 0 ? 'NOW' : `+${offsetHours}h forecast`;

        // Dynamic forward time spans starting from the selected forecast hour
        const sourceTotalHours = (STATE.fullFutureTimes && STATE.fullFutureTimes.length > 0)
            ? STATE.fullFutureTimes.length
            : (STATE.data && STATE.data.times ? STATE.data.times.length : 72);
        const remainingHours = Math.max(1, sourceTotalHours - STATE.currentHour);
        const actualHours3 = Math.min(3, remainingHours);
        const actualHours24 = Math.min(24, remainingHours);

        const curMs = d.getTime();
        const dEnd1h = new Date(curMs + 3600000);
        const dEnd3h = new Date(curMs + actualHours3 * 3600000);
        const dEnd24h = new Date(curMs + actualHours24 * 3600000);

        const span1h = `${formatColomboHour(d)} → ${formatColomboHour(dEnd1h)}`;
        const span3h = `${formatColomboHour(d)} → ${formatColomboHour(dEnd3h)}`;
        const span24h = `${formatColomboDateShort(d)} ${formatColomboHour(d)} → ${formatColomboDateShort(dEnd24h)} ${formatColomboHour(dEnd24h)}`;
        const label3h = actualHours3 === 3 ? '3h Predicted' : `${actualHours3}h Predicted`;
        const sub3h = actualHours3 === 3 ? '(next 3h total)' : `(next ${actualHours3}h total)`;
        const label24h = actualHours24 === 24 ? '24h Predicted' : `${actualHours24}h Predicted`;
        const sub24h = actualHours24 === 24 ? '(24h total)' : `(${actualHours24}h total)`;
        const winTitle = actualHours24 === 24 ? '24h Forecast Window:' : `${actualHours24}h Forecast Window:`;

        // Peak hour summary & mini 24h bar sparkline
        const peakSummary = res.peakRate24 > 0
            ? `<span style="color:#facc15; font-weight:700;">${res.peakRate24.toFixed(1)} mm/h</span> <span style="color:#cbd5e1;">at ${formatColomboTime(parseForecastTime(res.peakTime24))}</span>`
            : `<span style="color:#94a3b8;">No rain expected (0.0 mm/h)</span>`;

        const maxBarScale = Math.max(5.0, res.peakRate24);
        const sparkBars = (res.hourly24 || []).map((item, idx) => {
            const pct = item.val > 0 ? Math.max(12, Math.min(100, Math.round((item.val / maxBarScale) * 100))) : 5;
            let barColor = 'rgba(148,163,184,0.22)';
            if (item.val >= 35) barColor = '#f87171';
            else if (item.val >= 15) barColor = '#fb923c';
            else if (item.val >= 7.5) barColor = '#facc15';
            else if (item.val >= 2.5) barColor = '#4ade80';
            else if (item.val > 0) barColor = '#38bdf8';
            const tStr = formatColomboHour(parseForecastTime(item.time));
            return `<div title="+${idx}h (${tStr}): ${item.val} mm/h" style="flex:1; height:${pct}%; background:${barColor}; border-radius:2px 2px 0 0; min-width:3px;"></div>`;
        }).join('');

        let alertBadge = '<span class="weather-popup-alert" style="display:block; text-align:center; padding:5px 8px; border-radius:6px; font-weight:600; font-size:0.72rem; background:rgba(34,197,94,0.2); color:#4ade80; border:1px solid rgba(34,197,94,0.35);">✅ Predicted 24h: Normal / Below Warning Level (&lt;75mm)</span>';
        if (res.acc24 >= 150) {
            alertBadge = '<span class="weather-popup-alert" style="display:block; text-align:center; padding:5px 8px; border-radius:6px; font-weight:600; font-size:0.72rem; background:rgba(239,68,68,0.25); color:#f87171; border:1px solid #ef4444;">🛑 Predicted 24h: Level 3 Evacuation Alert (≥150mm)</span>';
        } else if (res.acc24 >= 100) {
            alertBadge = '<span class="weather-popup-alert" style="display:block; text-align:center; padding:5px 8px; border-radius:6px; font-weight:600; font-size:0.72rem; background:rgba(249,115,22,0.25); color:#fb923c; border:1px solid #f97316;">🚨 Predicted 24h: Level 2 Warning Alert (≥100mm)</span>';
        } else if (res.acc24 >= 75) {
            alertBadge = '<span class="weather-popup-alert" style="display:block; text-align:center; padding:5px 8px; border-radius:6px; font-weight:600; font-size:0.72rem; background:rgba(234,179,8,0.25); color:#facc15; border:1px solid #eab308;">⚠️ Predicted 24h: Level 1 Watch Alert (≥75mm)</span>';
        }

        const html = `
            <div class="weather-map-popup-inner">
                <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:5px; padding-right:28px;">
                    <div class="weather-popup-title" style="font-size:0.9rem; font-weight:700; color:#38bdf8; margin:0; display:flex; align-items:center; gap:5px;">
                        <span>🌧️ ECMWF Predicted Rain</span>
                    </div>
                    <span style="font-size:0.6rem; background:rgba(14,165,233,0.2); color:#38bdf8; padding:2px 6px; border-radius:4px; border:1px solid rgba(14,165,233,0.4); font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">Forecast</span>
                </div>
                <div style="font-size:0.74rem; color:#cbd5e1; margin-bottom:8px; line-height:1.4;">
                    <div>📅 <b>Forecast for:</b> <span style="color:#f8fafc; font-weight:600;">${formattedTime}</span> <span style="color:#38bdf8; font-weight:600;">(${offsetLabel})</span></div>
                    <div style="color:#94a3b8; font-size:0.67rem; margin-top:2px;">📍 Lat ${lat.toFixed(3)}, Lon ${lng.toFixed(3)}</div>
                </div>
                
                <!-- 3 Forward Predicted Metric Cards -->
                <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:6px; margin: 6px 0; background:rgba(30,41,59,0.7); padding:8px 6px; border-radius:8px; border:1px solid rgba(255,255,255,0.08); text-align:center;">
                    <div>
                        <span style="font-size:0.63rem; color:#93c5fd; font-weight:600; display:block;">1h Predicted</span>
                        <b style="font-size:1.15rem; color:#38bdf8; display:block; margin:2px 0;">${res.rate} <span style="font-size:0.68rem; font-weight:normal;">mm</span></b>
                        <span style="font-size:0.56rem; color:#67e8f9; display:block;">${span1h}</span>
                        <span style="font-size:0.54rem; color:#94a3b8; display:block;">(upcoming 1h)</span>
                    </div>
                    <div style="border-left:1px solid rgba(255,255,255,0.08); border-right:1px solid rgba(255,255,255,0.08);">
                        <span style="font-size:0.63rem; color:#93c5fd; font-weight:600; display:block;">${label3h}</span>
                        <b style="font-size:1.15rem; color:#67e8f9; display:block; margin:2px 0;">${res.acc3} <span style="font-size:0.68rem; font-weight:normal;">mm</span></b>
                        <span style="font-size:0.56rem; color:#67e8f9; display:block;">${span3h}</span>
                        <span style="font-size:0.54rem; color:#94a3b8; display:block;">${sub3h}</span>
                    </div>
                    <div>
                        <span style="font-size:0.63rem; color:#93c5fd; font-weight:600; display:block;">${label24h}</span>
                        <b style="font-size:1.15rem; color:#f8fafc; display:block; margin:2px 0;">${res.acc24} <span style="font-size:0.68rem; font-weight:normal;">mm</span></b>
                        <span style="font-size:0.56rem; color:#facc15; display:block; font-weight:600;">Next ${actualHours24}h</span>
                        <span style="font-size:0.54rem; color:#94a3b8; display:block;">${sub24h}</span>
                    </div>
                </div>

                <!-- Forward 24h Forecast Window Box + Mini Sparkline -->
                <div style="background:rgba(15,23,42,0.6); border:1px solid rgba(56,189,248,0.25); border-radius:6px; padding:6px 10px; margin:6px 0; font-size:0.66rem; color:#cbd5e1; line-height:1.45;">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span style="color:#94a3b8;">🔮 <b>${winTitle}</b></span>
                        <span style="color:#38bdf8; font-weight:700;">${span24h}</span>
                    </div>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2px;">
                        <span style="color:#94a3b8;">🌧️ <b>Total Rain Expected:</b></span>
                        <span style="color:#f8fafc; font-weight:700;">${res.acc24} mm</span>
                    </div>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2px;">
                        <span style="color:#94a3b8;">⚡ <b>Peak Hour:</b></span>
                        <span>${peakSummary}</span>
                    </div>
                    <div style="display:flex; align-items:flex-end; gap:2px; height:24px; margin-top:6px; padding-top:4px; border-top:1px solid rgba(255,255,255,0.06);">
                        ${sparkBars}
                    </div>
                </div>

                <div style="margin-top:6px;">${alertBadge}</div>
                <div style="font-size:0.61rem; color:#94a3b8; margin-top:6px; line-height:1.35; border-top:1px solid rgba(255,255,255,0.08); padding-top:5px;">
                    💡 <i><b>ECMWF 9km Numerical Weather Prediction:</b> All values show forward predicted rainfall from the selected forecast hour.</i>
                </div>
            </div>
        `;

        if (isUpdate && STATE.activePopup && STATE.activePopup.isOpen()) {
            STATE.activePopup.setHTML(html);
        } else {
            if (window.activeFeaturePopup) {
                window.activeFeaturePopup.remove();
                window.activeFeaturePopup = null;
            }
            if (STATE.activePopup) STATE.activePopup.remove();
            STATE.activePopup = new maplibregl.Popup({ className: 'weather-map-popup', maxWidth: '380px' })
                .setLngLat([lng, lat])
                .setHTML(html)
                .addTo(map);
            STATE.activePopup.on('close', () => {
                STATE.activePopup = null;
                STATE.lastClickedCoord = null;
            });
        }
    }

    window.closeWeatherPopup = function () {
        if (STATE.activePopup) {
            STATE.activePopup.remove();
            STATE.activePopup = null;
        }
    };

    // Map Click Inspector
    function handleMapClick(e) {
        const checkbox = document.getElementById('layer-ecmwf-rain');
        if (!checkbox || !checkbox.checked) return;

        // Don't intercept clicks while measuring tool is active
        if (typeof isMeasuring !== 'undefined' && isMeasuring) return;

        // Don't intercept clicks on existing inspection/station points or active polygon overlays
        try {
            const isMobile = window.innerWidth <= 768;
            const pointLayers = ['inspection_points', 'drone_surveys_points', 'satellite_points', 'arg_locations_points']
                .filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
            if (pointLayers.length > 0) {
                const radius = isMobile ? 32 : 16;
                const bbox = [
                    [e.point.x - radius, e.point.y - radius],
                    [e.point.x + radius, e.point.y + radius]
                ];
                const hits = map.queryRenderedFeatures(bbox, { layers: pointLayers });
                if (hits && hits.length > 0) return;
            }

            const polygonLayers = ['satellite_polygons_fill', 'satellite_polygons_line']
                .filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
            if (polygonLayers.length > 0) {
                const polyBbox = [
                    [e.point.x - 6, e.point.y - 6],
                    [e.point.x + 6, e.point.y + 6]
                ];
                const polyHits = map.queryRenderedFeatures(polyBbox, { layers: polygonLayers });
                if (polyHits && polyHits.length > 0) return;
            }
        } catch (_) {}

        showWeatherPopup(e.lngLat.lng, e.lngLat.lat, false);
    }

    // Wire up all UI Event Listeners
    function setupEventListeners() {
        const checkbox = document.getElementById('layer-ecmwf-rain');
        const player = document.getElementById('weather-player');
        const playBtn = document.getElementById('weather-play-btn');
        const prevBtn = document.getElementById('weather-step-prev');
        const nextBtn = document.getElementById('weather-step-next');
        const loopBtn = document.getElementById('weather-loop-btn');
        const slider = document.getElementById('weather-time-slider');
        const closeBtn = document.getElementById('weather-close-btn');
        const btnRate = document.getElementById('btn-weather-mode-rate');
        const btnAcc3 = document.getElementById('btn-weather-mode-acc3');
        const btnAcc24 = document.getElementById('btn-weather-mode-acc24');
        const opacitySlider = document.getElementById('weather-opacity-slider');
        const opacityVal = document.getElementById('weather-opacity-val');

        if (checkbox) {
            checkbox.addEventListener('change', async function () {
                if (this.checked) {
                    document.body.classList.add('weather-active');
                    if (player) player.classList.remove('hidden');

                    // On mobile (<=768px), auto-collapse the bottom drawer so map and player are immediately visible
                    if (window.innerWidth <= 768) {
                        const cp = document.querySelector('.controls-panel');
                        if (cp) {
                            cp.classList.add('collapsed');
                            try { localStorage.setItem('controlsCollapsed', 'true'); } catch (_) {}
                        }
                    }

                    // Immediate real-time status so mobile user never sees stale placeholder text
                    const timeLabel = document.getElementById('weather-datetime-label');
                    if (timeLabel && !STATE.loaded) {
                        timeLabel.textContent = 'Loading forecast for ' + formatColomboTime(new Date()) + '...';
                    }
                    const badgeNow = document.getElementById('weather-step-badge');
                    if (badgeNow && !STATE.loaded) {
                        badgeNow.textContent = 'SYNC';
                        badgeNow.style.background = '#0ea5e9';
                    }

                    await loadForecastData();
                    if (!this.checked) return;
                    if (!STATE.loaded) {
                        this.checked = false;
                        if (player) player.classList.add('hidden');
                        document.body.classList.remove('weather-active');
                        showToast('⚠️ Live ECMWF forecast unavailable offline.', 'warning');
                        return;
                    }
                    attachMapLayer();
                    renderFrame(STATE.currentHour);
                } else {
                    document.body.classList.remove('weather-active');
                    pause();
                    if (player) player.classList.add('hidden');
                    detachMapLayer();
                }
            });
        }

        if (closeBtn) {
            closeBtn.addEventListener('click', () => {
                if (checkbox) {
                    checkbox.checked = false;
                    checkbox.dispatchEvent(new Event('change'));
                } else {
                    if (player) player.classList.add('hidden');
                    pause();
                    detachMapLayer();
                }
            });
        }

        if (playBtn) playBtn.addEventListener('click', togglePlay);
        if (prevBtn) prevBtn.addEventListener('click', () => step(-1));
        if (nextBtn) nextBtn.addEventListener('click', () => step(1));
        if (loopBtn) loopBtn.addEventListener('click', toggleLoop);

        if (slider) {
            slider.addEventListener('input', (e) => {
                pause();
                STATE.currentHour = parseInt(e.target.value, 10) || 0;
                updateUI();
                renderFrame(STATE.currentHour);
            });
        }

        if (btnRate) btnRate.addEventListener('click', () => setMode('rate'));
        if (btnAcc3) btnAcc3.addEventListener('click', () => setMode('acc3'));
        if (btnAcc24) btnAcc24.addEventListener('click', () => setMode('acc24'));

        if (opacitySlider) {
            opacitySlider.addEventListener('input', (e) => {
                const val = parseInt(e.target.value, 10);
                STATE.opacity = val / 100;
                if (opacityVal) opacityVal.textContent = val + '%';
                if (typeof map !== 'undefined' && map.getLayer('ecmwf-rain-layer')) {
                    map.setPaintProperty('ecmwf-rain-layer', 'raster-opacity', STATE.opacity);
                }
            });
        }

        // Mobile Tab Resume / Phone Wake-up: Automatically re-anchor to real-time current hour
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && STATE.loaded && checkbox && checkbox.checked) {
                if (!syncTimelineToCurrentHour()) {
                    loadForecastData(true);
                }
            }
        });
        window.addEventListener('focus', () => {
            if (STATE.loaded && checkbox && checkbox.checked) {
                if (Date.now() - STATE.lastRefreshedAt >= 2 * 3600 * 1000) {
                    loadForecastData(true);
                } else if (!STATE.isPlaying && STATE.currentHour === 0) {
                    syncTimelineToCurrentHour();
                }
            }
        });

        // Periodic 60-second background check for hour rollover and 2-hour live forecast refresh
        setInterval(() => {
            if (!checkbox || !checkbox.checked || !STATE.loaded || STATE.loading) return;
            if (Date.now() - STATE.lastRefreshedAt >= 2 * 3600 * 1000) {
                loadForecastData(true);
            } else if (!STATE.isPlaying && STATE.currentHour === 0 && STATE.data && STATE.data.times && STATE.data.times[0]) {
                const firstHourMs = parseForecastTime(STATE.data.times[0]).getTime();
                if (Date.now() >= firstHourMs + 3600 * 1000) {
                    syncTimelineToCurrentHour();
                }
            }
        }, 60000);

        // Map Click
        if (typeof map !== 'undefined') {
            map.on('click', handleMapClick);
        }
    }

    // Run setup on DOMContentLoaded or immediate
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setupEventListeners);
    } else {
        setupEventListeners();
    }
})();


