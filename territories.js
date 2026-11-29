
/* ============================================================
   GENESIS GALACTIC MAP
   ORGANIC FACTION TERRITORIES
   ------------------------------------------------------------
   Four factions:
   - Fel Empire
   - Galactic Alliance
   - New Jedi Order
   - One Sith

   RULES:
   1. Only faction-affiliated systems generate territory.
   2. Neutral POI coordinates are protected by the original
      neutral-distance limit.
   3. Rival faction borders can meet at their halfway boundary.
   4. Same-faction regions are merged into shared blobs wherever
      their generated polygons overlap.
   5. Territory respects the galaxy map boundaries.
   6. The legend uses fixed faction names and colors.

   INTEGRATION:
   const territoryLayer = initializeTerritories(map, systems);

   REQUIREMENT:
   Load Turf.js before this file.

   Add territoryLayer to your existing overlayLayers object.
   ============================================================ */


/* ============================================================
   1. CONFIGURATION
   ============================================================ */

const TERRITORY_CONFIG = {

    mapWidth: 6000,
    mapHeight: 3375,

    // Maximum territory reach in map pixels.
    influenceRadius: 480,

    // Desired neutral-world clearance.
    neutralBuffer: 100,

    // Number of regular outline points.
    vertexCount: 96,

    // Amount of organic variation.
    irregularity: 0.09,

    // Normal territory size relative to available space.
    territoryScale: 0.91,

    // Appearance.
    fillOpacity: 0.15,
    borderOpacity: 0.9,
    borderWeight: 2,

    // Fixed faction names and colors.
    factions: [
        {
            name: "Fel Empire",
            color: "#888888"
        },
        {
            name: "Galactic Alliance",
            color: "#4488CC"
        },
        {
            name: "Mandalorian Clans",
            color: "#A8C99A"
        },
        {
            name: "New Jedi Order",
            color: "#D4AC45"
        },
        {
            name: "One Sith",
            color: "#A83232"
        }
    ]
};


/* ============================================================
   2. GENERAL HELPERS
   ============================================================ */

function territoryIsValidSystem(system) {

    return (
        system &&
        Number.isFinite(Number(system.x)) &&
        Number.isFinite(Number(system.y))
    );
}


function territoryGetFaction(system) {

    if (!system || !system.affiliation) {
        return null;
    }

    const affiliation = String(system.affiliation).trim();

    return affiliation.length ? affiliation : null;
}


function territoryGetFactionConfig(factionName) {

    if (!factionName) {
        return null;
    }

    return TERRITORY_CONFIG.factions.find(faction =>
        faction.name.toLowerCase() === factionName.toLowerCase()
    ) || null;
}


function territoryDistance(x1, y1, x2, y2) {

    const dx = x2 - x1;
    const dy = y2 - y1;

    return Math.sqrt(dx * dx + dy * dy);
}


function territoryGetSeed(system) {

    const source =
        String(system.name || "") +
        "|" + system.x +
        "|" + system.y;

    let hash = 0;

    for (let i = 0; i < source.length; i++) {

        hash = ((hash << 5) - hash) + source.charCodeAt(i);
        hash |= 0;
    }

    return Math.abs(hash);
}


function territoryNormalizeAngle(angle) {

    const fullCircle = Math.PI * 2;

    return (
        (angle % fullCircle) + fullCircle
    ) % fullCircle;
}


/* ============================================================
   3. MAP EDGE LIMIT
   ============================================================ */

// Calculates the maximum distance a territory can extend
// along a particular direction before reaching the map edge.

