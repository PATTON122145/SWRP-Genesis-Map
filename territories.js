/*
============================================================
 GENESIS - FACTION TERRITORIES
============================================================

 Reads the existing systems array from database.js.

 Each system with an affiliation is assigned to a faction.
 Territories are generated automatically from those systems.

 Coordinates:
   Database: x, y
   Leaflet:  [y, x]

 Optional:
   TERRITORY_GROUPS can split one faction into multiple
   disconnected territories or provide a custom boundary.
============================================================
*/


// ----------------------------------------------------------
// CONFIGURATION
// ----------------------------------------------------------

const TERRITORY_CONFIG = {

    colors: {
        "Fel Empire": "#888888",
        "Galactic Alliance": "#4488CC",
        "New Jedi Order": "#D4AC45",
        "One Sith": "#A83232"
    },

    fallbackColor: "#8b8b8b",

    padding: 150,

    singlePlanetRadius: 220,

    twoPlanetRadius: 170,

    fillOpacity: 0.15,

    weight: 2,

    smoothing: true
};


// ----------------------------------------------------------
// OPTIONAL TERRITORY GROUPS
// ----------------------------------------------------------

/*
By default, all planets belonging to the same faction
are grouped into one territory.

Use this object when a faction needs multiple separate
territory regions.

Example:

const TERRITORY_GROUPS = {
    "Fel Empire": [
        {
            name: "Fel Empire Core",
            systems: [
                "Bastion",
                "Yaga Minor",
                "Csilla"
            ]
        },
        {
            name: "Fel Empire Outer Territories",
            systems: [
                "Ord Trasi",
                "Borosk"
            ]
        }
    ]
};

A system can only belong to one custom group.

Any affiliated systems not assigned to a custom group
will automatically be placed into a remaining group.

Custom boundary coordinates use [x, y] format.
*/

const TERRITORY_GROUPS = {

};


// ----------------------------------------------------------
// MAIN INITIALIZER
// ----------------------------------------------------------

