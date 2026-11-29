
/* ============================================================
   GENESIS GALACTIC MAP - ORGANIC FACTION TERRITORIES
   ------------------------------------------------------------
   Generates irregular territory regions around faction-affiliated
   systems only.

   RULES:
   1. Neutral systems are protected by an exclusion buffer.
   2. Rival faction territories are constrained by the halfway
      boundary between their affiliated systems.
   3. Each affiliated system generates its own organic region.
   4. No territory is generated around unaffiliated systems.
   5. Territories automatically respect the map boundaries.

   INTEGRATION:
   const territoryLayer = initializeTerritories(map, systems);

   Add territoryLayer to your existing overlayLayers object.
   ============================================================ */


/* =========================
   TERRITORY CONFIGURATION
   ========================= */

const TERRITORY_CONFIG = {

    mapWidth: 6000,
    mapHeight: 3375,

    // Maximum possible territory reach, in map pixels.
    influenceRadius: 480,

    // Minimum distance maintained from neutral POI centers.
    // Increase this to give neutral worlds more breathing room.
    neutralBuffer: 120,

    // Number of points used to construct each organic border.
    // More points produce smoother shapes.
    vertexCount: 64,

    // Controls how much the territory outline varies.
    // Higher values produce more irregular borders.
    irregularity: 0.14,

    // Base size of each territory relative to its available space.
    // Values closer to 1 create larger territories.
    territoryScale: 0.92,

    fillOpacity: 0.15,
    borderOpacity: 0.9,
    borderWeight: 2,

    // Colors used by the faction territories.
    colors: {
        "Fel Empire": "#888888",
        "Galactic Alliance": "#4488CC",
        "New Jedi Order": "#D4AC45",
        "One Sith": "#A83232"
    },

    fallbackColor: "#8b8b8b"
};


/* =========================
   FACTION HELPERS
   ========================= */

function getTerritoryFactionName(system) {

    if (!system || !system.affiliation) {
        return null;
    }

    const affiliation = String(system.affiliation).trim();

    return affiliation.length ? affiliation : null;
}


function getTerritoryColor(factionName) {

    if (!factionName) {
        return TERRITORY_CONFIG.fallbackColor;
    }

    const matchingFaction = Object.keys(
        TERRITORY_CONFIG.colors
    ).find(name =>
        name.toLowerCase() === factionName.toLowerCase()
    );

    return matchingFaction
        ? TERRITORY_CONFIG.colors[matchingFaction]
        : TERRITORY_CONFIG.fallbackColor;
}


function isValidTerritorySystem(system) {

    return (
        system &&
        Number.isFinite(Number(system.x)) &&
        Number.isFinite(Number(system.y))
    );
}


/* =========================
   DETERMINISTIC SHAPE SEED
   ========================= */

// Gives each system a consistent shape between page loads.

function getTerritorySeed(system) {

    const source = String(
        system.name || ""
    ) + "|" + system.x + "|" + system.y;

    let hash = 0;

    for (let i = 0; i < source.length; i++) {

        hash = (
            (hash << 5) - hash
        ) + source.charCodeAt(i);

        hash |= 0;
    }

    return Math.abs(hash);
}


/* =========================
   DISTANCE HELPERS
   ========================= */

function territoryDistance(x1, y1, x2, y2) {

    const dx = x2 - x1;
    const dy = y2 - y1;

    return Math.sqrt(dx * dx + dy * dy);
}


/* =========================
   MAP EDGE LIMIT
   ========================= */

// Determines how far a territory can extend in a particular
// direction before reaching the edge of the galaxy map.

function getMapEdgeLimit(x, y, dx, dy) {

    let limit = Infinity;

    if (dx > 0) {
        limit = Math.min(
            limit,
            (TERRITORY_CONFIG.mapWidth - x) / dx
        );
    }

    if (dx < 0) {
        limit = Math.min(
            limit,
            (0 - x) / dx
        );
    }

    if (dy > 0) {
        limit = Math.min(
            limit,
            (TERRITORY_CONFIG.mapHeight - y) / dy
        );
    }

    if (dy < 0) {
        limit = Math.min(
            limit,
            (0 - y) / dy
        );
    }

    return Math.max(0, limit);
}


/* =========================
   RIVAL FACTION BORDER LIMIT
   ========================= */

// Finds the distance along a direction before crossing the
// halfway boundary between this system and a rival system.
//
// This allows rival territories to approach one another and
// share a border without one swallowing the other's system.

function getRivalBorderLimit(
    origin,
    rival,
    directionX,
    directionY
) {

    const dx = Number(rival.x) - Number(origin.x);
    const dy = Number(rival.y) - Number(origin.y);

    const distanceSquared = dx * dx + dy * dy;

    if (distanceSquared === 0) {
        return 0;
    }

    const projection =
        directionX * dx +
        directionY * dy;

    // If the rival is behind this direction, it does not
    // constrain the territory along this ray.
    if (projection <= 0) {
        return Infinity;
    }

    return distanceSquared / (2 * projection);
}


