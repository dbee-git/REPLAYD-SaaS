"""Storage abstraction: Cloudflare R2 (S3-compatible) or local disk.

R2 mode is on only when R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
and an endpoint (R2_ENDPOINT_URL or R2_ACCOUNT_ID) are all set. Otherwise
files live under DATA_DIR on local disk (dev fallback). Endpoints only see
keys like "uploads/<id>_<name>" / "clips/<id>.mp4" plus this interface.
"""
from __future__ import annotations

import os
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol


class Storage(Protocol):
    name: str

    def put_file(self, local_path: Path, key: str, content_type: str = "video/mp4") -> None: ...
    def download_to(self, key: str, dest: Path) -> Path: ...
    def download_url(self, key: str, filename: str, expires: int = 3600) -> str | None: ...
    def delete(self, key: str) -> None: ...
    def exists(self, key: str) -> bool: ...
    def list_old(self, prefix: str, cutoff_ts: float) -> list[str]: ...


class LocalStorage:
    name = "local"

    def __init__(self, root: Path):
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if not str(p).startswith(str(self.root.resolve())):
            raise ValueError("Invalid storage key")
        return p

    def put_file(self, local_path: Path, key: str, content_type: str = "video/mp4") -> None:
        dest = self._path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if Path(local_path).resolve() != dest:
            shutil.copyfile(local_path, dest)

    def download_to(self, key: str, dest: Path) -> Path:
        src = self._path(key)
        if not src.is_file():
            raise FileNotFoundError(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if src.resolve() != Path(dest).resolve():
            shutil.copyfile(src, dest)
        return dest

    def download_url(self, key: str, filename: str, expires: int = 3600) -> str | None:
        return None  # served by the API via FileResponse in local mode

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)

    def exists(self, key: str) -> bool:
        return self._path(key).is_file()

    def list_old(self, prefix: str, cutoff_ts: float) -> list[str]:
        folder = self._path(prefix)
        if not folder.is_dir():
            return []
        return [f"{prefix}/{f.name}" for f in folder.iterdir()
                if f.is_file() and f.stat().st_mtime < cutoff_ts]


class R2Storage:
    name = "r2"

    def __init__(self, bucket: str, endpoint_url: str,
                 access_key_id: str, secret_access_key: str, client=None):
        self.bucket = bucket
        if client is not None:
            self.client = client
        else:
            import boto3  # imported lazily so local mode needs no AWS stack

            self.client = boto3.client(
                "s3", endpoint_url=endpoint_url,
                aws_access_key_id=access_key_id,
                aws_secret_access_key=secret_access_key,
                region_name="auto",
            )

    def put_file(self, local_path: Path, key: str, content_type: str = "video/mp4") -> None:
        self.client.upload_file(str(local_path), self.bucket, key,
                                ExtraArgs={"ContentType": content_type})

    def download_to(self, key: str, dest: Path) -> Path:
        dest.parent.mkdir(parents=True, exist_ok=True)
        self.client.download_file(self.bucket, key, str(dest))
        return dest

    def download_url(self, key: str, filename: str, expires: int = 3600) -> str | None:
        return self.client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket, "Key": key,
                    "ResponseContentDisposition": f'attachment; filename="{filename}"',
                    "ResponseContentType": "video/mp4"},
            ExpiresIn=expires,
        )

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)

    def exists(self, key: str) -> bool:
        try:
            self.client.head_object(Bucket=self.bucket, Key=key)
            return True
        except Exception:
            return False

    def list_old(self, prefix: str, cutoff_ts: float) -> list[str]:
        cutoff = datetime.fromtimestamp(cutoff_ts, tz=timezone.utc)
        keys: list[str] = []
        paginator = self.client.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix + "/"):
            for obj in page.get("Contents", []):
                if obj["LastModified"] < cutoff:
                    keys.append(obj["Key"])
        return keys


def r2_configured() -> bool:
    return bool(
        os.environ.get("R2_BUCKET")
        and os.environ.get("R2_ACCESS_KEY_ID")
        and os.environ.get("R2_SECRET_ACCESS_KEY")
        and (os.environ.get("R2_ENDPOINT_URL") or os.environ.get("R2_ACCOUNT_ID"))
    )


def get_storage(data_dir: Path) -> Storage:
    if r2_configured():
        endpoint = os.environ.get("R2_ENDPOINT_URL") or (
            f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com"
        )
        return R2Storage(
            bucket=os.environ["R2_BUCKET"], endpoint_url=endpoint,
            access_key_id=os.environ["R2_ACCESS_KEY_ID"],
            secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        )
    return LocalStorage(data_dir)
