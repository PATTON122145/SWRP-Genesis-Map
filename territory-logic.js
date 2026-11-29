/*
    GENESIS GALACTIC MAP
    TERRITORY LOGIC ENGINE

    Responsibilities:
    - Find assigned systems in the galaxy database.
    - Generate small, organic territory shapes around them.
    - Merge overlapping territories belonging to the same faction.
    - Keep rival faction territories from overlapping.
    - Cut neutral systems out of territory borders.
    - Convert the resulting geometry into Leaflet layers.

    Dependency:
    Turf.js 7.x must be loaded before this file.
*/

(function () {
    "use strict";

    // --------------------------------------------------
    // SETTINGS
    // --------------------------------------------------

    const TERRITORY_SETTINGS = {
        // Radius of the initial territory around each assigned system.
        territoryRadius: 145,

        // How far territory must stay away from neutral systems.
        neutralBuffer: 65,

        // Number of points used to draw each organic circle.
        circleSteps: 72,

        // Small, smooth variation in the territory outline.
        organicVariation: 0.035,

        // Territory appearance.
        fillOpacity: 0.16,
        lineOpacity: 0.85,
        lineWeight: 2.5,

        // Whether neutral systems should be excluded.
        excludeNeutralSystems: true,

        // Whether rival faction boundaries should be separated.
        separateRivalFactions: true
    };


    // --------------------------------------------------
    // VALIDATION
    // --------------------------------------------------

    function validateDependencies() {
        if (typeof L === "undefined") {
            throw new Error(
                "Territory Logic: Leaflet has not been loaded."
            );
        }

        if (typeof turf === "undefined") {
            throw new Error(
                "Territory Logic: Turf.js has not been loaded. " +
                "Add the Turf.js script before territory-logic.js."
            );
        }
    }


    // --------------------------------------------------
    // BASIC HELPERS
    // --------------------------------------------------

    function distanceBetween(a, b) {
        const dx = a.x - b.x;
        const dy = a.y - b.y;

        return Math.sqrt(dx * dx + dy * dy);
    }


    function closeRing(points) {
        if (points.length < 3) {
            return null;
        }

        const ring = points.map(point => [
            point[0],
            point[1]
        ]);

        const first = ring[0];
        const last = ring[ring.length - 1];

        if (
            first[0] !== last[0] ||
            first[1] !== last[1]
        ) {
            ring.push([first[0], first[1]]);
        }

        return ring;
    }


    function makeFeature(points) {
        const ring = closeRing(points);

        if (!ring || ring.length < 4) {
            return null;
        }

        return turf.polygon([ring]);
    }


    // --------------------------------------------------
    // ORGANIC CIRCLE GENERATION
    // --------------------------------------------------

    function createOrganicCircle(system, radius, factionIndex) {
        const points = [];
        const steps = TERRITORY_SETTINGS.circleSteps;
        const variation = TERRITORY_SETTINGS.organicVariation;

        for (let i = 0; i < steps; i++) {
            const angle = (Math.PI * 2 * i) / steps;

            // Broad, low-frequency variations.
            // These keep the outline organic without creating spikes.
            const wave =
                Math.sin(angle * 3 + factionIndex * 0.7) * 0.45 +
                Math.sin(angle * 5 + factionIndex * 1.3) * 0.30 +
                Math.cos(angle * 2 + factionIndex * 0.4) * 0.25;

            const adjustedRadius =
                radius * (1 + wave * variation);

            const x =
                system.x + Math.cos(angle) * adjustedRadius;

            const y =
                system.y + Math.sin(angle) * adjustedRadius;

            points.push([x, y]);
        }

        return makeFeature(points);
    }


    // --------------------------------------------------
    // RIVAL BORDER CLIPPING
    // --------------------------------------------------

    /*
        Clips a polygon so that its points remain closer to
        its own system than to a rival system.

        This creates a natural dividing line halfway between
        rival systems, rather than allowing their territories
        to overlap.
    */

    function clipAgainstRival(points, ownSystem, rivalSystem) {
        if (points.length < 3) {
            return [];
        }

        const sx = ownSystem.x;
        const sy = ownSystem.y;

        const rx = rivalSystem.x;
        const ry = rivalSystem.y;

        const dx = rx - sx;
        const dy = ry - sy;

        const limit =
            (rx * rx + ry * ry - sx * sx - sy * sy) / 2;

        function isInside(point) {
            return (
                dx * point[0] + dy * point[1] <= limit
            );
        }

        function intersection(a, b) {
            const denominator =
                dx * (b[0] - a[0]) +
                dy * (b[1] - a[1]);

            if (Math.abs(denominator) < 0.000001) {
                return b;
            }

            const t =
                (limit - dx * a[0] - dy * a[1]) /
                denominator;

            return [
                a[0] + t * (b[0] - a[0]),
                a[1] + t * (b[1] - a[1])
            ];
        }

        const output = [];

        let previous = points[points.length - 1];
        let previousInside = isInside(previous);

        for (const current of points) {
            const currentInside = isInside(current);

            if (currentInside) {
                if (!previousInside) {
                    output.push(
                        intersection(previous, current)
                    );
                }

                output.push(current);
            } else if (previousInside) {
                output.push(
                    intersection(previous, current)
                );
            }

            previous = current;
            previousInside = currentInside;
        }

        return output;
    }


    function clipFeatureAgainstRivals(
        feature,
        ownSystem,
        rivalSystems
    ) {
        let points = feature.geometry.coordinates[0].slice(0, -1);

        for (const rival of rivalSystems) {
            points = clipAgainstRival(
                points,
                ownSystem,
                rival
            );

            if (points.length < 3) {
                return null;
            }
        }

        return makeFeature(points);
    }


    // --------------------------------------------------
    // POLYGON OPERATIONS
    // --------------------------------------------------

    function unionFeatures(features) {
        const validFeatures = features.filter(Boolean);

        if (validFeatures.length === 0) {
            return null;
        }

        if (validFeatures.length === 1) {
            return validFeatures[0];
        }

        return turf.union(
            turf.featureCollection(validFeatures)
        );
    }


    function subtractNeutralSystems(
        territoryFeature,
        neutralSystems,
        assignedSystems
    ) {
        if (!territoryFeature) {
            return null;
        }

        if (!TERRITORY_SETTINGS.excludeNeutralSystems) {
            return territoryFeature;
        }

        const nearbyNeutralFeatures = [];

        for (const neutral of neutralSystems) {
            // Only process neutral systems close enough to
            // potentially affect the territory.
            const nearby = assignedSystems.some(assigned => {
                return (
                    distanceBetween(neutral, assigned) <=
                    TERRITORY_SETTINGS.territoryRadius +
                    TERRITORY_SETTINGS.neutralBuffer
                );
            });

            if (!nearby) {
                continue;
            }

            const neutralCircle = createOrganicCircle(
                neutral,
                TERRITORY_SETTINGS.neutralBuffer,
                0
            );

            if (neutralCircle) {
                nearbyNeutralFeatures.push(neutralCircle);
            }
        }

        if (nearbyNeutralFeatures.length === 0) {
            return territoryFeature;
        }

        const neutralUnion = unionFeatures(
            nearbyNeutralFeatures
        );

        if (!neutralUnion) {
            return territoryFeature;
        }

        return turf.difference(
            turf.featureCollection([
                territoryFeature,
                neutralUnion
            ])
        );
    }


    // --------------------------------------------------
    // LEAFLET CONVERSION
    // --------------------------------------------------

    function coordinatesToLeaflet(rings) {
        return rings.map(ring => {
            return ring.map(point => [
                point[1],
                point[0]
            ]);
        });
    }


    function addGeoJSONToLayer(
        layerGroup,
        feature,
        faction
    ) {
        if (!feature || !feature.geometry) {
            return;
        }

        const style = {
            color: faction.color,
            weight: TERRITORY_SETTINGS.lineWeight,
            opacity: TERRITORY_SETTINGS.lineOpacity,
            fillColor: faction.color,
            fillOpacity: TERRITORY_SETTINGS.fillOpacity,
            lineJoin: "round",
            lineCap: "round",
            interactive: false
        };

        const geometry = feature.geometry;

        if (geometry.type === "Polygon") {
            const rings = coordinatesToLeaflet(
                geometry.coordinates
            );

            L.polygon(rings, style).addTo(layerGroup);
        }

        if (geometry.type === "MultiPolygon") {
            for (const polygonCoordinates of geometry.coordinates) {
                const rings = coordinatesToLeaflet(
                    polygonCoordinates
                );

                L.polygon(rings, style).addTo(layerGroup);
            }
        }
    }


    // --------------------------------------------------
    // MAIN TERRITORY GENERATOR
    // --------------------------------------------------

    function initializeTerritories(map, systems, territoryGroups) {
        validateDependencies();

        if (!Array.isArray(systems)) {
            throw new Error(
                "Territory Logic: The systems database must be an array."
            );
        }

        if (!Array.isArray(territoryGroups)) {
            throw new Error(
                "Territory Logic: territoryGroups must be an array."
            );
        }

        const territoryLayer = L.layerGroup();

        // Look up systems by their exact database names.
        const systemLookup = new Map();

        for (const system of systems) {
            if (
                system &&
                typeof system.name === "string" &&
                Number.isFinite(Number(system.x)) &&
                Number.isFinite(Number(system.y))
            ) {
                systemLookup.set(system.name, {
                    ...system,
                    x: Number(system.x),
                    y: Number(system.y)
                });
            }
        }

        // Resolve all configured faction assignments.
        const resolvedFactions = territoryGroups.map(group => {
            const factionSystems = [];

            for (const systemName of group.systems || []) {
                const system = systemLookup.get(systemName);

                if (!system) {
                    console.warn(
                        `Territory Logic: "${systemName}" was not found in database.js.`
                    );

                    continue;
                }

                factionSystems.push(system);
            }

            return {
                name: group.name,
                color: group.color,
                systems: factionSystems
            };
        });

        // Every system assigned to a faction is considered affiliated.
        const assignedNames = new Set();

        for (const faction of resolvedFactions) {
            for (const system of faction.systems) {
                assignedNames.add(system.name);
            }
        }

        // Anything not assigned to a territory is treated as neutral.
        const neutralSystems = systems
            .filter(system => {
                return (
                    system &&
                    !assignedNames.has(system.name) &&
                    Number.isFinite(Number(system.x)) &&
                    Number.isFinite(Number(system.y))
                );
            })
            .map(system => ({
                ...system,
                x: Number(system.x),
                y: Number(system.y)
            }));


        // --------------------------------------------------
        // BUILD EACH FACTION'S TERRITORY
        // --------------------------------------------------

        resolvedFactions.forEach((faction, factionIndex) => {
            if (faction.systems.length === 0) {
                return;
            }

            const factionFeatures = [];

            for (const system of faction.systems) {
                let feature = createOrganicCircle(
                    system,
                    TERRITORY_SETTINGS.territoryRadius,
                    factionIndex
                );

                if (!feature) {
                    continue;
                }

                // Find all systems belonging to rival factions.
                const rivalSystems = [];

                if (TERRITORY_SETTINGS.separateRivalFactions) {
                    for (const otherFaction of resolvedFactions) {
                        if (otherFaction.name === faction.name) {
                            continue;
                        }

                        rivalSystems.push(
                            ...otherFaction.systems
                        );
                    }

                    feature = clipFeatureAgainstRivals(
                        feature,
                        system,
                        rivalSystems
                    );
                }

                if (feature) {
                    factionFeatures.push(feature);
                }
            }

            // Merge all touching or overlapping areas of this faction.
            let factionTerritory = unionFeatures(
                factionFeatures
            );

            if (!factionTerritory) {
                return;
            }

            // Cut neutral systems out of the merged territory.
            factionTerritory = subtractNeutralSystems(
                factionTerritory,
                neutralSystems,
                faction.systems
            );

            if (!factionTerritory) {
                return;
            }

            addGeoJSONToLayer(
                territoryLayer,
                factionTerritory,
                faction
            );
        });

        return territoryLayer;
    }


    // Expose the initializer to the main map script.
    window.initializeTerritories = initializeTerritories;

})();
