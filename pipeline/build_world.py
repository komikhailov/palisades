import io
import json
import re
import sys
from collections import deque
from pathlib import Path

import numpy as np
import requests
import tifffile
from pyproj import Transformer

# Playable vertical slice: The Village at Palisades Tahoe + KT-22
BBOX_WGS84 = {
    "south": 39.176,
    "west": -120.256,
    "north": 39.202,
    "east": -120.226,
}

TARGET_VERTEX_SPACING_M = 5.0
OUT_DIR = Path(__file__).resolve().parent.parent / "web" / "public" / "data"

USGS_EXPORT_URL = (
    "https://elevation.nationalmap.gov/arcgis/rest/services/"
    "3DEPElevation/ImageServer/exportImage"
)
OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
HEADERS = {"User-Agent": "PalisadesTahoeSim/0.2 (local educational project)"}

to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32610", always_xy=True)


def parse_number(value, default):
    if value is None:
        return default
    match = re.search(r"\d+(?:\.\d+)?", str(value))
    return float(match.group(0)) if match else default


def fetch_usgs_dem(min_e, min_n, max_e, max_n, grid_w, grid_h, min_valid=200.0):
    params = {
        "bbox": f"{min_e},{min_n},{max_e},{max_n}",
        "bboxSR": 32610,
        "imageSR": 32610,
        "size": f"{grid_w},{grid_h}",
        "format": "tiff",
        "pixelType": "F32",
        "interpolation": "RSP_BilinearInterpolation",
        "f": "image",
    }
    resp = requests.get(USGS_EXPORT_URL, params=params, headers=HEADERS, timeout=90)
    resp.raise_for_status()

    elev = tifffile.imread(io.BytesIO(resp.content)).astype(np.float32)
    if elev.ndim == 3:
        elev = elev[:, :, 0]

    valid = np.isfinite(elev) & (elev > min_valid) & (elev < 4500.0)
    if not np.all(valid):
        elev = np.where(valid, elev, float(np.median(elev[valid])))
    return elev


def build_dem():
    min_e, min_n = to_utm.transform(BBOX_WGS84["west"], BBOX_WGS84["south"])
    max_e, max_n = to_utm.transform(BBOX_WGS84["east"], BBOX_WGS84["north"])

    size_x = max_e - min_e
    size_z = max_n - min_n
    origin_e = (min_e + max_e) * 0.5
    origin_n = (min_n + max_n) * 0.5

    grid_w = max(64, min(1024, int(round(size_x / TARGET_VERTEX_SPACING_M)) + 1))
    grid_h = max(64, min(1024, int(round(size_z / TARGET_VERTEX_SPACING_M)) + 1))

    print(f"Fetching playable KT-22 DEM ({grid_w}x{grid_h}, {size_x:.0f}m x {size_z:.0f}m)...")
    elev = fetch_usgs_dem(min_e, min_n, max_e, max_n, grid_w, grid_h, min_valid=500.0)

    min_elev = float(elev.min())
    max_elev = float(elev.max())
    rel_elev = (elev - min_elev).astype(np.float32)
    (OUT_DIR / "heightmap.bin").write_bytes(rel_elev.tobytes())

    meta = {
        "gridW": int(elev.shape[1]),
        "gridH": int(elev.shape[0]),
        "sizeX": round(size_x, 2),
        "sizeZ": round(size_z, 2),
        "originE": round(origin_e, 2),
        "originN": round(origin_n, 2),
        "minElev": round(min_elev, 2),
        "maxElev": round(max_elev, 2),
        "verticalM": round(max_elev - min_elev, 2),
    }
    print(
        f"Saved heightmap.bin | Elev: {min_elev:.0f}m-{max_elev:.0f}m "
        f"({(max_elev - min_elev) * 3.28084:.0f} ft vert)"
    )
    return meta, rel_elev


