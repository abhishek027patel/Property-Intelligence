"""Checks on every uploaded file, with the same rules as backend/monolith/src/platform/upload-check.ts: the size, checksum
and real kind must match what was announced, and the virus check must pass (MALWARE_SCANNER=clamav, a ClamAV daemon next
to the services). A check that did not finish is never "clean". The copy in document-service is identical (CI compares)."""
import hashlib
import logging
import os
import socket
import struct
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from .breaker import CircuitBreaker, CircuitOpen
from .storage import ObjectStorage

log = logging.getLogger(__name__)
HEIC = {b"heic", b"heix", b"heim", b"heis", b"hevc", b"hevx", b"mif1", b"msf1"}
VIDEO = {b"isom", *(b"iso%d" % n for n in range(2, 10)), b"mp41", b"mp42", b"avc1", b"dash", b"M4V ", b"M4VH", b"M4VP", b"MSNV"}
PIECE = 64 * 1024


class UploadRefused(Exception):
    def __init__(self, status: int, code: str, title: str, detail: str):
        super().__init__(detail)
        self.status, self.code, self.title, self.detail = status, code, title, detail


def refused(detail: str) -> UploadRefused:
    return UploadRefused(422, "file-refused", "This file cannot be accepted", detail)


def scan_unavailable() -> UploadRefused:
    return UploadRefused(503, "scan-unavailable", "The file could not be checked", "The virus check did not answer. Try again in a minute.")


def media_kind(b: bytes) -> str | None:
    """The kind of a file from its first bytes, whatever its name or sender says (mediaKind in packages/domain)."""
    box, brand = b[4:8], b[8:12]
    if len(b) >= 12 and box == b"ftyp":
        if brand in HEIC:
            return "image/heic"
        return "video/quicktime" if brand == b"qt  " else "video/mp4" if brand in VIDEO or brand[:3] in (b"3gp", b"3g2") else None
    if len(b) >= 12 and box in (b"moov", b"mdat", b"wide", b"free", b"skip"):
        return "video/quicktime"
    if b.startswith(b"\xff\xd8\xff") and len(b) > 3:
        return "image/jpeg"
    if b.startswith(b"\x89PNG\r\n\x1a\n") and len(b) > 8:
        return "image/png"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "image/webp"
    return "application/pdf" if b"%PDF-" in b[:1024] else None


def same_family(real: str, said: str) -> bool:
    """Phones mix up photo formats, and video formats, with each other; never a photo with something else."""
    family = [t if t == "application/pdf" else t.split("/")[0] for t in (real, said)]
    return family[0] == family[1]


class Scanner(Protocol):
    def scan(self, data: bytes) -> str | None:
        """What was found, or None when the file is clean. Raises when the check did not finish."""


BREAKER = CircuitBreaker("Virus check")


class ClamAv:
    """clamd's INSTREAM: each piece with its length before it, then a zero."""

    def __init__(self, host: str, port: int, timeout: float = 45, breaker: CircuitBreaker = BREAKER):
        self.at, self.timeout, self.breaker = (host, port), timeout, breaker

    def scan(self, data: bytes) -> str | None:
        try:
            answer = self.breaker.run(lambda: self._ask(data))
        except (CircuitOpen, OSError) as e:
            raise scan_unavailable() from e
        if answer == "stream: OK":
            return None
        if answer.startswith("stream: ") and answer.endswith(" FOUND"):
            return answer[len("stream: "):-len(" FOUND")][:120]
        log.warning("the virus check could not check a file: %s", answer[:200])
        raise scan_unavailable()

    def _ask(self, data: bytes) -> str:
        with socket.create_connection(self.at, timeout=self.timeout) as s:
            answer = b""
            try:
                s.sendall(b"zINSTREAM\0")
                for i in range(0, len(data), PIECE):
                    piece = data[i:i + PIECE]
                    s.sendall(struct.pack("!I", len(piece)) + piece)
                s.sendall(struct.pack("!I", 0))
            except OSError:
                pass  # a refusal can arrive with a closed connection: its words, when there are any, are read below
            while b"\0" not in answer and len(answer) < 1000 and (part := s.recv(1000)):
                answer += part
            if not answer:
                raise ConnectionError("no answer")
            return answer.replace(b"\0", b"").decode("latin1").strip()


def scanner_from_env() -> Scanner | None:
    name = os.environ.get("MALWARE_SCANNER") or ""
    if name in ("", "off"):
        return None
    if name != "clamav":
        raise RuntimeError(f'MALWARE_SCANNER must be "clamav" or "off", got {name!r}')
    return ClamAv(os.environ.get("CLAMAV_HOST", "localhost"), int(os.environ.get("CLAMAV_PORT", "3310")))


@dataclass(frozen=True)
class Accepted:
    object_key: str
    kind: str
    done: Callable[[], None]


def accept_upload(storage: ObjectStorage, object_key: str, content_type: str, size: int, sha256: str, phone_media: bool = False,
                  scanner: Scanner | None = None) -> Accepted | None:
    """Accepts a file that arrived through a signed link, or None when it has not arrived. The bytes that were checked are
    stored under a new name, because the link still works for some minutes and could replace the first file. A refused file
    is deleted; one that could not be checked stays, so it can be tried again. Call done() once the result is saved."""
    chunks = storage.read(object_key)
    if chunks is None:
        return None
    data = bytearray()
    for chunk in chunks:
        data += chunk
        if len(data) > size:
            break
    if len(data) != size or hashlib.sha256(data).hexdigest() != sha256:
        raise UploadRefused(422, "integrity-check-failed", "Uploaded file does not match", "Size or SHA-256 differs from what was declared. Upload it again.")
    whole = bytes(data)
    try:
        found = scanner.scan(whole) if scanner else None
        if found:
            log.warning("upload refused by the virus check: %s", found)
            raise refused("This file is too large or too deeply packed to check for viruses. Use a simpler copy." if found.startswith("Heuristics.Limits.Exceeded")
                          else "The virus check found a problem in this file. Scan your device, then use a clean copy.")
        kind = media_kind(whole[:1024])
        if kind is None or not (same_family(kind, content_type) if phone_media else kind == content_type):
            raise refused("The file is not a photo, video or PDF as its name says." if phone_media else "The file is not what its name says. Use a PDF, JPG or PNG file.")
    except UploadRefused as e:
        if e.code == "file-refused":
            storage.delete(object_key)
        raise
    checked = f"{object_key}.checked"
    storage.put(checked, kind, whole)
    return Accepted(checked, kind, lambda: storage.delete(object_key))
