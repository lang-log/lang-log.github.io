"""The projection of every map (dist/components/map/), and the top page's map frame.

Projection: Web Mercator (the projection of most web maps), cut at MAX_LAT north and
south, so the whole world is a square WORLD_W wide. x = SCALE * longitude in radians;
north is up (y grows downwards, as in SVG). The scale is in map.json, which
tools/components/map.mjs reads too; that module lays out the maps (the view, the
background, the locator, the points), from points projected here.

Points are Glottolog's representative coordinates (one per record). They are not the area
where a language is spoken.
"""

import json
import math
import subprocess

from locations import ROOT

SCALE = json.loads((ROOT / "tools" / "components" / "map.json").read_text(encoding="utf-8"))[
    "scale"
]
MAX_LAT = math.degrees(math.atan(math.sinh(math.pi)))  # 85.0511..., the square Web Mercator world

WORLD_W = 2 * math.pi * SCALE


def wrap(lon):
    """Longitude in degrees to the range [-180, 180)."""
    return (lon + 180.0) % 360.0 - 180.0


def project(lon, lat):
    """Longitude and latitude in degrees to SVG x, y (origin at 0 degrees, 0 degrees).

    The longitude is not wrapped: 190 lies one tenth of a world east of 170,
    on the copy of the map drawn east of the 180th meridian.
    """
    phi = math.radians(min(max(lat, -MAX_LAT), MAX_LAT))
    return math.radians(lon) * SCALE, -math.log(math.tan(math.pi / 4 + phi / 2)) * SCALE


def unwrap(lons):
    """Shift longitudes by whole turns so the points sit together.

    The points are cut at the widest empty stretch of longitude, so a group
    around the 180th meridian (for example Oceanic) stays in one piece. The
    result is centred on [-180, 180).
    """
    if not lons:
        return []
    s = sorted(wrap(x) for x in lons)
    gaps = [(s[(i + 1) % len(s)] - s[i]) % 360.0 for i in range(len(s))]
    i = max(range(len(s)), key=lambda k: gaps[k])
    cut = s[(i + 1) % len(s)]  # the most western point after the widest gap
    out = [wrap(x) + (360.0 if wrap(x) < cut else 0.0) for x in lons]
    mid = (min(out) + max(out)) / 2
    shift = -360.0 * round(mid / 360.0)
    return [x + shift for x in out]


def project_points(main, context):
    """The points of a record's map in SVG units: `main` and `context` are
    (longitude, latitude, id) of its members and of its sister languoids. The members are
    kept together across the 180th meridian, and each sister is drawn on the copy of the
    world nearest to them (to the sisters themselves when there are no members). Returns
    [x, y, id] lists, for map.mjs."""
    lons = unwrap([lon for lon, _, _ in main])
    near = lons or unwrap([lon for lon, _, _ in context])
    mid = (min(near) + max(near)) / 2 if near else 0.0
    return (
        [[*project(lon, lat), i] for lon, (_, lat, i) in zip(lons, main, strict=True)],
        [[*project(lon - 360.0 * round((lon - mid) / 360.0), lat), i] for lon, lat, i in context],
    )


def world_map(label, attrs, body):
    """The top page's map, which shows the whole world once: its frame around `body`
    (worldMap() in map.mjs)."""
    return subprocess.run(
        ["node", str(ROOT / "tools" / "map_world.mjs"), label, attrs, body],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
