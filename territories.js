/*
============================================================
GENESIS - FACTION TERRITORIES
Organic territory generation with neutral/rival-world buffers.

Reads the existing `systems` array from database.js.
Database coordinates are [x, y]; Leaflet coordinates are [y, x].

Optional TERRITORY_GROUPS can split a faction into named regions
or provide a manually drawn boundary in [x, y] coordinates.
============================================================
*/

const TERRITORY_CONFIG = {
    colors: {
        "Fel Empire": "#888888",
        "Galactic Alliance": "#4488CC",
        "New Jedi Order": "#D4AC45",
        "One Sith": "#A83232"
    },

    fallbackColor: "#8b8b8b",

    // Match these to the galaxy image dimensions.
    mapWidth: 6000,
    mapHeight: 3375,

    // Smaller cells = smoother/more detailed borders, but more work.
    cellSize: 40,

    // Maximum distance a territory can extend from an affiliated system.
    influenceRadius: 480,

    // Keep a gap between territory and nearby non-affiliated systems.
    neutralBuffer: 180,
    rivalBuffer: 90,

    // Preserve a small core around an affiliated system, even if a
    // neutral/rival world is unusually close.
    systemCoreRadius: 90,

    fillOpacity: 0.15,
    weight: 2,
    smoothingPasses: 2
};

/*
Example:
const TERRITORY_GROUPS = {
    "Fel Empire": [
        {
            name: "Fel Empire Core",
            systems: ["Bastion", "Yaga Minor", "Csilla"]
        },
        {
            name: "Fel Empire Outer Territories",
            systems: ["Ord Trasi", "Borosk"]
        }
    ]
};

A manual boundary can be added to any group:
boundary: [[x1, y1], [x2, y2], [x3, y3], ...]
*/

const TERRITORY_GROUPS = {};