def build_vista_dem(meta):
    # 64 km x 64 km surrounding basin covering Sierra Crest, all of Lake Tahoe, and Nevada's Carson Range
    origin_e = meta["originE"]
    origin_n = meta["originN"]
    min_e = origin_e - 18000.0
    max_e = origin_e + 46000.0
    min_n = origin_n - 40000.0
    max_n = origin_n + 24000.0

    size_x = max_e - min_e
    size_z = max_n - min_n
    offset_x = (min_e + max_e) * 0.5 - origin_e
    offset_z = -((min_n + max_n) * 0.5 - origin_n)
    grid_w, grid_h = 320, 320

    print(f"Fetching 64 km Lake Tahoe & Carson Range vista DEM ({grid_w}x{grid_h})...")
    elev = fetch_usgs_dem(min_e, min_n, max_e, max_n, grid_w, grid_h, min_valid=200.0)
    h_rows, w_cols = elev.shape

    # Seed flood-fill at the center of Lake Tahoe (39.0968 N, -120.0324 W)
    lake_e, lake_n = to_utm.transform(-120.0324, 39.0968)
    seed_c = int(np.clip(round(((lake_e - min_e) / size_x) * (w_cols - 1)), 2, w_cols - 3))
    seed_r = int(np.clip(round(((max_n - lake_n) / size_z) * (h_rows - 1)), 2, h_rows - 3))

    seed_patch = elev[seed_r - 2 : seed_r + 3, seed_c - 2 : seed_c + 3]
    lake_elev_m = float(np.median(seed_patch))
    if not (1880.0 <= lake_elev_m <= 1915.0):
        lake_elev_m = 1897.5

    # Flood-fill hydro-flattened Lake Tahoe surface without touching Olympic Valley or Carson Valley
    lake_mask = np.zeros((h_rows, w_cols), dtype=np.uint8)
    q = deque([(seed_r, seed_c)])
    lake_mask[seed_r, seed_c] = 1

    while q:
        r, c = q.popleft()
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nr, nc = r + dr, c + dc
            if nr < 0 or nr >= h_rows or nc < 0 or nc >= w_cols:
                continue
            if lake_mask[nr, nc]:
                continue
            wx = min_e + (nc / (w_cols - 1)) * size_x - origin_e
            if wx < 5200.0:
                continue
            if abs(float(elev[nr, nc]) - lake_elev_m) <= 2.4:
                lake_mask[nr, nc] = 1
                q.append((nr, nc))

    lake_pixels = int(lake_mask.sum())
    rel_vista = (elev - meta["minElev"]).astype(np.float32)

    (OUT_DIR / "vista_heightmap.bin").write_bytes(rel_vista.tobytes())
    (OUT_DIR / "vista_lake.bin").write_bytes(lake_mask.tobytes())

    meta["vista"] = {
        "gridW": int(w_cols),
        "gridH": int(h_rows),
        "sizeX": round(size_x, 2),
        "sizeZ": round(size_z, 2),
        "offsetX": round(offset_x, 2),
        "offsetZ": round(offset_z, 2),
        "lakeElevM": round(lake_elev_m, 2),
        "lakeY": round(lake_elev_m - meta["minElev"], 2),
        "lakePixels": lake_pixels,
    }
    print(
        f"Saved vista_heightmap.bin & vista_lake.bin | "
        f"Lake Tahoe: {lake_elev_m:.1f}m ({lake_elev_m * 3.28084:.0f} ft, {lake_pixels:,} water cells) | "
        f"Carson Range max: {float(elev.max()) * 3.28084:.0f} ft"
    )


def sample_height(meta, elev, x, z):
    u = np.clip((x + meta["sizeX"] * 0.5) / meta["sizeX"], 0.0, 1.0)
    v = np.clip((z + meta["sizeZ"] * 0.5) / meta["sizeZ"], 0.0, 1.0)
    c = int(round(u * (meta["gridW"] - 1)))
    r = int(round(v * (meta["gridH"] - 1)))
    return float(elev[r, c])


