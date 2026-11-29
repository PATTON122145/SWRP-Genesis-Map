/* =========================================================
   GENESIS - FACTION TERRITORIES
   Reads faction ownership directly from database.js
========================================================= */

const GenesisTerritories = (() => {

    const CONFIG = {
        radius: 260,
        boundaryPoints: 48,
        irregularity: 0.20,
        smoothing: 1,

        borderWeight: 2,
        fillOpacity: 0.10,
        scanlineOpacity: 0.13,

        glowOpacity: 0.12,
        glowWeight: 9
    };

    const FACTIONS = {
        "Fel Empire": {
            id: "fel-empire",
            color: "#92999f"
        },
        "Galactic Alliance": {
            id: "galactic-alliance",
            color: "#75c9f5"
        },
        "New Jedi Order": {
            id: "new-jedi-order",
            color: "#e6bd55"
        },
        "One Sith": {
            id: "one-sith",
            color: "#8f2637"
        }
    };

    const layers = {};
    let initialized = false;
    let allVisible = true;

    /* -----------------------------------------------------
       DATABASE ACCESS
    ----------------------------------------------------- */

    function getSystems() {
        try {
            return systems;
        } catch (error) {
            console.error(
                "[Genesis Territories] Could not access systems array.",
                error
            );
            return [];
        }
    }

    /* -----------------------------------------------------
       DETERMINISTIC RANDOMNESS
    ----------------------------------------------------- */

    function seededRandom(seed) {
        let value = seed;

        return function () {
            value = (value * 9301 + 49297) % 233280;
            return value / 233280;
        };
    }

    function factionSeed(name) {
        return name.split("").reduce(
            (total, character) => total + character.charCodeAt(0),
            0
        );
    }

    /* -----------------------------------------------------
       BOUNDARY GENERATION
    ----------------------------------------------------- */

    function generateBoundary(system, factionName) {
        const random = seededRandom(
            factionSeed(factionName + system.name)
        );

        const points = [];
        const centerX = system.x;
        const centerY = system.y;

        for (let i = 0; i < CONFIG.boundaryPoints; i++) {
            const angle =
                (Math.PI * 2 * i) / CONFIG.boundaryPoints;

            const variation =
                1 + (random() * 2 - 1) * CONFIG.irregularity;

            const radius = CONFIG.radius * variation;

            const x = centerX + Math.cos(angle) * radius;
            const y = centerY + Math.sin(angle) * radius;

            points.push([y, x]);
        }

        return smoothBoundary(points, CONFIG.smoothing);
    }

    function smoothBoundary(points, iterations) {
        let result = points;

        for (let iteration = 0; iteration < iterations; iteration++) {
            const smoothed = [];

            for (let i = 0; i < result.length; i++) {
                const current = result[i];
                const next = result[(i + 1) % result.length];

                smoothed.push([
                    current[0] * 0.75 + next[0] * 0.25,
                    current[1] * 0.75 + next[1] * 0.25
                ]);

                smoothed.push([
                    current[0] * 0.25 + next[0] * 0.75,
                    current[1] * 0.25 + next[1] * 0.75
                ]);
            }

            result = smoothed;
        }

        return result;
    }

    /* -----------------------------------------------------
       SVG SCANLINE PATTERN
    ----------------------------------------------------- */

    function createScanlinePattern(faction) {
        const svgNS = "http://www.w3.org/2000/svg";

        let svg = document.getElementById(
            "genesis-territory-patterns"
        );

        if (!svg) {
            svg = document.createElementNS(svgNS, "svg");
            svg.setAttribute("id", "genesis-territory-patterns");
            svg.setAttribute("width", "0");
            svg.setAttribute("height", "0");

            const defs = document.createElementNS(svgNS, "defs");
            svg.appendChild(defs);

            document.body.appendChild(svg);
        }

        const defs = svg.querySelector("defs");
        const patternId = "territory-pattern-" + faction.id;

        if (document.getElementById(patternId)) {
            return patternId;
        }

        const pattern = document.createElementNS(svgNS, "pattern");

        pattern.setAttribute("id", patternId);
        pattern.setAttribute("patternUnits", "userSpaceOnUse");
        pattern.setAttribute("width", "10");
        pattern.setAttribute("height", "10");
        pattern.setAttribute("patternTransform", "rotate(45)");

        const line = document.createElementNS(svgNS, "line");

        line.setAttribute("x1", "0");
        line.setAttribute("y1", "0");
        line.setAttribute("x2", "0");
        line.setAttribute("y2", "10");
        line.setAttribute("stroke", faction.color);
        line.setAttribute("stroke-width", "2");
        line.setAttribute("opacity", "0.55");

        pattern.appendChild(line);
        defs.appendChild(pattern);

        return patternId;
    }

    /* -----------------------------------------------------
       TERRITORY LAYERS
    ----------------------------------------------------- */

    function buildFactionTerritory(factionName, factionSystems) {
        const faction = FACTIONS[factionName];

        if (!factionSystems.length) {
            console.warn(
                "[Genesis Territories] No systems found for:",
                factionName
            );
            return;
        }

        const group = L.layerGroup();

        factionSystems.forEach(system => {
            const boundary = generateBoundary(system, factionName);
            const patternId = createScanlinePattern(faction);

            L.polygon(boundary, {
                color: faction.color,
                weight: CONFIG.glowWeight,
                opacity: CONFIG.glowOpacity,
                fill: false,
                interactive: false
            }).addTo(group);

            L.polygon(boundary, {
                color: faction.color,
                weight: CONFIG.borderWeight,
                opacity: 0.95,
                fillColor: faction.color,
                fillOpacity: CONFIG.fillOpacity,
                interactive: false
            }).addTo(group);

            const scanlines = L.polygon(boundary, {
                color: faction.color,
                weight: 0,
                opacity: 0,
                fillColor: faction.color,
                fillOpacity: CONFIG.scanlineOpacity,
                interactive: false
            }).addTo(group);

            scanlines.on("add", function () {
                const path = scanlines.getElement();

                if (path) {
                    path.setAttribute(
                        "fill",
                        "url(#" + patternId + ")"
                    );
                }
            });
        });

        layers[faction.id] = group;
        group.addTo(map);
    }

    /* -----------------------------------------------------
       BUILD TERRITORIES FROM DATABASE
    ----------------------------------------------------- */

    function buildAll() {
        const database = getSystems();

        if (!database || !database.length) {
            console.error(
                "[Genesis Territories] Systems database is empty or unavailable."
            );
            return;
        }

        const grouped = {};

        Object.keys(FACTIONS).forEach(name => {
            grouped[name] = [];
        });

        database.forEach(system => {
            if (!system.affiliation) return;

            const factionName = system.affiliation.trim();

            if (grouped[factionName]) {
                grouped[factionName].push(system);
            }
        });

        Object.keys(FACTIONS).forEach(name => {
            buildFactionTerritory(name, grouped[name]);
        });

        console.log(
            "[Genesis Territories] Built territories:",
            Object.fromEntries(
                Object.entries(grouped).map(([name, entries]) => [
                    name,
                    entries.length
                ])
            )
        );
    }

    /* -----------------------------------------------------
       VISIBILITY CONTROLS
    ----------------------------------------------------- */

    function setAllVisible(visible) {
        allVisible = visible;

        Object.values(layers).forEach(layer => {
            if (visible) {
                layer.addTo(map);
            } else {
                map.removeLayer(layer);
            }
        });
    }

    function setFactionVisible(id, visible) {
        const layer = layers[id];

        if (!layer) return;

        if (visible && allVisible) {
            layer.addTo(map);
        } else {
            map.removeLayer(layer);
        }
    }

    function getVisibility() {
        const state = {};

        Object.entries(layers).forEach(([id, layer]) => {
            state[id] = map.hasLayer(layer);
        });

        return state;
    }

    /* -----------------------------------------------------
       INITIALIZATION
    ----------------------------------------------------- */

    function initialize() {
        if (initialized) return;

        if (typeof L === "undefined" || typeof map === "undefined") {
            console.error(
                "[Genesis Territories] Leaflet or map is unavailable."
            );
            return;
        }

        buildAll();
        initialized = true;

        console.log(
            "[Genesis Territories] Initialized successfully."
        );
    }

    return {
        initialize,
        setAllVisible,
        setFactionVisible,
        getVisibility,
        factions: FACTIONS
    };

})();

/* ---------------------------------------------------------
   GLOBAL FUNCTIONS FOR OVERLAY WINDOW CONTROLS
--------------------------------------------------------- */

function setAllTerritoriesVisible(visible) {
    GenesisTerritories.setAllVisible(visible);
}

function setFactionTerritoryVisible(id, visible) {
    GenesisTerritories.setFactionVisible(id, visible);
}

GenesisTerritories.initialize();
