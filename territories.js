
/* =========================================================
   GENESIS - FACTION TERRITORIES
   Simple Leaflet implementation - no SVG patterns
========================================================= */

const GenesisTerritories = (() => {

    const CONFIG = {
        radius: 260,
        points: 32,
        irregularity: 0.20,
        borderWeight: 2,
        fillOpacity: 0.10,
        glowWeight: 8,
        glowOpacity: 0.12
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

    // Consistent irregular shapes
    function seededRandom(seed) {
        let value = seed;

        return function () {
            value = (value * 9301 + 49297) % 233280;
            return value / 233280;
        };
    }

    function getSeed(name) {
        return name.split("").reduce(
            (sum, char) => sum + char.charCodeAt(0),
            0
        );
    }

    // Generate an irregular boundary around a system
    function generateBoundary(system, factionName) {
        const random = seededRandom(
            getSeed(factionName + system.name)
        );

        const coordinates = [];

        for (let i = 0; i < CONFIG.points; i++) {
            const angle = (Math.PI * 2 * i) / CONFIG.points;

            const variation =
                1 + (random() * 2 - 1) * CONFIG.irregularity;

            const radius = CONFIG.radius * variation;

            const x = system.x + Math.cos(angle) * radius;
            const y = system.y + Math.sin(angle) * radius;

            coordinates.push([y, x]);
        }

        return coordinates;
    }

    // Build a territory layer for one faction
    function buildFactionTerritory(factionName, factionSystems) {
        const faction = FACTIONS[factionName];

        if (!factionSystems.length) {
            console.log(
                "[Genesis Territories] No systems for " + factionName
            );
            return;
        }

        const group = L.layerGroup();

        factionSystems.forEach(system => {
            if (
                typeof system.x !== "number" ||
                typeof system.y !== "number"
            ) {
                console.warn(
                    "[Genesis Territories] Invalid coordinates:",
                    system.name
                );
                return;
            }

            const boundary = generateBoundary(system, factionName);

            // Subtle outer glow
            L.polygon(boundary, {
                color: faction.color,
                weight: CONFIG.glowWeight,
                opacity: CONFIG.glowOpacity,
                fill: false,
                interactive: false
            }).addTo(group);

            // Main territory
            L.polygon(boundary, {
                color: faction.color,
                weight: CONFIG.borderWeight,
                opacity: 0.95,
                fillColor: faction.color,
                fillOpacity: CONFIG.fillOpacity,
                interactive: false
            }).addTo(group);
        });

        layers[faction.id] = group;

        // Add directly to the actual Leaflet map
        map.addLayer(group);

        console.log(
            "[Genesis Territories] Added " +
            factionSystems.length +
            " systems for " +
            factionName
        );
    }

    // Read affiliations from database.js
    function buildAll() {
        const grouped = {};

        Object.keys(FACTIONS).forEach(factionName => {
            grouped[factionName] = [];
        });

        systems.forEach(system => {
            if (!system.affiliation) return;

            const affiliation = system.affiliation.trim();

            if (grouped[affiliation]) {
                grouped[affiliation].push(system);
            }
        });

        Object.keys(FACTIONS).forEach(factionName => {
            buildFactionTerritory(
                factionName,
                grouped[factionName]
            );
        });

        console.log(
            "[Genesis Territories] Faction totals:",
            Object.fromEntries(
                Object.entries(grouped).map(([name, entries]) => [
                    name,
                    entries.length
                ])
            )
        );
    }

    // Toggle all faction territories
    function setAllVisible(visible) {
        Object.values(layers).forEach(layer => {
            if (visible) {
                map.addLayer(layer);
            } else {
                map.removeLayer(layer);
            }
        });
    }

    // Toggle one faction
    function setFactionVisible(id, visible) {
        const layer = layers[id];

        if (!layer) return;

        if (visible) {
            map.addLayer(layer);
        } else {
            map.removeLayer(layer);
        }
    }

    function getVisibility() {
        const visibility = {};

        Object.entries(layers).forEach(([id, layer]) => {
            visibility[id] = map.hasLayer(layer);
        });

        return visibility;
    }

    function initialize() {
        if (initialized) return;

         if (typeof L === "undefined" || !map || typeof map.addLayer !== "function") {
             console.error(
                 "[Genesis Territories] Leaflet map unavailable."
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

// Global functions for overlay controls
function setAllTerritoriesVisible(visible) {
    GenesisTerritories.setAllVisible(visible);
}

function setFactionTerritoryVisible(id, visible) {
    GenesisTerritories.setFactionVisible(id, visible);
}

// Start
GenesisTerritories.initialize();
