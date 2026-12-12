"""A small WebSocket (RFC 6455) server side, enough for Katib's page.

Only what the page needs: text messages (also in several fragments),
ping/pong and close. Written with the standard library so that
`pip install alkatib` pulls in nothing else.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import struct

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_MESSAGE = 64 * 1024 * 1024  # a whole file can be sent in one message


def accept_key(key: str) -> str:
    return base64.b64encode(hashlib.sha1((key + GUID).encode("ascii")).digest()).decode("ascii")


class Closed(Exception):
    pass


class WebSocket:
    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        self.reader = reader
        self.writer = writer
        self.closed = False
        self._lock = asyncio.Lock()

    async def _frame(self) -> tuple[bool, int, bytes]:
        head = await self.reader.readexactly(2)
        fin = bool(head[0] & 0x80)
        opcode = head[0] & 0x0F
        masked = bool(head[1] & 0x80)
        length = head[1] & 0x7F
        if length == 126:
            (length,) = struct.unpack("!H", await self.reader.readexactly(2))
        elif length == 127:
            (length,) = struct.unpack("!Q", await self.reader.readexactly(8))
        if length > MAX_MESSAGE:
            raise Closed("message too large")
        if not masked:
            raise Closed("client frames must be masked")
        mask = await self.reader.readexactly(4)
        raw = await self.reader.readexactly(length)
        if not length:
            return fin, opcode, b""
        key = (mask * (length // 4 + 1))[:length]
        data = (int.from_bytes(raw, "big") ^ int.from_bytes(key, "big")).to_bytes(length, "big")
        return fin, opcode, data

    async def receive(self) -> str:
        """The next text message; raises Closed when the page goes away."""
        parts: list[bytes] = []
        size = 0
        try:
            while True:
                fin, opcode, data = await self._frame()
                if opcode == 0x8:  # close
                    await self._send(0x8, data[:2])
                    raise Closed("closed by the page")
                if opcode == 0x9:  # ping
                    await self._send(0xA, data)
                    continue
                if opcode == 0xA:  # pong
                    continue
                if opcode in (0x1, 0x2, 0x0):
                    parts.append(data)
                    size += len(data)
                    if size > MAX_MESSAGE:
                        raise Closed("message too large")
                    if fin:
                        return b"".join(parts).decode("utf-8")
                    continue
                raise Closed(f"unknown opcode {opcode}")
        except (asyncio.IncompleteReadError, ConnectionError) as e:
            self.closed = True
            raise Closed(str(e)) from e

    async def _send(self, opcode: int, payload: bytes) -> None:
        if self.closed:
            return
        n = len(payload)
        if n < 126:
            head = struct.pack("!BB", 0x80 | opcode, n)
        elif n < 65536:
            head = struct.pack("!BBH", 0x80 | opcode, 126, n)
        else:
            head = struct.pack("!BBQ", 0x80 | opcode, 127, n)
        async with self._lock:
            try:
                self.writer.write(head + payload)
                await self.writer.drain()
            except (ConnectionError, RuntimeError):
                self.closed = True

    async def send(self, text: str) -> None:
        await self._send(0x1, text.encode("utf-8"))

    async def close(self) -> None:
        await self._send(0x8, struct.pack("!H", 1000))
        self.closed = True
        try:
            self.writer.close()
        except Exception:
            pass
