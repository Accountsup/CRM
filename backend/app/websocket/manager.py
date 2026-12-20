from typing import Dict
from fastapi import WebSocket


class DeviceConnectionManager:
    """Manages active WebSocket connections for paired Android devices."""

    def __init__(self):
        # Maps user_id -> {device_id: WebSocket}
        self.active_connections: Dict[int, Dict[int, WebSocket]] = {}

    async def connect(self, user_id: int, device_id: int, websocket: WebSocket):
        await websocket.accept()
        if user_id not in self.active_connections:
            self.active_connections[user_id] = {}
        self.active_connections[user_id][device_id] = websocket

    def disconnect(self, user_id: int, device_id: int, websocket: WebSocket | None = None):
        if user_id in self.active_connections:
            if websocket is not None:
                current = self.active_connections[user_id].get(device_id)
                if current is not websocket:
                    # A newer WebSocket connection has already replaced this one.
                    return
            self.active_connections[user_id].pop(device_id, None)
            if not self.active_connections[user_id]:
                del self.active_connections[user_id]

    def is_user_online(self, user_id: int) -> bool:
        return user_id in self.active_connections and len(self.active_connections[user_id]) > 0

    def get_online_device_id(self, user_id: int) -> int | None:
        devices = self.active_connections.get(user_id)
        if not devices:
            return None
        return next(iter(devices.keys()))

    async def send_call_request(self, user_id: int, payload: dict) -> int | None:
        """Send a CALL_REQUEST event to the user's connected Android device.
        Returns the device_id if delivered, or None if offline/failed."""
        devices = self.active_connections.get(user_id)
        if not devices:
            return None
        for device_id, ws in list(devices.items()):
            try:
                await ws.send_json(payload)
                return device_id
            except Exception:
                self.disconnect(user_id, device_id)
        return None


manager = DeviceConnectionManager()