def fetch_osm():
    b = f'{BBOX_WGS84["south"]},{BBOX_WGS84["west"]},{BBOX_WGS84["north"]},{BBOX_WGS84["east"]}'
    query = f"""
    [out:json][timeout:45];
    (
      way["piste:type"]({b});
      way["aerialway"]({b});
      way["building"]({b});
    );
    out body geom;
    """
    last_err = None
    for url in OVERPASS_URLS:
        try:
            print(f"Querying Overpass ({url})...")
            resp = requests.post(url, data={"data": query}, headers=HEADERS, timeout=60)
            resp.raise_for_status()
            data = resp.json()
            elements = data.get("elements", [])
            if data.get("remark") and not elements:
                raise RuntimeError(f"Overpass remark: {data['remark']}")
            if not elements:
                raise RuntimeError("Server returned 0 elements")
            print(f"Downloaded {len(elements)} raw map objects!")
            return data
        except Exception as exc:
            print(f"  Mirror failed ({exc}), trying next...")
            last_err = exc
    raise RuntimeError(f"All Overpass endpoints failed: {last_err}")


def to_local_xz(meta, geom):
    pts = []
    for node in geom:
        e, n = to_utm.transform(node["lon"], node["lat"])
        x = round(e - meta["originE"], 2)
        z = round(-(n - meta["originN"]), 2)
        pts.append([x, z])
    return pts


def in_bounds(meta, pts):
    hx, hz = meta["sizeX"] * 0.5, meta["sizeZ"] * 0.5
    return any(-hx <= x <= hx and -hz <= z <= hz for x, z in pts)


def build_osm(meta, elev, force_refresh=False):
    world_path = OUT_DIR / "world.json"
    if not force_refresh and world_path.exists():
        try:
            existing = json.loads(world_path.read_text())
            if existing.get("lifts") and existing.get("runs"):
                print(
                    f"Keeping existing world.json | Runs: {len(existing['runs'])}, "
                    f"Lifts: {len(existing['lifts'])}, Buildings: {len(existing['buildings'])} "
                    f"(pass --refresh-osm to re-download)"
                )
                return
        except Exception:
            pass

    raw = fetch_osm()
    runs, lifts, buildings = [], [], []
    lift_types = {
        "chair_lift", "gondola", "cable_car", "funitel",
        "mixed_lift", "drag_lift", "platter", "magic_carpet", "t-bar", "j-bar",
    }

    for el in raw.get("elements", []):
        if el.get("type") != "way" or "geometry" not in el:
            continue
        tags = el.get("tags", {})
        pts = to_local_xz(meta, el["geometry"])
        if len(pts) < 2 or not in_bounds(meta, pts):
            continue

        if tags.get("piste:type") in {"downhill", "freeride"}:
            runs.append({
                "id": el["id"],
                "name": tags.get("name", "Unnamed Run"),
                "difficulty": tags.get("piste:difficulty", "intermediate"),
                "grooming": tags.get("piste:grooming", ""),
                "points": pts,
            })
        elif tags.get("aerialway") in lift_types:
            h_start = sample_height(meta, elev, pts[0][0], pts[0][1])
            h_end = sample_height(meta, elev, pts[-1][0], pts[-1][1])
            if h_start > h_end:
                pts.reverse()
            lifts.append({
                "id": el["id"],
                "name": tags.get("name", "Unnamed Lift"),
                "type": tags["aerialway"],
                "occupancy": int(parse_number(tags.get("aerialway:occupancy"), 4)),
                "points": pts,
            })
        elif "building" in tags and len(pts) >= 4:
            levels = parse_number(tags.get("building:levels"), 2.0)
            height = parse_number(tags.get("height"), levels * 4.0)
            buildings.append({
                "id": el["id"],
                "name": tags.get("name", ""),
                "height": round(max(4.0, min(height, 28.0)), 1),
                "points": pts,
            })

    world = {"runs": runs, "lifts": lifts, "buildings": buildings, "forests": []}
    world_path.write_text(json.dumps(world))
    print(
        f"Saved world.json | Runs: {len(runs)}, Lifts: {len(lifts)}, "
        f"Buildings: {len(buildings)}"
    )


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    refresh_osm = "--refresh-osm" in sys.argv
    meta, elev = build_dem()
    build_vista_dem(meta)
    (OUT_DIR / "meta.json").write_text(json.dumps(meta, indent=2))
    build_osm(meta, elev, force_refresh=refresh_osm)


if __name__ == "__main__":
    main()
