from datetime import datetime, timedelta, timezone
from pathlib import Path

from backend import storage as storage_mod
from backend.storage import LocalStorage, R2Storage


class FakeS3:
    def __init__(self):
        self.objects = {}  # (bucket,key) -> bytes
        self.uploaded = []
        self.deleted = []

    def upload_file(self, filename, bucket, key, ExtraArgs=None):
        self.objects[(bucket, key)] = Path(filename).read_bytes()
        self.uploaded.append((bucket, key, ExtraArgs))

    def download_file(self, bucket, key, filename):
        Path(filename).write_bytes(self.objects[(bucket, key)])

    def generate_presigned_url(self, op, Params=None, ExpiresIn=None):
        assert op == "get_object"
        return f"https://r2.example/{Params['Bucket']}/{Params['Key']}?exp={ExpiresIn}"

    def delete_object(self, Bucket, Key):
        self.deleted.append((Bucket, Key))
        self.objects.pop((Bucket, Key), None)

    def head_object(self, Bucket, Key):
        if (Bucket, Key) not in self.objects:
            raise Exception("404")
        return {}

    def get_paginator(self, name):
        assert name == "list_objects_v2"
        objects = self.objects

        class Paginator:
            def paginate(self, Bucket, Prefix):
                now = datetime.now(timezone.utc)
                contents = [
                    {"Key": k, "LastModified": now - timedelta(days=2)}
                    for (b, k) in objects if b == Bucket and k.startswith(Prefix)
                ]
                yield {"Contents": contents}
        return Paginator()


def test_local_storage_roundtrip(tmp_path):
    store = LocalStorage(tmp_path)
    src = tmp_path / "src.mp4"
    src.write_bytes(b"video-bytes")
    store.put_file(src, "uploads/a.mp4")
    assert store.exists("uploads/a.mp4")
    assert store.download_url("uploads/a.mp4", "a.mp4") is None
    dest = tmp_path / "out.mp4"
    store.download_to("uploads/a.mp4", dest)
    assert dest.read_bytes() == b"video-bytes"
    store.delete("uploads/a.mp4")
    assert not store.exists("uploads/a.mp4")


def test_local_storage_rejects_traversal(tmp_path):
    store = LocalStorage(tmp_path)
    try:
        store.put_file(tmp_path / "x", "../evil.mp4")
        raise AssertionError("traversal not rejected")
    except ValueError:
        pass


def test_r2_storage_with_mocked_s3(tmp_path):
    fake = FakeS3()
    store = R2Storage("bucket1", "https://acct.r2.cloudflarestorage.com",
                      "ak", "sk", client=fake)
    src = tmp_path / "clip.mp4"
    src.write_bytes(b"clip-bytes")
    store.put_file(src, "clips/c1.mp4")
    assert fake.uploaded[0][0:2] == ("bucket1", "clips/c1.mp4")
    assert store.exists("clips/c1.mp4")
    url = store.download_url("clips/c1.mp4", "replayd-c1.mp4")
    assert url.startswith("https://r2.example/bucket1/clips/c1.mp4")
    dest = tmp_path / "dl.mp4"
    store.download_to("clips/c1.mp4", dest)
    assert dest.read_bytes() == b"clip-bytes"
    old = store.list_old("clips", cutoff_ts=4102444800)  # year 2100: all old
    assert old == ["clips/c1.mp4"]
    store.delete("clips/c1.mp4")
    assert fake.deleted == [("bucket1", "clips/c1.mp4")]
    assert not store.exists("clips/c1.mp4")


def test_r2_configured_requires_all_vars(monkeypatch, tmp_path):
    for var in ("R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY",
                "R2_ENDPOINT_URL", "R2_ACCOUNT_ID"):
        monkeypatch.delenv(var, raising=False)
    assert not storage_mod.r2_configured()
    assert isinstance(storage_mod.get_storage(tmp_path), LocalStorage)
    monkeypatch.setenv("R2_BUCKET", "b")
    monkeypatch.setenv("R2_ACCESS_KEY_ID", "ak")
    monkeypatch.setenv("R2_SECRET_ACCESS_KEY", "sk")
    assert not storage_mod.r2_configured()  # endpoint/account still missing
    monkeypatch.setenv("R2_ACCOUNT_ID", "acct")
    assert storage_mod.r2_configured()