function initializeTerritories(map, systems) {
    if (typeof L === "undefined") {
        console.error("[Genesis Territories] Leaflet is unavailable.");
        return null;
    }

    if (!map || !Array.isArray(systems)) {
        console.error("[Genesis Territories] Map or systems array unavailable.");
        return L.featureGroup();
    }

    const territoryLayer = L.featureGroup();
    const factionNames = new Set();
    const systemLookup = new Map();

    systems.forEach(system => {
        if (system && system.name) {
            systemLookup.set(normalizeName(system.name), system);
        }
    });

    const factionSystems = {};

    systems.forEach(system => {
        if (!system || !system.affiliation) return;
        if (typeof system.x !== "number" || typeof system.y !== "number") return;

        const faction = String(system.affiliation).trim();
        if (!faction) return;

        if (!factionSystems[faction]) factionSystems[faction] = [];
        factionSystems[faction].push(system);
        factionNames.add(faction);
    });

    Object.entries(factionSystems).forEach(([faction, planets]) => {
        const customGroups = TERRITORY_GROUPS[faction];

        if (!Array.isArray(customGroups) || customGroups.length === 0) {
            addTerritory(faction, faction, planets, null);
            return;
        }

        const assigned = new Set();

        customGroups.forEach((group, index) => {
            if (!group || !Array.isArray(group.systems)) return;

            const groupPlanets = [];

            group.systems.forEach(systemName => {
                const key = normalizeName(systemName);
                const system = systemLookup.get(key);

                if (!system) {
                    console.warn(`[Genesis Territories] System not found: ${systemName}`);
                    return;
                }

                if (String(system.affiliation || "").trim() !== faction) {
                    console.warn(`[Genesis Territories] ${systemName} is not affiliated with ${faction}.`);
                    return;
                }

                if (assigned.has(key)) return;
                assigned.add(key);
                groupPlanets.push(system);
            });

            if (groupPlanets.length) {
                addTerritory(
                    faction,
                    group.name || `${faction} ${index + 1}`,
                    groupPlanets,
                    group.boundary || null
                );
            }
        });

        const remaining = planets.filter(system =>
            !assigned.has(normalizeName(system.name))
        );

        if (remaining.length) {
            addTerritory(faction, `${faction} - Remaining Territory`, remaining, null);
        }
    });

    function addTerritory(faction, name, planets, manualBoundary) {
        if (!planets || !planets.length) return;

        const color = TERRITORY_CONFIG.colors[faction] || TERRITORY_CONFIG.fallbackColor;
        let polygons = [];

        if (Array.isArray(manualBoundary) && manualBoundary.length >= 3) {
            polygons = [{
                outer: manualBoundary.map(point => ({ x: point[0], y: point[1] })),
                holes: []
            }];
        } else {
            const ownKeys = new Set(planets.map(p => normalizeName(p.name)));
            const blockers = systems.filter(system =>
                system &&
                typeof system.x === "number" &&
                typeof system.y === "number" &&
                !ownKeys.has(normalizeName(system.name))
            );

            polygons = generateOrganicRegions(planets, blockers);
        }

        polygons.forEach(region => {
            const rings = [region.outer, ...(region.holes || [])]
                .map(ring => ring.map(point => [point.y, point.x]));

            if (!rings.length || rings[0].length < 4) return;

            const polygon = L.polygon(rings, {
                color,
                weight: TERRITORY_CONFIG.weight,
                opacity: 0.9,
                fillColor: color,
                fillOpacity: TERRITORY_CONFIG.fillOpacity,
                lineJoin: "round",
                interactive: false
            });

            polygon.options.faction = faction;
            polygon.options.territoryName = name;
            territoryLayer.addLayer(polygon);
        });
    }

    function generateOrganicRegions(planets, blockers) {
        const cfg = TERRITORY_CONFIG;
        const step = cfg.cellSize;
        const cols = Math.ceil(cfg.mapWidth / step);
        const rows = Math.ceil(cfg.mapHeight / step);
        const own = planets.map(p => ({ x: p.x, y: p.y }));
        const other = blockers.map(p => ({
            x: p.x,
            y: p.y,
            buffer: p.affiliation ? cfg.rivalBuffer : cfg.neutralBuffer
        }));

        const occupied = new Set();

        for (let gy = 0; gy < rows; gy++) {
            const cy = gy * step + step / 2;
            if (cy > cfg.mapHeight) continue;

            for (let gx = 0; gx < cols; gx++) {
                const cx = gx * step + step / 2;
                if (cx > cfg.mapWidth) continue;

                let ownDistanceSq = Infinity;

                for (const point of own) {
                    const dx = cx - point.x;
                    const dy = cy - point.y;
                    const d2 = dx * dx + dy * dy;
                    if (d2 < ownDistanceSq) ownDistanceSq = d2;
                }

                if (ownDistanceSq > cfg.influenceRadius * cfg.influenceRadius) continue;

                let blockerDistance = Infinity;
                let blockerBuffer = 0;

                for (const point of other) {
                    const dx = cx - point.x;
                    const dy = cy - point.y;
                    const d2 = dx * dx + dy * dy;

                    if (d2 < blockerDistance) {
                        blockerDistance = d2;
                        blockerBuffer = point.buffer;
                    }
                }

                const ownDistance = Math.sqrt(ownDistanceSq);
                const blockerDistanceLinear = Math.sqrt(blockerDistance);

                const safelySeparated =
                    ownDistance <= blockerDistanceLinear - blockerBuffer;

                const insideSystemCore = ownDistance <= cfg.systemCoreRadius;

                if (safelySeparated || insideSystemCore) {
                    occupied.add(`${gx},${gy}`);
                }
            }
        }

        if (!occupied.size) return [];

        return traceOccupiedCells(occupied, cols, rows, step);
    }

    /*
    Convert the occupied grid cells into closed boundary loops.
    Outer loops are clockwise; holes are counter-clockwise.
    Holes are attached to their containing outer polygon.
    */
    function traceOccupiedCells(occupied, cols, rows, step) {
        const edges = [];
        const has = (x, y) =>
            x >= 0 && y >= 0 && x < cols && y < rows &&
            occupied.has(`${x},${y}`);

        function addEdge(x1, y1, x2, y2) {
            edges.push({ x1, y1, x2, y2, used: false });
        }

        occupied.forEach(key => {
            const [gx, gy] = key.split(",").map(Number);
            const x = gx * step;
            const y = gy * step;
            const right = Math.min((gx + 1) * step, TERRITORY_CONFIG.mapWidth);
            const bottom = Math.min((gy + 1) * step, TERRITORY_CONFIG.mapHeight);

            if (!has(gx, gy - 1)) addEdge(x, y, right, y);
            if (!has(gx + 1, gy)) addEdge(right, y, right, bottom);
            if (!has(gx, gy + 1)) addEdge(right, bottom, x, bottom);
            if (!has(gx - 1, gy)) addEdge(x, bottom, x, y);
        });

        const outgoing = new Map();

        edges.forEach((edge, index) => {
            const key = vertexKey(edge.x1, edge.y1);
            if (!outgoing.has(key)) outgoing.set(key, []);
            outgoing.get(key).push(index);
        });

        const loops = [];

        edges.forEach((first, firstIndex) => {
            if (first.used) return;

            const ring = [];
            let edgeIndex = firstIndex;
            let guard = 0;

            while (edgeIndex !== undefined && guard++ < edges.length + 5) {
                const edge = edges[edgeIndex];
                if (edge.used) break;

                edge.used = true;
                ring.push({ x: edge.x1, y: edge.y1 });

                const endKey = vertexKey(edge.x2, edge.y2);
                if (endKey === vertexKey(first.x1, first.y1)) {
                    ring.push({ x: first.x1, y: first.y1 });
                    break;
                }

                const candidates = (outgoing.get(endKey) || [])
                    .filter(index => !edges[index].used);

                edgeIndex = chooseNextEdge(edge, candidates, edges);
            }

            if (ring.length >= 5 && samePoint(ring[0], ring[ring.length - 1])) {
                ring.pop();
                const simplified = smoothRing(removeCollinearPoints(ring));
                if (simplified.length >= 4) loops.push(simplified);
            }
        });

        const outers = [];
        const holes = [];

        loops.forEach(ring => {
            const area = signedArea(ring);
            if (area > 0) outers.push({ outer: ring, holes: [] });
            else holes.push(ring);
        });

        holes.forEach(hole => {
            const sample = hole[0];
            const container = outers.find(region => pointInPolygon(sample, region.outer));
            if (container) container.holes.push(hole);
        });

        return outers;
    }

    function chooseNextEdge(current, candidates, edges) {
        if (!candidates.length) return undefined;
        if (candidates.length === 1) return candidates[0];

        const inX = current.x2 - current.x1;
        const inY = current.y2 - current.y1;

        // At a shared corner, prefer a right turn, then straight, then left.
        const rank = [Math.PI / 2, 0, 3 * Math.PI / 2, Math.PI];

        let best = candidates[0];
        let bestRank = Infinity;

        candidates.forEach(index => {
            const next = edges[index];
            const outX = next.x2 - next.x1;
            const outY = next.y2 - next.y1;
            let angle = Math.atan2(inX * outY - inY * outX, inX * outX + inY * outY);
            if (angle < 0) angle += Math.PI * 2;

            let distance = Infinity;
            rank.forEach((target, i) => {
                const delta = Math.abs(angle - target);
                const wrapped = Math.min(delta, Math.PI * 2 - delta);
                if (wrapped < distance) distance = wrapped;
            });

            if (distance < bestRank) {
                bestRank = distance;
                best = index;
            }
        });

        return best;
    }

    function removeCollinearPoints(points) {
        if (points.length < 4) return points;
        return points.filter((point, i) => {
            const prev = points[(i - 1 + points.length) % points.length];
            const next = points[(i + 1) % points.length];
            const cross = (point.x - prev.x) * (next.y - point.y) -
                          (point.y - prev.y) * (next.x - point.x);
            return Math.abs(cross) > 0.01;
        });
    }

    function smoothRing(points) {
        let result = points;
        for (let pass = 0; pass < TERRITORY_CONFIG.smoothingPasses; pass++) {
            const next = [];
            for (let i = 0; i < result.length; i++) {
                const a = result[i];
                const b = result[(i + 1) % result.length];
                next.push({
                    x: a.x * 0.75 + b.x * 0.25,
                    y: a.y * 0.75 + b.y * 0.25
                });
                next.push({
                    x: a.x * 0.25 + b.x * 0.75,
                    y: a.y * 0.25 + b.y * 0.75
                });
            }
            result = next;
        }
        return result;
    }

    function signedArea(points) {
        let area = 0;
        for (let i = 0; i < points.length; i++) {
            const a = points[i];
            const b = points[(i + 1) % points.length];
            area += a.x * b.y - b.x * a.y;
        }
        return area / 2;
    }

    function pointInPolygon(point, polygon) {
        let inside = false;
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const a = polygon[i];
            const b = polygon[j];
            const crosses = ((a.y > point.y) !== (b.y > point.y)) &&
                (point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x);
            if (crosses) inside = !inside;
        }
        return inside;
    }

    function vertexKey(x, y) {
        return `${x},${y}`;
    }

    function samePoint(a, b) {
        return a.x === b.x && a.y === b.y;
    }

    function normalizeName(name) {
        return String(name).trim().toLowerCase();
    }

    // Legend
    const legend = L.control({ position: "bottomright" });

    legend.onAdd = function () {
        const container = L.DomUtil.create("div", "genesis-territory-legend");
        container.style.cssText = `
            display: none;
            background: rgba(10, 17, 25, 0.92);
            color: #d7e6ef;
            border: 1px solid rgba(142, 187, 216, 0.45);
            border-radius: 4px;
            padding: 10px 12px;
            font-family: Arial, sans-serif;
            font-size: 12px;
            line-height: 1.6;
            min-width: 145px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.35);
        `;

        const heading = document.createElement("div");
        heading.textContent = "Faction Territory";
        heading.style.cssText = `
            font-weight: bold;
            letter-spacing: 0.5px;
            margin-bottom: 6px;
            padding-bottom: 4px;
            border-bottom: 1px solid rgba(142, 187, 216, 0.3);
        `;
        container.appendChild(heading);

        [...factionNames].sort().forEach(faction => {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;gap:7px;white-space:nowrap;";

            const swatch = document.createElement("span");
            const color = TERRITORY_CONFIG.colors[faction] || TERRITORY_CONFIG.fallbackColor;
            swatch.style.cssText = `
                display:inline-block;width:13px;height:13px;flex:0 0 13px;
                background:${color};background:rgba(255,255,255,0.08);
                border:2px solid ${color};box-sizing:border-box;
            `;

            const label = document.createElement("span");
            label.textContent = faction;
            row.appendChild(swatch);
            row.appendChild(label);
            container.appendChild(row);
        });

        L.DomEvent.disableClickPropagation(container);
        return container;
    };

    legend.addTo(map);
    const legendElement = legend.getContainer();

    territoryLayer.on("add", () => {
        if (legendElement) legendElement.style.display = "block";
    });

    territoryLayer.on("remove", () => {
        if (legendElement) legendElement.style.display = "none";
    });

    console.log(
        `[Genesis Territories] Generated ${territoryLayer.getLayers().length} territory shapes.`
    );

    return territoryLayer;
}
