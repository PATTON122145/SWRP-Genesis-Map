
/* =========================================================
   SWRP GENESIS — FACTION TERRITORIES
   Version 1.0
   ========================================================= */

/*
   REQUIREMENTS:
   - Leaflet must already be loaded.
   - The map variable must already exist.
   - Your system database must already be loaded.

   Initial territorial claims:
   FE  = Bastion
   GA  = Coruscant
   NJO = Yavin 4
   OS  = Exegol
*/

const GenesisTerritories = (() => {

    // =============================================
    // CONFIGURATION
    // =============================================

    const CONFIG = {

        influenceRadius: 260,

        boundaryPoints: 48,

        irregularity: 0.20,

        smoothing: 1,

        borderWeight: 2,

        fillOpacity: 0.10,

        scanlineOpacity: 0.13,

        glowOpacity: 0.12,

        glowWeight: 9

    };


    // =============================================
    // FACTION DEFINITIONS
    // =============================================

    const FACTIONS = {

        FE: {
            name: "Fel Empire",
            color: "#92999f",
            systems: ["Bastion"]
        },

        GA: {
            name: "Galactic Alliance",
            color: "#75c9f5",
            systems: ["Coruscant"]
        },

        NJO: {
            name: "New Jedi Order",
            color: "#e6bd55",
            systems: ["Yavin System"]
        },

        OS: {
            name: "One Sith",
            color: "#8f2637",
            systems: ["Exegol"]
        }

    };


    // =============================================
    // LEAFLET LAYERS
    // =============================================

    const territoryLayers = {};

    Object.keys(FACTIONS).forEach(id => {

        territoryLayers[id] = L.layerGroup();

    });


    // =============================================
    // SYSTEM DATABASE LOOKUP
    // =============================================

    function getSystems() {

        // Accommodates common database variable names.
        // Adjust this function if your database uses
        // a different structure.

        if (typeof systems !== "undefined") return systems;

        if (typeof planets !== "undefined") return planets;

        if (typeof systemData !== "undefined") return systemData;

        return [];

    }


    function findSystem(name) {

        const database = getSystems();

        return database.find(system =>

            system.name &&
            system.name.toLowerCase() === name.toLowerCase()

        );

    }


    function getCoordinates(system) {

        if (!system) return null;

        if (
            typeof system.x !== "number" ||
            typeof system.y !== "number"
        ) {
            return null;
        }

        return [system.y, system.x];

    }


    // =============================================
    // SVG SCANLINE PATTERN
    // =============================================

    function createScanlinePattern(id, color) {

        const svgNS = "http://www.w3.org/2000/svg";

        let svg = document.getElementById(
            "genesisTerritoryPatterns"
        );

        if (!svg) {

            svg = document.createElementNS(svgNS, "svg");

            svg.setAttribute("id", "genesisTerritoryPatterns");

            svg.setAttribute("width", "0");
            svg.setAttribute("height", "0");

            svg.style.position = "absolute";
            svg.style.pointerEvents = "none";

            document.body.appendChild(svg);

        }

        const patternId = `territory-pattern-${id}`;

        if (document.getElementById(patternId)) return;

        const defs = document.createElementNS(svgNS, "defs");

        const pattern = document.createElementNS(
            svgNS,
            "pattern"
        );

        pattern.setAttribute("id", patternId);
        pattern.setAttribute("patternUnits", "userSpaceOnUse");
        pattern.setAttribute("width", "12");
        pattern.setAttribute("height", "12");
        pattern.setAttribute("patternTransform", "rotate(45)");

        const line = document.createElementNS(svgNS, "line");

        line.setAttribute("x1", "0");
        line.setAttribute("y1", "0");
        line.setAttribute("x2", "0");
        line.setAttribute("y2", "12");

        line.setAttribute("stroke", color);
        line.setAttribute("stroke-width", "2");
        line.setAttribute("stroke-opacity", "0.45");

        pattern.appendChild(line);
        defs.appendChild(pattern);
        svg.appendChild(defs);

    }


    // =============================================
    // GENERATE IRREGULAR TERRITORY
    // =============================================

    function generateBoundary(center, factionId) {

        const points = [];

        const count = CONFIG.boundaryPoints;

        const radius = CONFIG.influenceRadius;

        // Consistent irregularity for each faction.
        // This prevents the territory from changing
        // shape every time it is regenerated.

        let seed = factionId
            .split("")
            .reduce((sum, char) => sum + char.charCodeAt(0), 0);

        function random() {

            seed = (seed * 9301 + 49297) % 233280;

            return seed / 233280;

        }

        for (let i = 0; i < count; i++) {

            const angle = (Math.PI * 2 * i) / count;

            const variation =
                1 + (random() - 0.5) * CONFIG.irregularity * 2;

            const distance = radius * variation;

            const x = center[1] + Math.cos(angle) * distance;

            const y = center[0] + Math.sin(angle) * distance;

            points.push([y, x]);

        }

        return points;

    }


    // =============================================
    // SMOOTH TERRITORY BOUNDARY
    // =============================================

    function smoothBoundary(points) {

        let result = points;

        for (let pass = 0; pass < CONFIG.smoothing; pass++) {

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


    // =============================================
    // BUILD FACTION TERRITORY
    // =============================================

    function buildFactionTerritory(id) {

        const faction = FACTIONS[id];

        if (!faction) return;

        const layer = territoryLayers[id];

        layer.clearLayers();

        createScanlinePattern(id, faction.color);

        faction.systems.forEach(systemName => {

            const system = findSystem(systemName);

            if (!system) {

                console.warn(
                    `[Genesis Territories] System not found: ${systemName}`
                );

                return;

            }

            const center = getCoordinates(system);

            if (!center) {

                console.warn(
                    `[Genesis Territories] Invalid coordinates: ${systemName}`
                );

                return;

            }

            let boundary = generateBoundary(center, id);

            boundary = smoothBoundary(boundary);

            // OUTER GLOW

            L.polygon(boundary, {

                color: faction.color,

                weight: CONFIG.glowWeight,

                opacity: CONFIG.glowOpacity,

                fill: false,

                interactive: false,

                smoothFactor: 1.5

            }).addTo(layer);


            // MAIN TERRITORY FILL

            L.polygon(boundary, {

                color: faction.color,

                weight: CONFIG.borderWeight,

                opacity: 0.95,

                fillColor: faction.color,

                fillOpacity: CONFIG.fillOpacity,

                interactive: false,

                smoothFactor: 1.5

            }).addTo(layer);


            // SCANLINES

            L.polygon(boundary, {

                stroke: false,

                fill: true,

                fillColor: faction.color,

                fillOpacity: CONFIG.scanlineOpacity,

                className: `territory-scanlines territory-${id}`,

                interactive: false

            }).addTo(layer);

        });

    }


    // =============================================
    // BUILD ALL TERRITORIES
    // =============================================

    function buildAll() {

        Object.keys(FACTIONS).forEach(id => {

            buildFactionTerritory(id);

        });

    }


    // =============================================
    // VISIBILITY CONTROLS
    // =============================================

    function setFactionVisible(id, visible) {

        const layer = territoryLayers[id];

        if (!layer) return;

        if (visible) {

            if (!map.hasLayer(layer)) {

                layer.addTo(map);

            }

        } else {

            map.removeLayer(layer);

        }

    }


    function setAllVisible(visible) {

        Object.keys(FACTIONS).forEach(id => {

            setFactionVisible(id, visible);

        });

    }


    // =============================================
    // INITIALIZE
    // =============================================

    function initialize() {

        buildAll();

        console.log(
            "[Genesis Territories] Initialized successfully."
        );

    }


    // =============================================
    // PUBLIC API
    // =============================================

    return {

        initialize,

        rebuild: buildAll,

        setFactionVisible,

        setAllVisible,

        factions: FACTIONS,

        layers: territoryLayers

    };

})();


// =============================================
// INITIALIZE AFTER MAP CREATION
// =============================================

GenesisTerritories.initialize();


// =============================================
// GLOBAL TOGGLE FUNCTIONS
// =============================================

function setAllTerritoriesVisible(visible) {

    GenesisTerritories.setAllVisible(visible);

}

function setFactionTerritoryVisible(id, visible) {

    GenesisTerritories.setFactionVisible(id, visible);

}
