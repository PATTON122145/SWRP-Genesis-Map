
/* ============================================================
   GENESIS GALACTIC MAP
   ORGANIC, CONNECTED FACTION TERRITORIES
   ------------------------------------------------------------
   FEATURES:
   - Smooth organic territory boundaries.
   - Multiple affiliated systems contribute to one faction region.
   - Connected same-faction regions automatically merge.
   - Disconnected same-faction regions remain separate.
   - Rival faction borders meet naturally.
   - Neutral POIs are protected by exclusion zones.
   - Territory holes are preserved around excluded areas.
   - Fixed faction legend with existing colors.

   INTEGRATION:
   const territoryLayer = initializeTerritories(map, systems);

   Add territoryLayer to your existing overlayLayers object.
   ============================================================ */


/* ============================================================
   1. CONFIGURATION
   ============================================================ */

const TERRITORY_CONFIG = {

    mapWidth: 6000,
    mapHeight: 3375,

    // Maximum distance a faction can expand from its systems.
    influenceRadius: 480,

    // Minimum desired clearance around neutral POIs.
    neutralBuffer: 100,

    // Grid resolution.
    // 25 divides both map dimensions evenly.
    cellSize: 25,

    // Number of smoothing passes.
    // Two passes produce organic curves without excessive shrinkage.
    smoothingPasses: 2,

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


function territoryCellKey(x, y) {

    return x + "," + y;
}


function territoryVertexKey(x, y) {

    return x + "," + y;
}


/* ============================================================
   3. SYSTEM COLLECTIONS
   ============================================================ */

function territoryCollectSystems(systems) {

    const factionSystems = {};

    TERRITORY_CONFIG.factions.forEach(faction => {
        factionSystems[faction.name] = [];
    });

    const neutralSystems = [];

    systems.forEach(system => {

        if (!territoryIsValidSystem(system)) {
            return;
        }

        const affiliation = territoryGetFaction(system);

        if (!affiliation) {

            neutralSystems.push(system);
            return;
        }

        const faction = territoryGetFactionConfig(affiliation);

        if (!faction) {

            console.warn(
                "[Genesis Territories] Unknown affiliation:",
                affiliation,
                "|",
                system.name
            );

            return;
        }

        factionSystems[faction.name].push(system);
    });

    return {
        factionSystems,
        neutralSystems
    };
}


/* ============================================================
   4. NEAREST SYSTEM CALCULATIONS
   ============================================================ */

// Determines which faction owns a point on the map.
//
// Every affiliated system contributes to its faction.
// The nearest faction system determines ownership.
//
// This naturally allows multiple affiliated systems belonging
// to the same faction to form one connected territory.

function territoryFindNearestFaction(x, y, factionSystems) {

    let nearestFaction = null;
    let nearestDistance = Infinity;

    TERRITORY_CONFIG.factions.forEach(faction => {

        const systems = factionSystems[faction.name] || [];

        systems.forEach(system => {

            const distance = territoryDistance(
                x,
                y,
                Number(system.x),
                Number(system.y)
            );

            if (distance < nearestDistance) {

                nearestDistance = distance;
                nearestFaction = faction.name;
            }
        });
    });

    return {
        faction: nearestFaction,
        distance: nearestDistance
    };
}


// Finds the distance to the nearest neutral POI.

function territoryFindNearestNeutral(x, y, neutralSystems) {

    let nearestDistance = Infinity;

    neutralSystems.forEach(system => {

        const distance = territoryDistance(
            x,
            y,
            Number(system.x),
            Number(system.y)
        );

        nearestDistance = Math.min(
            nearestDistance,
            distance
        );
    });

    return nearestDistance;
}


/* ============================================================
   5. GRID TERRITORY GENERATION
   ============================================================ */

// Builds a shared ownership grid for the entire galaxy.
//
// Each grid cell belongs to:
// - One faction,
// - Or no faction.
//
// Cells are excluded when they are:
// - Beyond the influence radius,
// - Inside a neutral exclusion zone,
// - Outside the map.
//
// Because ownership is calculated globally, same-faction
// regions naturally join when they touch.

function territoryBuildGrid(
    factionSystems,
    neutralSystems
) {

    const cellSize = TERRITORY_CONFIG.cellSize;

    const columns = Math.ceil(
        TERRITORY_CONFIG.mapWidth / cellSize
    );

    const rows = Math.ceil(
        TERRITORY_CONFIG.mapHeight / cellSize
    );

    const territoryGrid = new Map();

    // Extra clearance accounts for grid resolution and smoothing.
    const protectedNeutralRadius =
        TERRITORY_CONFIG.neutralBuffer +
        cellSize * 2;


    for (let row = 0; row < rows; row++) {

        for (let column = 0; column < columns; column++) {

            const x = column * cellSize + cellSize / 2;
            const y = row * cellSize + cellSize / 2;


            // Find the nearest faction-affiliated system.

            const nearest = territoryFindNearestFaction(
                x,
                y,
                factionSystems
            );


            if (!nearest.faction) {
                continue;
            }


            // Do not expand beyond the configured influence radius.

            if (
                nearest.distance >
                TERRITORY_CONFIG.influenceRadius
            ) {
                continue;
            }


            // Neutral systems remain protected.

            const neutralDistance = territoryFindNearestNeutral(
                x,
                y,
                neutralSystems
            );

            if (
                neutralDistance <= protectedNeutralRadius
            ) {
                continue;
            }


            territoryGrid.set(
                territoryCellKey(column, row),
                nearest.faction
            );
        }
    }


    console.log(
        "[Genesis Territories] Grid generated:",
        territoryGrid.size,
        "occupied cells."
    );


    return {
        grid: territoryGrid,
        columns,
        rows,
        cellSize
    };
}


/* ============================================================
   6. BOUNDARY EDGE GENERATION
   ============================================================ */

// Each occupied grid cell contributes edges only where it
// touches an empty cell or a different faction.
//
// Adjacent cells belonging to the same faction therefore
// become one continuous outer boundary.

function territoryBuildBoundaryEdges(
    grid,
    columns,
    rows,
    factionName
) {

    const edges = [];

    function belongsToFaction(x, y) {

        if (
            x < 0 ||
            y < 0 ||
            x >= columns ||
            y >= rows
        ) {
            return false;
        }

        return (
            grid.get(territoryCellKey(x, y)) === factionName
        );
    }


    function addEdge(x1, y1, x2, y2) {

        edges.push({
            x1,
            y1,
            x2,
            y2,
            used: false
        });
    }


    for (let row = 0; row < rows; row++) {

        for (let column = 0; column < columns; column++) {

            if (!belongsToFaction(column, row)) {
                continue;
            }


            // Edges are oriented clockwise around occupied cells.
            // This makes outer rings and holes distinguishable.

            if (!belongsToFaction(column, row - 1)) {
                addEdge(column, row, column + 1, row);
            }

            if (!belongsToFaction(column + 1, row)) {
                addEdge(
                    column + 1,
                    row,
                    column + 1,
                    row + 1
                );
            }

            if (!belongsToFaction(column, row + 1)) {
                addEdge(
                    column + 1,
                    row + 1,
                    column,
                    row + 1
                );
            }

            if (!belongsToFaction(column - 1, row)) {
                addEdge(
                    column,
                    row + 1,
                    column,
                    row
                );
            }
        }
    }

    return edges;
}


/* ============================================================
   7. BOUNDARY LOOP TRACING
   ============================================================ */

// Connects the boundary edges into closed polygon rings.
//
// At diagonal grid contacts, a consistent turn preference
// prevents unrelated regions from being accidentally joined.

function territoryTraceBoundaryLoops(edges) {

    const outgoing = new Map();

    edges.forEach((edge, index) => {

        edge.id = index;

        const key = territoryVertexKey(
            edge.x1,
            edge.y1
        );

        if (!outgoing.has(key)) {
            outgoing.set(key, []);
        }

        outgoing.get(key).push(edge);
    });


    function getDirection(edge) {

        const dx = edge.x2 - edge.x1;
        const dy = edge.y2 - edge.y1;

        if (dx > 0) return 0; // East
        if (dy > 0) return 1; // South
        if (dx < 0) return 2; // West

        return 3;             // North
    }


    function getNextEdge(current) {

        const key = territoryVertexKey(
            current.x2,
            current.y2
        );

        const candidates = outgoing.get(key) || [];

        const available = candidates.filter(edge =>
            !edge.used
        );

        if (available.length === 0) {
            return null;
        }

        const currentDirection = getDirection(current);


        // Prefer right turn, straight, left turn, then reverse.
        // This keeps diagonally touching cells from producing
        // self-intersecting or incorrectly joined boundaries.

        const priority = [1, 0, 3, 2];

        available.sort((a, b) => {

            const directionA = getDirection(a);
            const directionB = getDirection(b);

            const turnA =
                (directionA - currentDirection + 4) % 4;

            const turnB =
                (directionB - currentDirection + 4) % 4;

            return (
                priority.indexOf(turnA) -
                priority.indexOf(turnB)
            );
        });

        return available[0];
    }


    const loops = [];


    edges.forEach(startEdge => {

        if (startEdge.used) {
            return;
        }

        const loop = [];

        let current = startEdge;

        let safety = 0;
        const maxSteps = edges.length + 5;

        while (current && safety < maxSteps) {

            current.used = true;

            loop.push({
                x: current.x1,
                y: current.y1
            });

            const isClosed =
                current.x2 === startEdge.x1 &&
                current.y2 === startEdge.y1;

            if (isClosed) {
                break;
            }

            current = getNextEdge(current);

            safety++;
        }


        // Only accept complete closed rings.

        if (
            current &&
            current.x2 === startEdge.x1 &&
            current.y2 === startEdge.y1 &&
            loop.length >= 4
        ) {

            loops.push(loop);
        }
    });


    return loops;
}


/* ============================================================
   8. RING GEOMETRY HELPERS
   ============================================================ */

function territorySignedArea(ring) {

    let area = 0;

    for (let i = 0; i < ring.length; i++) {

        const next = (i + 1) % ring.length;

        area +=
            ring[i].x * ring[next].y -
            ring[next].x * ring[i].y;
    }

    return area / 2;
}


// Point-in-polygon test used to associate neutral holes
// with the correct outer territory ring.

function territoryPointInRing(point, ring) {

    let inside = false;

    const x = point.x;
    const y = point.y;

    for (
        let i = 0, j = ring.length - 1;
        i < ring.length;
        j = i++
    ) {

        const xi = ring[i].x;
        const yi = ring[i].y;

        const xj = ring[j].x;
        const yj = ring[j].y;

        const intersects =
            ((yi > y) !== (yj > y)) &&
            (
                x <
                (xj - xi) * (y - yi) /
                ((yj - yi) || 0.0000001) + xi
            );

        if (intersects) {
            inside = !inside;
        }
    }

    return inside;
}


/* ============================================================
   9. SMOOTHING
   ============================================================ */

// Chaikin corner cutting.
//
// This creates broad, smooth organic curves without introducing
// random spikes.
//
// Smoothing is applied to both outer borders and holes.

function territorySmoothRing(ring, passes) {

    let result = ring.map(point => ({
        x: point.x,
        y: point.y
    }));


    for (let pass = 0; pass < passes; pass++) {

        if (result.length < 4) {
            break;
        }

        const smoothed = [];

        for (let i = 0; i < result.length; i++) {

            const current = result[i];

            const next = result[
                (i + 1) % result.length
            ];


            const q = {
                x: current.x * 0.75 + next.x * 0.25,
                y: current.y * 0.75 + next.y * 0.25
            };

            const r = {
                x: current.x * 0.25 + next.x * 0.75,
                y: current.y * 0.25 + next.y * 0.75
            };

            smoothed.push(q, r);
        }

        result = smoothed;
    }

    return result;
}


/* ============================================================
   10. RING CONVERSION AND HOLE GROUPING
   ============================================================ */

// Converts traced grid loops into Leaflet polygon rings.
//
// Positive-area rings are outer boundaries.
// Negative-area rings are holes.
//
// Neutral exclusion zones therefore remain empty instead
// of being accidentally filled by the territory polygon.

function territoryBuildPolygonRings(
    loops,
    cellSize
) {

    const outerRings = [];
    const holeRings = [];


    loops.forEach(loop => {

        const area = territorySignedArea(loop);

        if (Math.abs(area) < 2) {
            return;
        }

        const smoothed = territorySmoothRing(
            loop,
            TERRITORY_CONFIG.smoothingPasses
        );

        const leafRing = smoothed.map(point => {

            return [
                point.y * cellSize,
                point.x * cellSize
            ];
        });


        if (area > 0) {

            outerRings.push({
                geometry: smoothed,
                leaflet: leafRing,
                holes: []
            });

        } else {

            holeRings.push({
                geometry: smoothed,
                leaflet: leafRing
            });
        }
    });


    // Attach each hole to the smallest outer ring containing it.

    holeRings.forEach(hole => {

        const testPoint = hole.geometry[0];

        let containingOuter = null;
        let smallestArea = Infinity;


        outerRings.forEach(outer => {

            const area = Math.abs(
                territorySignedArea(outer.geometry)
            );

            if (
                area < smallestArea &&
                territoryPointInRing(
                    testPoint,
                    outer.geometry
                )
            ) {

                containingOuter = outer;
                smallestArea = area;
            }
        });


        if (containingOuter) {
            containingOuter.holes.push(hole.leaflet);
        }
    });


    return outerRings.map(outer => {

        return [
            outer.leaflet,
            ...outer.holes
        ];
    });
}


/* ============================================================
   11. FACTION POLYGON GENERATION
   ============================================================ */

function territoryGenerateFactionPolygons(
    map,
    factionName,
    factionColor,
    gridData
) {

    const edges = territoryBuildBoundaryEdges(
        gridData.grid,
        gridData.columns,
        gridData.rows,
        factionName
    );


    if (edges.length === 0) {
        return [];
    }


    const loops = territoryTraceBoundaryLoops(edges);


    if (loops.length === 0) {

        console.warn(
            "[Genesis Territories] No closed boundaries found for:",
            factionName
        );

        return [];
    }


    const polygonRings = territoryBuildPolygonRings(
        loops,
        gridData.cellSize
    );


    const polygons = [];


    polygonRings.forEach(rings => {

        if (!rings || rings.length === 0) {
            return;
        }


        const polygon = L.polygon(
            rings,
            {
                color: factionColor,
                fillColor: factionColor,

                weight: TERRITORY_CONFIG.borderWeight,
                opacity: TERRITORY_CONFIG.borderOpacity,
                fillOpacity: TERRITORY_CONFIG.fillOpacity,

                lineJoin: "round",
                smoothFactor: 1,

                interactive: false
            }
        );

        polygons.push(polygon);
    });


    return polygons;
}


/* ============================================================
   12. FIXED FACTION LEGEND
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


        // Position above the coordinate HUD.
        // Adjust marginBottom if the HUD height changes.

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
                font-weight: bold;
                letter-spacing: 1px;
                text-transform: uppercase;
                font-size: 11px;
                color: #a5cde5;
                border-bottom: 1px solid rgba(142,187,216,0.3);
                padding-bottom: 7px;
                margin-bottom: 8px;
            ">
                Faction Territory
            </div>
        `;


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
   13. MAIN INITIALIZATION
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


    const territoryLayer = L.layerGroup();


    // Collect affiliated and neutral systems.

    const collections = territoryCollectSystems(systems);

    const factionSystems = collections.factionSystems;
    const neutralSystems = collections.neutralSystems;


    // Build one shared ownership grid for every faction.

    const gridData = territoryBuildGrid(
        factionSystems,
        neutralSystems
    );


    // Generate each faction's connected territory.

    TERRITORY_CONFIG.factions.forEach(faction => {

        const affiliated = factionSystems[faction.name] || [];

        if (affiliated.length === 0) {

            console.warn(
                "[Genesis Territories] No affiliated systems:",
                faction.name
            );

            return;
        }


        const polygons = territoryGenerateFactionPolygons(
            map,
            faction.name,
            faction.color,
            gridData
        );


        polygons.forEach(polygon => {
            polygon.addTo(territoryLayer);
        });


        console.log(
            "[Genesis Territories]",
            faction.name,
            "| Affiliated systems:",
            affiliated.length,
            "| Territory components:",
            polygons.length
        );
    });


    /* ========================================================
       14. LEGEND VISIBILITY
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
        "[Genesis Territories] Initialized successfully."
    );


    return territoryLayer;
}


/* ============================================================
   END OF TERRITORIES.JS
   ============================================================ */