/* =========================
   NEUTRAL SYSTEM EXCLUSION
   ========================= */

// Finds the first point along a direction where the territory
// would enter the exclusion buffer around a neutral system.
//
// The generated border always stays outside that buffer.

function getNeutralExclusionLimit(
    origin,
    neutral,
    directionX,
    directionY
) {

    const dx = Number(neutral.x) - Number(origin.x);
    const dy = Number(neutral.y) - Number(origin.y);

    const distanceSquared = dx * dx + dy * dy;

    const buffer = TERRITORY_CONFIG.neutralBuffer;
    const bufferSquared = buffer * buffer;

    // If the neutral exclusion zone already contains the
    // affiliated system, no safe territory can be generated.
    if (distanceSquared <= bufferSquared) {
        return 0;
    }

    const projection =
        directionX * dx +
        directionY * dy;

    // Neutral system is behind this direction.
    if (projection <= 0) {
        return Infinity;
    }

    const perpendicularSquared =
        distanceSquared -
        projection * projection;

    // The ray does not intersect the neutral exclusion circle.
    if (perpendicularSquared >= bufferSquared) {
        return Infinity;
    }

    const intersectionDistance =
        projection -
        Math.sqrt(
            bufferSquared - perpendicularSquared
        );

    return Math.max(0, intersectionDistance);
}


/* =========================
   ORGANIC TERRITORY SHAPE
   ========================= */

function generateOrganicTerritory(
    origin,
    factionSystems,
    allSystems
) {

    const vertices = [];

    const originX = Number(origin.x);
    const originY = Number(origin.y);

    const seed = getTerritorySeed(origin);

    const factionName = getTerritoryFactionName(origin);

    const neutralSystems = allSystems.filter(system => {

        if (!isValidTerritorySystem(system)) {
            return false;
        }

        return !getTerritoryFactionName(system);
    });

    const rivalSystems = allSystems.filter(system => {

        if (!isValidTerritorySystem(system)) {
            return false;
        }

        const otherFaction = getTerritoryFactionName(system);

        return (
            otherFaction &&
            otherFaction.toLowerCase() !== factionName.toLowerCase()
        );
    });


    // If a neutral exclusion zone overlaps the affiliated
    // system itself, a safe territory cannot be generated.

    for (const neutral of neutralSystems) {

        const distance = territoryDistance(
            originX,
            originY,
            Number(neutral.x),
            Number(neutral.y)
        );

        if (distance <= TERRITORY_CONFIG.neutralBuffer) {

            console.warn(
                "[Genesis Territories] Territory skipped:",
                origin.name,
                "is too close to neutral system:",
                neutral.name
            );

            return null;
        }
    }


    // Generate the territory border one angular segment at a time.

    for (
        let i = 0;
        i < TERRITORY_CONFIG.vertexCount;
        i++
    ) {

        const angle =
            (Math.PI * 2 * i) /
            TERRITORY_CONFIG.vertexCount;

        const directionX = Math.cos(angle);
        const directionY = Math.sin(angle);


        // Start with the configured maximum territory reach.

        let maximumDistance =
            TERRITORY_CONFIG.influenceRadius;


        // Respect the galaxy map boundaries.

        maximumDistance = Math.min(
            maximumDistance,
            getMapEdgeLimit(
                originX,
                originY,
                directionX,
                directionY
            )
        );


        // Respect neutral system exclusion zones.

        for (const neutral of neutralSystems) {

            const neutralLimit = getNeutralExclusionLimit(
                origin,
                neutral,
                directionX,
                directionY
            );

            maximumDistance = Math.min(
                maximumDistance,
                neutralLimit
            );
        }


        // Respect rival faction borders.
        // These limits are calculated using the halfway point
        // between affiliated systems.

        for (const rival of rivalSystems) {

            const rivalLimit = getRivalBorderLimit(
                origin,
                rival,
                directionX,
                directionY
            );

            maximumDistance = Math.min(
                maximumDistance,
                rivalLimit
            );
        }


        // Deterministic organic variation.
        // The variation never exceeds the safe maximum distance.

        const waveOne = Math.sin(
            angle * 3 + seed * 0.013
        );

        const waveTwo = Math.cos(
            angle * 5 + seed * 0.021
        );

        const waveThree = Math.sin(
            angle * 7 + seed * 0.008
        );

        const variation =
            (waveOne * 0.55) +
            (waveTwo * 0.30) +
            (waveThree * 0.15);

        const organicScale =
            TERRITORY_CONFIG.territoryScale +
            variation * TERRITORY_CONFIG.irregularity;

        const finalScale = Math.max(
            0.1,
            Math.min(1, organicScale)
        );

        const radius =
            maximumDistance * finalScale;


        const pointX =
            originX + directionX * radius;

        const pointY =
            originY + directionY * radius;


        // Leaflet CRS.Simple uses [y, x].

        vertices.push([
            pointY,
            pointX
        ]);
    }


    if (vertices.length < 3) {
        return null;
    }

    return vertices;
}


