import os
from typing import Optional

_R2_CLIENT = None


def is_r2_enabled() -> bool:
    return bool(
        os.environ.get("R2_ACCOUNT_ID")
        and os.environ.get("R2_ACCESS_KEY_ID")
        and os.environ.get("R2_SECRET_ACCESS_KEY")
        and os.environ.get("R2_BUCKET")
    )


def _get_r2_client():
    global _R2_CLIENT
    if _R2_CLIENT is None:
        import boto3
        account_id = os.environ["R2_ACCOUNT_ID"].strip()
        _R2_CLIENT = boto3.client(
            "s3",
            endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
            aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"].strip(),
            aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"].strip(),
            region_name="auto",
        )
    return _R2_CLIENT


def upload_bytes_to_r2(key: str, data: bytes, content_type: str = "audio/mpeg") -> bool:
    if not is_r2_enabled():
        return False
    client = _get_r2_client()
    bucket = os.environ["R2_BUCKET"].strip()
    client.put_object(Bucket=bucket, Key=key, Body=data, ContentType=content_type)
    return True


def r2_object_exists(key: str) -> bool:
    if not is_r2_enabled():
        return False
    try:
        client = _get_r2_client()
        bucket = os.environ["R2_BUCKET"].strip()
        client.head_object(Bucket=bucket, Key=key)
        return True
    except Exception:
        return False


def get_r2_object_bytes(key: str) -> Optional[bytes]:
    if not is_r2_enabled():
        return None
    try:
        client = _get_r2_client()
        bucket = os.environ["R2_BUCKET"].strip()
        resp = client.get_object(Bucket=bucket, Key=key)
        return resp["Body"].read()
    except Exception:
        return None


def delete_r2_object(key: str) -> bool:
    if not is_r2_enabled():
        return False
    try:
        client = _get_r2_client()
        bucket = os.environ["R2_BUCKET"].strip()
        client.delete_object(Bucket=bucket, Key=key)
        return True
    except Exception:
        return False