function territoryGetMapLimit(x, y, dx, dy) {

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


/* ============================================================
   4. NEUTRAL WORLD PROTECTION
   ============================================================ */

// Finds the nearest neutral POI to the affiliated system.
//
// The territory is kept inside a safe radius smaller than
// the distance to the nearest neutral POI.

function territoryGetNeutralLimit(origin, neutralSystems) {

    let nearestDistance = Infinity;

    for (const neutral of neutralSystems) {

        const distance = territoryDistance(
            Number(origin.x),
            Number(origin.y),
            Number(neutral.x),
            Number(neutral.y)
        );

        nearestDistance = Math.min(
            nearestDistance,
            distance
        );
    }

    if (!Number.isFinite(nearestDistance)) {
        return TERRITORY_CONFIG.influenceRadius;
    }

    const clearance = Math.min(
        TERRITORY_CONFIG.neutralBuffer,
        nearestDistance * 0.12
    );

    return Math.max(
        0,
        nearestDistance - clearance
    );
}


/* ============================================================
   5. RIVAL FACTION BORDER LIMIT
   ============================================================ */

// Calculates the distance to the halfway boundary between
// the origin system and a rival faction system.
//
// This allows rival faction borders to meet instead of
// forcing an arbitrary empty gap between them.

function territoryGetRivalLimit(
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

    if (projection <= 0) {
        return Infinity;
    }

    return distanceSquared / (2 * projection);
}


/* ============================================================
   6. TERRITORY ANGLES
   ============================================================ */

// Creates evenly spaced angles and adds exact angles pointing
// toward rival faction systems.

function territoryGetAngles(origin, rivalSystems) {

    const angles = [];

    for (
        let i = 0;
        i < TERRITORY_CONFIG.vertexCount;
        i++
    ) {

        angles.push(
            (Math.PI * 2 * i) /
            TERRITORY_CONFIG.vertexCount
        );
    }

    for (const rival of rivalSystems) {

        const dx = Number(rival.x) - Number(origin.x);
        const dy = Number(rival.y) - Number(origin.y);

        if (dx === 0 && dy === 0) {
            continue;
        }

        angles.push(
            territoryNormalizeAngle(
                Math.atan2(dy, dx)
            )
        );
    }

    angles.sort((a, b) => a - b);

    const uniqueAngles = [];

    for (const angle of angles) {

        if (
            uniqueAngles.length === 0 ||
            Math.abs(
                angle - uniqueAngles[uniqueAngles.length - 1]
            ) > 0.000001
        ) {
            uniqueAngles.push(angle);
        }
    }

    return uniqueAngles;
}


/* ============================================================
   7. ORGANIC TERRITORY GENERATION
   ============================================================ */

function generateOrganicTerritory(origin, allSystems) {

    const originX = Number(origin.x);
    const originY = Number(origin.y);

    const factionName = territoryGetFaction(origin);

    if (!factionName) {
        return null;
    }

    const neutralSystems = allSystems.filter(system => {

        return (
            territoryIsValidSystem(system) &&
            !territoryGetFaction(system) &&
            system !== origin
        );
    });

    const rivalSystems = allSystems.filter(system => {

        if (!territoryIsValidSystem(system) || system === origin) {
            return false;
        }

        const otherFaction = territoryGetFaction(system);

        return (
            otherFaction &&
            otherFaction.toLowerCase() !== factionName.toLowerCase()
        );
    });


    // Establish the maximum safe territory radius.

    const neutralLimit = territoryGetNeutralLimit(
        origin,
        neutralSystems
    );


    // Generate regular and rival-facing angles.

    const angles = territoryGetAngles(
        origin,
        rivalSystems
    );


    const seed = territoryGetSeed(origin);

    const vertices = [];


    for (const angle of angles) {

        const directionX = Math.cos(angle);
        const directionY = Math.sin(angle);


        // Begin with the maximum configured reach.

        let maximumDistance =
            TERRITORY_CONFIG.influenceRadius;


        // Neutral protection applies in every direction.

        maximumDistance = Math.min(
            maximumDistance,
            neutralLimit
        );


        // Respect the map boundaries.

        maximumDistance = Math.min(
            maximumDistance,
            territoryGetMapLimit(
                originX,
                originY,
                directionX,
                directionY
            )
        );


        // Respect every rival faction's halfway boundary.

        let nearestRivalLimit = Infinity;
        let nearestRivalAlignment = -1;

        for (const rival of rivalSystems) {

            const rivalLimit = territoryGetRivalLimit(
                origin,
                rival,
                directionX,
                directionY
            );

            maximumDistance = Math.min(
                maximumDistance,
                rivalLimit
            );


            // Track how directly this angle faces a rival.

            const dx = Number(rival.x) - originX;
            const dy = Number(rival.y) - originY;

            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance > 0) {

                const alignment =
                    (directionX * dx + directionY * dy) /
                    distance;

                if (
                    alignment > nearestRivalAlignment &&
                    alignment > 0
                ) {

                    nearestRivalAlignment = alignment;
                    nearestRivalLimit = rivalLimit;
                }
            }
        }


        // Create deterministic organic variation.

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
            waveOne * 0.50 +
            waveTwo * 0.30 +
            waveThree * 0.20;


        let organicScale =
            TERRITORY_CONFIG.territoryScale +
            variation * TERRITORY_CONFIG.irregularity;


        // Keep the organic variation within a controlled range.

        organicScale = Math.max(
            0.78,
            Math.min(1, organicScale)
        );


        // When a vertex points directly toward a rival system,
        // extend it to the actual midpoint border.

        if (nearestRivalAlignment > 0.999999) {
            organicScale = 1;
        }


        const radius = Math.max(
            0,
            maximumDistance * organicScale
        );


        const pointX =
            originX + directionX * radius;

        const pointY =
            originY + directionY * radius;


        // Leaflet CRS.Simple coordinates are [y, x].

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


/* ============================================================
   8. FACTION POLYGON MERGING
   ============================================================ */

// Converts a generated Leaflet polygon into a Turf polygon.
//
// Leaflet uses [latitude, longitude].
// GeoJSON/Turf uses [longitude, latitude].
//
// This conversion is essential because the map uses CRS.Simple.

function territoryToTurfPolygon(leafletCoordinates) {

    const ring = leafletCoordinates.map(point => [
        Number(point[1]),
        Number(point[0])
    ]);

    // GeoJSON polygon rings must be closed.

    const firstPoint = ring[0];

    ring.push([
        firstPoint[0],
        firstPoint[1]
    ]);

    return turf.polygon([ring]);
}


// Combines all overlapping territory polygons belonging
// to the same faction into one Polygon or MultiPolygon.
//
// Separate regions remain separate if they do not touch.
// No artificial bridges are drawn between distant systems.

function territoryMergeFactionPolygons(features) {

    if (!features.length) {
        return null;
    }

    if (features.length === 1) {
        return features[0];
    }

    try {

        const collection = turf.featureCollection(features);

        return turf.union(collection);

    } catch (error) {

        console.error(
            "[Genesis Territories] Turf polygon union failed:",
            error
        );

        // Fallback: preserve the original polygons instead
        // of making the entire faction disappear.

        return turf.featureCollection(features);
    }
}

/* ============================================================
   9. FIXED FACTION LEGEND
   ============================================================ */


function createTerritoryLegend(map) {

    const legend = L.control({
        position: "bottomright"
    });


    legend.onAdd = function () {

        const div = L.DomUtil.create(
            "div",
            "genesis-territory-legend"
        );


        // Keep the legend above the coordinate HUD.

        div.style.marginBottom = "105px";

        div.style.background = "rgba(8, 15, 24, 0.95)";
        div.style.border = "1px solid rgba(142, 187, 216, 0.55)";
        div.style.borderRadius = "4px";
        div.style.padding = "10px 12px";
        div.style.minWidth = "165px";
        div.style.color = "#d5e6f2";
        div.style.fontFamily = "Arial, sans-serif";
        div.style.fontSize = "12px";
        div.style.boxShadow = "0 2px 8px rgba(0,0,0,0.4)";


        let html = `
            <div style="
                display: flex;
                justify-content: center;
                margin: -2px -4px 10px -4px;
            ">
                <div style="
                    width: 100%;
                    box-sizing: border-box;
                    text-align: center;
                    background: linear-gradient(
                        90deg,
                        #8ebbd8,
                        #b9d9ec,
                        #a5cde5
                    );
                    color: #172029;
                    clip-path: polygon(
                        7% 0,
                        93% 0,
                        100% 100%,
                        0 100%
                    );
                    padding: 7px 12px 8px;
                ">
                    <div style="
                        font-family: 'Russo One', sans-serif;
                        font-size: 15px;
                        letter-spacing: 0.5px;
                        text-transform: uppercase;
                        line-height: 1.2;
                    ">
                        Faction Territory
                    </div>

                    <div style="
                        font-family: 'Aurebesh', sans-serif;
                        font-size: 9px;
                        letter-spacing: 1px;
                        margin-top: 3px;
                        opacity: 0.8;
                    ">
                        Faction Territory
                    </div>
                </div>
            </div>
        `;


        // Always show exactly the four intended factions.

        TERRITORY_CONFIG.factions.forEach(faction => {

            html += `
                <div style="
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    margin: 6px 0;
                ">

                    <span style="
                        display: inline-block;
                        width: 19px;
                        height: 10px;
                        flex-shrink: 0;
                        background: ${faction.color};
                        border: 1px solid ${faction.color};
                        opacity: 0.85;
                    "></span>

                    <span>${faction.name}</span>

                </div>
            `;
        });


        div.innerHTML = html;

        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);

        return div;
    };


    return legend;
}

/* ============================================================
   10. MAIN INITIALIZATION
   ============================================================ */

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


    // Turf is required for merging faction polygons.

    if (
        typeof turf === "undefined" ||
        typeof turf.union !== "function"
    ) {

        console.error(
            "[Genesis Territories] Turf.js is missing. " +
            "Load Turf.js before territories.js."
        );

        return L.layerGroup();
    }


    const territoryLayer = L.layerGroup();


    // Only systems with valid coordinates and a faction
    // affiliation are allowed to generate territory.

    const affiliatedSystems = systems.filter(system => {

        return (
            territoryIsValidSystem(system) &&
            territoryGetFaction(system)
        );
    });


    if (affiliatedSystems.length === 0) {

        console.warn(
            "[Genesis Territories] No affiliated systems found."
        );

        return territoryLayer;
    }


    // Prepare a separate polygon collection for each faction.

    const factionPolygons = {};

    TERRITORY_CONFIG.factions.forEach(faction => {

        factionPolygons[faction.name] = [];
    });


    // Generate the original organic region around every
    // affiliated system, then store it for faction merging.

    affiliatedSystems.forEach(system => {

        const factionName = territoryGetFaction(system);

        const factionConfig = territoryGetFactionConfig(
            factionName
        );


        // Ignore affiliations not in the fixed configuration.

        if (!factionConfig) {

            console.warn(
                "[Genesis Territories] Unknown faction affiliation:",
                factionName,
                "on",
                system.name
            );

            return;
        }


        const coordinates = generateOrganicTerritory(
            system,
            systems
        );


        if (!coordinates) {

            console.warn(
                "[Genesis Territories] Could not generate territory for:",
                system.name
            );

            return;
        }


        const turfPolygon = territoryToTurfPolygon(
            coordinates
        );

        factionPolygons[factionConfig.name].push(
            turfPolygon
        );


        console.log(
            "[Genesis Territories] Generated region:",
            factionName,
            "|",
            system.name
        );

    });


    /* ========================================================
       MERGE AND DRAW EACH FACTION
       ======================================================== */

    TERRITORY_CONFIG.factions.forEach(faction => {

        const features = factionPolygons[faction.name];

        if (!features || features.length === 0) {
            return;
        }


        // Merge overlapping regions into a shared faction shape.

        const mergedGeometry =
            territoryMergeFactionPolygons(features);


        if (!mergedGeometry) {

            console.warn(
                "[Genesis Territories] Could not merge faction:",
                faction.name
            );

            return;
        }


        // Draw the merged GeoJSON geometry.
        // GeoJSON coordinates are automatically converted
        // by Leaflet into the map's [y, x] coordinate order.

        const factionLayer = L.geoJSON(
            mergedGeometry,
            {
                style: {
                    color: faction.color,
                    fillColor: faction.color,

                    weight: TERRITORY_CONFIG.borderWeight,
                    opacity: TERRITORY_CONFIG.borderOpacity,
                    fillOpacity: TERRITORY_CONFIG.fillOpacity,

                    lineJoin: "round",
                    smoothFactor: 1
                },

                interactive: false
            }
        );


        factionLayer.addTo(territoryLayer);


        console.log(
            "[Genesis Territories] Merged faction:",
            faction.name,
            "|",
            features.length,
            "original regions"
        );

    });


    /* ========================================================
       11. LEGEND VISIBILITY
       ======================================================== */

    const legend = createTerritoryLegend(map);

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
        "[Genesis Territories] Initialized.",
        territoryLayer.getLayers().length,
        "faction territory layers generated."
    );


    return territoryLayer;
}


/* ============================================================
   END OF TERRITORIES.JS
   ============================================================ */