function initializeTerritories(map, systems) {

    if (typeof L === "undefined") {
        console.error("[Genesis Territories] Leaflet is unavailable.");
        return null;
    }

    if (!map || !Array.isArray(systems)) {
        console.error(
            "[Genesis Territories] Map or systems array unavailable."
        );
        return L.featureGroup();
    }

    const territoryLayer = L.featureGroup();

    const factionNames = new Set();

    const systemLookup = new Map();

    systems.forEach(system => {

        if (!system || !system.name) return;

        systemLookup.set(
            normalizeName(system.name),
            system
        );

    });


    // ------------------------------------------------------
    // COLLECT SYSTEMS BY FACTION
    // ------------------------------------------------------

    const factionSystems = {};

    systems.forEach(system => {

        if (!system || !system.affiliation) return;

        if (
            typeof system.x !== "number" ||
            typeof system.y !== "number"
        ) {
            return;
        }

        const faction = system.affiliation.trim();

        if (!faction) return;

        if (!factionSystems[faction]) {
            factionSystems[faction] = [];
        }

        factionSystems[faction].push(system);

        factionNames.add(faction);

    });


    // ------------------------------------------------------
    // BUILD TERRITORY GROUPS
    // ------------------------------------------------------

    Object.entries(factionSystems).forEach(
        ([faction, planets]) => {

            const customGroups = TERRITORY_GROUPS[faction];

            if (!Array.isArray(customGroups) || customGroups.length === 0) {

                addTerritory(
                    faction,
                    faction,
                    planets
                );

                return;
            }

            const assignedSystems = new Set();

            customGroups.forEach((group, index) => {

                if (!group || !Array.isArray(group.systems)) return;

                const groupPlanets = [];

                group.systems.forEach(systemName => {

                    const key = normalizeName(systemName);
                    const system = systemLookup.get(key);

                    if (!system) {
                        console.warn(
                            `[Genesis Territories] Could not find system: ${systemName}`
                        );
                        return;
                    }

                    if (system.affiliation !== faction) {
                        console.warn(
                            `[Genesis Territories] ${systemName} does not belong to ${faction}.`
                        );
                        return;
                    }

                    if (assignedSystems.has(key)) return;

                    assignedSystems.add(key);
                    groupPlanets.push(system);

                });

                if (groupPlanets.length > 0) {

                    addTerritory(
                        faction,
                        group.name || `${faction} ${index + 1}`,
                        groupPlanets,
                        group.boundary
                    );

                }

            });


            // Include any planets not assigned to a custom group
            const remainingPlanets = planets.filter(system =>
                !assignedSystems.has(normalizeName(system.name))
            );

            if (remainingPlanets.length > 0) {

                addTerritory(
                    faction,
                    `${faction} - Remaining Territory`,
                    remainingPlanets
                );

            }

        }
    );


    // ------------------------------------------------------
    // CREATE A TERRITORY
    // ------------------------------------------------------

    function addTerritory(faction, name, planets, manualBoundary) {

        if (!planets || planets.length === 0) return;

        const color =
            TERRITORY_CONFIG.colors[faction] ||
            TERRITORY_CONFIG.fallbackColor;

        let boundary;

        // A manually supplied boundary takes priority
        if (
            Array.isArray(manualBoundary) &&
            manualBoundary.length >= 3
        ) {

            boundary = manualBoundary.map(point => ({
                x: point[0],
                y: point[1]
            }));

        } else {

            const points = planets.map(system => ({
                x: system.x,
                y: system.y
            }));

            boundary = generateBoundary(points);

        }

        if (!boundary || boundary.length < 3) return;

        const leafletCoordinates = boundary.map(point => [
            point.y,
            point.x
        ]);

        const polygon = L.polygon(leafletCoordinates, {

            color: color,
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

    }


    // ------------------------------------------------------
    // GENERATE TERRITORY BOUNDARIES
    // ------------------------------------------------------

    function generateBoundary(points) {

        if (!points || points.length === 0) return [];

        const uniquePoints = removeDuplicatePoints(points);

        if (uniquePoints.length === 1) {

            return createCircle(
                uniquePoints[0],
                TERRITORY_CONFIG.singlePlanetRadius
            );

        }

        if (uniquePoints.length === 2) {

            return createCapsule(
                uniquePoints[0],
                uniquePoints[1],
                TERRITORY_CONFIG.twoPlanetRadius
            );

        }

        let hull = concaveHull(uniquePoints);

        if (!hull || hull.length < 3) {
            hull = convexHull(uniquePoints);
        }

        hull = expandBoundary(
            hull,
            TERRITORY_CONFIG.padding
        );

        if (TERRITORY_CONFIG.smoothing) {
            hull = smoothBoundary(hull);
        }

        return hull;

    }


    // ------------------------------------------------------
    // CONCAVE HULL
    // ------------------------------------------------------

    function concaveHull(points) {

        if (points.length < 4) {
            return convexHull(points);
        }

        const sorted = [...points].sort((a, b) =>
            a.x - b.x || a.y - b.y
        );

        const start = sorted[0];

        let k = 3;

        while (k <= sorted.length) {

            const hull = [start];
            const visited = new Set([pointKey(start)]);

            let current = start;

            let previous = {
                x: start.x - 1,
                y: start.y
            };

            let closed = false;
            let failed = false;

            let steps = 0;

            while (steps < sorted.length * 3) {

                steps++;

                // Find nearby unvisited points, then prioritize
                // the candidate that makes the strongest turn.
                const candidates = sorted
                    .filter(point => {

                        const key = pointKey(point);

                        return (
                            !visited.has(key) ||
                            (
                                point === start &&
                                visited.size === sorted.length
                            )
                        );

                    })
                    .map(point => ({

                        point: point,

                        distance: distance(current, point),

                        angle: turnAngle(
                            previous,
                            current,
                            point
                        )

                    }))
                    .sort((a, b) => a.distance - b.distance)
                    .slice(0, k)
                    .sort((a, b) => b.angle - a.angle);

                let next = null;

                for (const candidate of candidates) {

                    const point = candidate.point;

                    if (
                        createsIntersection(
                            current,
                            point,
                            hull
                        )
                    ) {
                        continue;
                    }

                    next = point;
                    break;

                }

                if (!next) {
                    failed = true;
                    break;
                }

                if (next === start) {

                    if (visited.size === sorted.length) {
                        closed = true;
                        break;
                    }

                    failed = true;
                    break;

                }

                previous = current;
                current = next;

                hull.push(current);
                visited.add(pointKey(current));

            }

            if (
                closed &&
                hull.length >= 3 &&
                containsAllPoints(hull, sorted)
            ) {
                return hull;
            }

            if (!failed && hull.length >= sorted.length) {
                return hull;
            }

            k++;

        }

        return convexHull(points);

    }


    // ------------------------------------------------------
    // CONVEX HULL FALLBACK
    // ------------------------------------------------------

    function convexHull(points) {

        const sorted = [...points].sort((a, b) =>
            a.x - b.x || a.y - b.y
        );

        if (sorted.length <= 3) return sorted;

        function cross(o, a, b) {

            return (
                (a.x - o.x) * (b.y - o.y) -
                (a.y - o.y) * (b.x - o.x)
            );

        }

        const lower = [];

        for (const point of sorted) {

            while (
                lower.length >= 2 &&
                cross(
                    lower[lower.length - 2],
                    lower[lower.length - 1],
                    point
                ) <= 0
            ) {
                lower.pop();
            }

            lower.push(point);

        }

        const upper = [];

        for (let i = sorted.length - 1; i >= 0; i--) {

            const point = sorted[i];

            while (
                upper.length >= 2 &&
                cross(
                    upper[upper.length - 2],
                    upper[upper.length - 1],
                    point
                ) <= 0
            ) {
                upper.pop();
            }

            upper.push(point);

        }

        lower.pop();
        upper.pop();

        return lower.concat(upper);

    }


    // ------------------------------------------------------
    // GEOMETRY HELPERS
    // ------------------------------------------------------

    function createCircle(center, radius) {

        const points = [];

        for (let i = 0; i < 16; i++) {

            const angle = (Math.PI * 2 * i) / 16;

            points.push({

                x: center.x + Math.cos(angle) * radius,
                y: center.y + Math.sin(angle) * radius

            });

        }

        return points;

    }


    function createCapsule(a, b, radius) {

        const points = [];

        const angle = Math.atan2(
            b.y - a.y,
            b.x - a.x
        );

        for (let i = 0; i <= 8; i++) {

            const theta =
                angle - Math.PI / 2 +
                (Math.PI * i) / 8;

            points.push({

                x: b.x + Math.cos(theta) * radius,
                y: b.y + Math.sin(theta) * radius

            });

        }

        for (let i = 0; i <= 8; i++) {

            const theta =
                angle + Math.PI / 2 +
                (Math.PI * i) / 8;

            points.push({

                x: a.x + Math.cos(theta) * radius,
                y: a.y + Math.sin(theta) * radius

            });

        }

        return points;

    }


    function expandBoundary(points, padding) {

        const center = {

            x: points.reduce((sum, point) => sum + point.x, 0) / points.length,

            y: points.reduce((sum, point) => sum + point.y, 0) / points.length

        };

        return points.map(point => {

            const dx = point.x - center.x;
            const dy = point.y - center.y;

            const length = Math.sqrt(dx * dx + dy * dy) || 1;

            return {

                x: point.x + (dx / length) * padding,
                y: point.y + (dy / length) * padding

            };

        });

    }


    function smoothBoundary(points) {

        if (points.length < 4) return points;

        const result = [];

        for (let i = 0; i < points.length; i++) {

            const current = points[i];
            const next = points[(i + 1) % points.length];

            result.push({

                x: current.x * 0.75 + next.x * 0.25,
                y: current.y * 0.75 + next.y * 0.25

            });

            result.push({

                x: current.x * 0.25 + next.x * 0.75,
                y: current.y * 0.25 + next.y * 0.75

            });

        }

        return result;

    }


    function removeDuplicatePoints(points) {

        const seen = new Set();

        return points.filter(point => {

            const key = pointKey(point);

            if (seen.has(key)) return false;

            seen.add(key);

            return true;

        });

    }


    function pointKey(point) {

        return `${point.x},${point.y}`;

    }


    function normalizeName(name) {

        return String(name).trim().toLowerCase();

    }


    function distance(a, b) {

        const dx = a.x - b.x;
        const dy = a.y - b.y;

        return Math.sqrt(dx * dx + dy * dy);

    }


    function turnAngle(previous, current, next) {

        const ax = current.x - previous.x;
        const ay = current.y - previous.y;

        const bx = next.x - current.x;
        const by = next.y - current.y;

        let angle = Math.atan2(
            ax * by - ay * bx,
            ax * bx + ay * by
        );

        if (angle < 0) {
            angle += Math.PI * 2;
        }

        return angle;

    }


    function createsIntersection(a, b, hull) {

        if (hull.length < 2) return false;

        for (let i = 0; i < hull.length - 2; i++) {

            const c = hull[i];
            const d = hull[i + 1];

            if (segmentsIntersect(a, b, c, d)) {
                return true;
            }

        }

        return false;

    }


    function segmentsIntersect(a, b, c, d) {

        function orientation(p, q, r) {

            return (
                (q.y - p.y) * (r.x - q.x) -
                (q.x - p.x) * (r.y - q.y)
            );

        }

        const o1 = orientation(a, b, c);
        const o2 = orientation(a, b, d);
        const o3 = orientation(c, d, a);
        const o4 = orientation(c, d, b);

        return (
            o1 * o2 < 0 &&
            o3 * o4 < 0
        );

    }


    function containsAllPoints(hull, points) {

        return points.every(point =>
            pointInPolygon(point, hull)
        );

    }


    function pointInPolygon(point, polygon) {

        let inside = false;

        for (
            let i = 0, j = polygon.length - 1;
            i < polygon.length;
            j = i++
        ) {

            const a = polygon[i];
            const b = polygon[j];

            const intersects = (

                (a.y > point.y) !== (b.y > point.y) &&

                point.x <
                ((b.x - a.x) * (point.y - a.y)) /
                (b.y - a.y) +
                a.x

            );

            if (intersects) {
                inside = !inside;
            }

        }

        return inside;

    }


    // ------------------------------------------------------
    // TERRITORY LEGEND
    // ------------------------------------------------------

    const legend = L.control({
        position: "bottomright"
    });

    legend.onAdd = function () {

        const container = L.DomUtil.create(
            "div",
            "genesis-territory-legend"
        );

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

            row.style.cssText = `
                display: flex;
                align-items: center;
                gap: 7px;
                white-space: nowrap;
            `;

            const swatch = document.createElement("span");

            const color =
                TERRITORY_CONFIG.colors[faction] ||
                TERRITORY_CONFIG.fallbackColor;

            swatch.style.cssText = `
                display: inline-block;
                width: 13px;
                height: 13px;
                flex: 0 0 13px;
                background: ${color};
                background: color-mix(in srgb, ${color} 20%, transparent);
                border: 2px solid ${color};
                box-sizing: border-box;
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

    if (legendElement) {
        legendElement.style.display = "none";
    }

    territoryLayer.on("add", () => {

        if (legendElement) {
            legendElement.style.display = "block";
        }

    });

    territoryLayer.on("remove", () => {

        if (legendElement) {
            legendElement.style.display = "none";
        }

    });


    console.log(
        `[Genesis Territories] Generated ${territoryLayer.getLayers().length} territory regions.`
    );

    return territoryLayer;

}
