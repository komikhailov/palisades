import asyncio
import json
import os
import random
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

WEB_DIR = Path(__file__).resolve().parent / "web"

# Vibrant ski-suit color combos assigned randomly as players join
OUTFIT_PALETTE = [
    {"jacket": "#ff4d6d", "pants": "#1e293b", "helmet": "#fff1f2", "accent": "#fda4af"},
    {"jacket": "#06b6d4", "pants": "#0f172a", "helmet": "#ecfeff", "accent": "#67e8f9"},
    {"jacket": "#84cc16", "pants": "#1e293b", "helmet": "#f7fee7", "accent": "#bef264"},
    {"jacket": "#a855f7", "pants": "#1e1b4b", "helmet": "#faf5ff", "accent": "#d8b4fe"},
    {"jacket": "#f59e0b", "pants": "#1c1917", "helmet": "#fffbeb", "accent": "#fcd34d"},
    {"jacket": "#ec4899", "pants": "#1f2937", "helmet": "#fdf2f8", "accent": "#f9a8d4"},
    {"jacket": "#10b981", "pants": "#0f172a", "helmet": "#ecfdf5", "accent": "#6ee7b7"},
    {"jacket": "#3b82f6", "pants": "#172554", "helmet": "#eff6ff", "accent": "#93c5fd"},
    {"jacket": "#f97316", "pants": "#1e293b", "helmet": "#fff7ed", "accent": "#fdba74"},
    {"jacket": "#14b8a6", "pants": "#134e4a", "helmet": "#f0fdfa", "accent": "#5eead4"},
    {"jacket": "#eab308", "pants": "#1e293b", "helmet": "#fefce8", "accent": "#fde047"},
    {"jacket": "#6366f1", "pants": "#1e1b4b", "helmet": "#eef2ff", "accent": "#a5b4fc"},
]

players: dict[str, dict] = {}
sockets: dict[str, WebSocket] = {}


def pick_random_outfit() -> dict:
    used = {p["colors"]["jacket"] for p in players.values()}
    available = [c for c in OUTFIT_PALETTE if c["jacket"] not in used]
    return dict(random.choice(available or OUTFIT_PALETTE))


def serialize_players() -> list[dict]:
    return [
        {
            "id": pid,
            "name": p["name"],
            "colors": p["colors"],
            "x": p["x"],
            "y": p["y"],
            "z": p["z"],
            "yaw": p["yaw"],
            "slopePitch": p["slopePitch"],
            "lean": p["lean"],
            "bodyYaw": p["bodyYaw"],
            "airPitch": p["airPitch"],
            "airSpin": p["airSpin"],
            "state": p["state"],
            "gear": p["gear"],
            "score": p["score"],
            "fireLevel": p["fireLevel"],
            "isSwitch": p["isSwitch"],
            "run": p["run"],
        }
        for pid, p in players.items()
    ]


async def broadcast(payload: dict, exclude_id: Optional[str] = None) -> None:
    if not sockets:
        return
    text = json.dumps(payload, separators=(",", ":"))
    dead = []
    for pid, ws in list(sockets.items()):
        if pid == exclude_id:
            continue
        try:
            await ws.send_text(text)
        except Exception:
            dead.append(pid)
    for pid in dead:
        sockets.pop(pid, None)
        players.pop(pid, None)


async def snapshot_loop() -> None:
    while True:
        await asyncio.sleep(0.066)  # ~15 Hz state sync
        if sockets:
            await broadcast({"type": "snapshot", "players": serialize_players()})


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(snapshot_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="Palisades Tahoe Multiplayer", lifespan=lifespan)


@app.middleware("http")
async def no_cache_js_html(request, call_next):
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.endswith((".html", ".js")):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
async def health():
    return {"ok": True, "players": len(players)}


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    pid = uuid.uuid4().hex[:8]
    joined = False

    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)
            mtype = msg.get("type")

            if mtype == "join" and not joined:
                name = str(msg.get("name", "")).strip()[:18] or f"Rider {pid[:4].upper()}"
                colors = pick_random_outfit()
                players[pid] = {
                    "name": name,
                    "colors": colors,
                    "x": float(msg.get("x", 0)),
                    "y": float(msg.get("y", 0)),
                    "z": float(msg.get("z", 0)),
                    "yaw": float(msg.get("yaw", 0)),
                    "slopePitch": 0.0,
                    "lean": 0.0,
                    "bodyYaw": 0.0,
                    "airPitch": 0.0,
                    "airSpin": 0.0,
                    "state": "SKIING",
                    "gear": "skis",
                    "score": 0,
                    "fireLevel": 0,
                    "isSwitch": False,
                    "run": "Siberia Ridge",
                }
                sockets[pid] = ws
                joined = True

                await ws.send_text(
                    json.dumps(
                        {
                            "type": "welcome",
                            "id": pid,
                            "name": name,
                            "colors": colors,
                            "players": serialize_players(),
                        },
                        separators=(",", ":"),
                    )
                )
                await broadcast(
                    {"type": "join_notice", "id": pid, "name": name, "colors": colors},
                    exclude_id=pid,
                )

            elif mtype == "state" and joined and pid in players:
                p = players[pid]
                p["x"] = round(float(msg.get("x", p["x"])), 2)
                p["y"] = round(float(msg.get("y", p["y"])), 2)
                p["z"] = round(float(msg.get("z", p["z"])), 2)
                p["yaw"] = round(float(msg.get("yaw", p["yaw"])), 3)
                p["slopePitch"] = round(float(msg.get("slopePitch", 0)), 3)
                p["lean"] = round(float(msg.get("lean", 0)), 3)
                p["bodyYaw"] = round(float(msg.get("bodyYaw", 0)), 3)
                p["airPitch"] = round(float(msg.get("airPitch", 0)), 3)
                p["airSpin"] = round(float(msg.get("airSpin", 0)), 3)
                p["state"] = str(msg.get("state", "SKIING"))[:16]
                p["gear"] = str(msg.get("gear", "skis"))[:16]
                p["score"] = max(0, int(msg.get("score", 0)))
                p["fireLevel"] = max(0, min(3, int(msg.get("fireLevel", 0))))
                p["isSwitch"] = bool(msg.get("isSwitch", False))
                p["run"] = str(msg.get("run", ""))[:40]

            elif mtype == "snowball" and joined:
                await broadcast(
                    {
                        "type": "snowball",
                        "from": pid,
                        "ox": float(msg.get("ox", 0)),
                        "oy": float(msg.get("oy", 0)),
                        "oz": float(msg.get("oz", 0)),
                        "dx": float(msg.get("dx", 0)),
                        "dy": float(msg.get("dy", 0)),
                        "dz": float(msg.get("dz", 0)),
                        "vx": float(msg.get("vx", 0)),
                        "vy": float(msg.get("vy", 0)),
                        "vz": float(msg.get("vz", 0)),
                    },
                    exclude_id=pid,
                )

    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        sockets.pop(pid, None)
        removed = players.pop(pid, None)
        if removed:
            await broadcast(
                {"type": "leave_notice", "id": pid, "name": removed["name"]},
                exclude_id=pid,
            )


app.mount("/", StaticFiles(directory=str(WEB_DIR), html=True), name="static")

if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("server:app", host="0.0.0.0", port=port)
