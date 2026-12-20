"""Atomic create / compare-and-swap for a bounded simulation document."""
import json
from contextlib import closing
from typing import Protocol

LIMIT = 128 * 1024


class Store(Protocol):
    def load(self, sid: str) -> dict | None: ...
    def put(self, item: dict, expected: int | None, now: int) -> bool: ...


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def attributes(item):
    data = {"sessionId": {"S": item["sessionId"]}, "revision": {"N": str(item["revision"])},
            "expiresAt": {"N": str(item["expiresAt"])}, "state": {"S": encode(item["state"])}}
    if len(encode(data).encode()) > LIMIT:  # conservative, includes JSON escaping
        raise ValueError("Session budget exceeded")
    return data


class SQLite:
    def __init__(self, path):
        import sqlite3
        self.connect = lambda: sqlite3.connect(path, timeout=5)
        with closing(self.connect()) as db:
            db.execute("CREATE TABLE IF NOT EXISTS sessions "
                       "(id TEXT PRIMARY KEY, rev INTEGER, expiry INTEGER, body TEXT)")

    def load(self, sid):
        with closing(self.connect()) as db:
            row = db.execute("SELECT body FROM sessions WHERE id=?", (sid,)).fetchone()
            return json.loads(row[0]) if row else None

    def put(self, item, expected, now):
        attributes(item)
        if item["expiresAt"] <= now:
            return False
        args = (item["revision"], item["expiresAt"], encode(item), item["sessionId"])
        with closing(self.connect()) as db, db:
            if expected is None:
                db.execute("DELETE FROM sessions WHERE expiry<=?", (now,))
                result = db.execute("INSERT OR IGNORE INTO sessions (rev,expiry,body,id) VALUES (?,?,?,?)", args)
            else:
                result = db.execute("UPDATE sessions SET rev=?,expiry=?,body=? WHERE id=? AND rev=? AND expiry>?",
                                    (*args, expected, now))
            return result.rowcount == 1


class DynamoDB:
    """Inject a low-level client. No SDK imports or client construction here."""
    def __init__(self, client, table):
        self.client, self.table = client, table

    def load(self, sid):
        row = self.client.get_item(TableName=self.table, Key={"sessionId": {"S": sid}},
                                   ConsistentRead=True).get("Item")
        if row:
            return {"sessionId": row["sessionId"]["S"], "revision": int(row["revision"]["N"]),
                    "expiresAt": int(row["expiresAt"]["N"]), "state": json.loads(row["state"]["S"])}

    def put(self, item, expected, now):
        if item["expiresAt"] <= now:
            return False
        args = dict(TableName=self.table, Item=attributes(item),
                    ConditionExpression="attribute_not_exists(sessionId)")
        if expected is not None:
            args.update(ConditionExpression="#rev = :rev AND expiresAt > :now",
                        ExpressionAttributeNames={"#rev": "revision"},
                        ExpressionAttributeValues={":rev": {"N": str(expected)}, ":now": {"N": str(now)}})
        try:
            self.client.put_item(**args)
            return True
        except self.client.exceptions.ConditionalCheckFailedException:
            return False
