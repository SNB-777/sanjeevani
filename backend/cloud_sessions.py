"""Optional Mumbai session runtime. Creation is a direct IAM invocation only."""
import os
import time
from functools import lru_cache

from . import api, shared
from .session_store import DynamoDB, encode

TABLE = "sanjeevani-sessions"
PUBLIC = (shared.BASE + "/read", shared.BASE + "/command")


@lru_cache
def store():
    import boto3
    import botocore
    from botocore.config import Config

    if (boto3.__version__, botocore.__version__) != ("1.45.5", "1.45.5"):
        raise RuntimeError("Unexpected SDK")
    client = boto3.client("dynamodb", region_name="ap-south-1",
                          config=Config(connect_timeout=2, read_timeout=3,
                                        retries={"total_max_attempts": 1}))
    return DynamoDB(client, TABLE)


def enabled():
    return (os.getenv("SANJEEVANI_TABLE") == TABLE and os.getenv("AWS_REGION") == "ap-south-1"
            and os.getenv("SANJEEVANI_AI") == "off")


def owner(preset):
    if not enabled():
        return 403, {"error": "Unavailable"}
    if preset == "expiry-probe":
        item, invites = shared.initial(api.DEMO, [])
        item["expiresAt"] = int(time.time()) + 5
        if store().put(item, None, int(time.time())):
            return 201, {"invites": invites}
        return shared.CONFLICT
    return shared.handle(store(), shared.BASE, encode({"preset": preset}).encode())


def public(path, body, auth):
    if not enabled() or path not in PUBLIC:
        return 404, {"error": "Unavailable"}
    return shared.handle(store(), path, body, auth)