/* =========================
   TERRITORY LAYER BUILDER
   ========================= */

function initializeTerritories(map, systems) {

    if (
        typeof L === "undefined" ||
        !map ||
        typeof map.addLayer !== "function"
    ) {

        console.error(
            "[Genesis Territories] Leaflet map unavailable."
        );

        return L ? L.layerGroup() : null;
    }


    if (!Array.isArray(systems)) {

        console.error(
            "[Genesis Territories] Systems database is invalid."
        );

        return L.layerGroup();
    }


    const territoryLayer = L.layerGroup();


    // Keep only valid, faction-affiliated systems.

    const affiliatedSystems = systems.filter(system => {

        return (
            isValidTerritorySystem(system) &&
            getTerritoryFactionName(system)
        );
    });


    if (affiliatedSystems.length === 0) {

        console.warn(
            "[Genesis Territories] No faction-affiliated systems found."
        );

        return territoryLayer;
    }


    // Generate one organic territory around each affiliated POI.
    // Multiple systems belonging to the same faction each receive
    // their own region.

    affiliatedSystems.forEach(system => {

        const factionName = getTerritoryFactionName(system);

        const factionSystems = affiliatedSystems.filter(other => {

            const otherFaction = getTerritoryFactionName(other);

            return (
                otherFaction &&
                otherFaction.toLowerCase() === factionName.toLowerCase()
            );
        });


        const territoryCoordinates = generateOrganicTerritory(
            system,
            factionSystems,
            systems
        );


        if (!territoryCoordinates) {
            return;
        }


        const factionColor = getTerritoryColor(factionName);


        const territoryPolygon = L.polygon(
            territoryCoordinates,
            {
                color: factionColor,
                fillColor: factionColor,

                weight: TERRITORY_CONFIG.borderWeight,
                opacity: TERRITORY_CONFIG.borderOpacity,
                fillOpacity: TERRITORY_CONFIG.fillOpacity,

                lineJoin: "round",
                smoothFactor: 1.2,

                interactive: false
            }
        );


        territoryPolygon.addTo(territoryLayer);

    });


    /* =========================
       TERRITORY LEGEND
       ========================= */

    const legend = L.control({
        position: "bottomright"
    });


    legend.onAdd = function () {

        const div = L.DomUtil.create(
            "div",
            "genesis-territory-legend"
        );

        const factionNames = [
            ...new Set(
                affiliatedSystems.map(system =>
                    getTerritoryFactionName(system)
                )
            )
        ];


        let html = `
            <div style="
                background: rgba(8, 15, 24, 0.94);
                border: 1px solid rgba(142, 187, 216, 0.55);
                border-radius: 4px;
                padding: 10px 12px;
                min-width: 150px;
                color: #d5e6f2;
                font-family: Arial, sans-serif;
                font-size: 12px;
                box-shadow: 0 2px 8px rgba(0,0,0,0.4);
            ">

                <div style="
                    font-weight: bold;
                    letter-spacing: 1px;
                    text-transform: uppercase;
                    font-size: 11px;
                    color: #a5cde5;
                    border-bottom: 1px solid rgba(142,187,216,0.3);
                    padding-bottom: 6px;
                    margin-bottom: 7px;
                ">
                    Faction Territory
                </div>
        `;


        factionNames.forEach(factionName => {

            const color = getTerritoryColor(factionName);

            html += `
                <div style="
                    display: flex;
                    align-items: center;
                    margin: 5px 0;
                    gap: 8px;
                ">

                    <span style="
                        display: inline-block;
                        width: 17px;
                        height: 10px;
                        background: ${color};
                        opacity: 0.8;
                        border: 1px solid ${color};
                    "></span>

                    <span>${factionName}</span>

                </div>
            `;
        });


        html += `</div>`;

        div.innerHTML = html;

        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);

        return div;
    };


    // Only show the legend when the territory overlay is enabled.

    let legendVisible = false;

    territoryLayer.on("add", function () {

        if (!legendVisible) {

            legend.addTo(map);
            legendVisible = true;
        }
    });


    territoryLayer.on("remove", function () {

        if (legendVisible) {

            map.removeControl(legend);
            legendVisible = false;
        }
    });


    console.log(
        "[Genesis Territories] Generated",
        territoryLayer.getLayers().length,
        "organic faction territories."
    );


    return territoryLayer;
}


/* =========================
   END OF TERRITORIES.JS
   ========================= */
