"""Compare only Storage identities, visibility, versions and metadata from two backups.

pg_restore emits PostgreSQL text COPY; parse data without executing SQL.
Never print row contents, object names or diagnostics.
"""
import json
import re

COLUMNS = {
    "buckets": ("id", "public"),
    "objects": ("id", "bucket_id", "name", "version", "metadata", "user_metadata"),
}
MAX_COPY = 64 * 1024 * 1024

def decode_field(value):
    if value == r"\N":
        return None
    escapes = {"b":"\b","f":"\f","n":"\n","r":"\r","t":"\t","v":"\v","\\":"\\"}
    def replace(match):
        token = match.group(1)
        if token not in escapes:
            raise ValueError("Unsupported COPY escape")
        return escapes[token]
    if (len(value) - len(value.rstrip("\\"))) % 2:
        raise ValueError("Incomplete COPY escape")
    return re.sub(r"\\(.)", replace, value)

def parse_copy(raw):
    if len(raw) > MAX_COPY:
        raise ValueError("Inventory too large")
    tables, active, indexes = {}, None, None
    for line in raw.decode("utf-8").split("\n"):
        if active is not None:
            if line == r"\.":
                active = None
                continue
            fields = line.split("\t")
            if len(fields) != len(indexes[0]):
                raise ValueError("Incomplete COPY row")
            row = {name: decode_field(fields[indexes[0].index(name)]) for name in COLUMNS[active]}
            if active == "buckets":
                if row["public"] not in ("t","f",None):
                    raise ValueError("Invalid bucket visibility")
                row["public"] = None if row["public"] is None else row["public"] == "t"
            else:
                for field in ("metadata","user_metadata"):
                    row[field] = json.loads(row[field]) if row[field] is not None else None
            tables[active].append(row)
            continue
        match = re.fullmatch(r"COPY storage\.(buckets|objects) \(([^)]+)\) FROM stdin;", line)
        if match:
            active = match[1]
            cols = [x.strip().strip('"') for x in match[2].split(",")]
            if active in tables or not set(COLUMNS[active]).issubset(cols) or len(cols) != len(set(cols)):
                raise ValueError("Invalid COPY columns")
            indexes = (cols,)
            tables[active] = []
        elif line.startswith("COPY "):
            raise ValueError("Unexpected COPY table")
    if active is not None or set(tables) != set(COLUMNS):
        raise ValueError("Storage tables missing or incomplete")
    return tables

def normalized(inventory):
    result = {}
    for table, columns in COLUMNS.items():
        rows = [{key: row.get(key) for key in columns} for row in inventory[table]]
        identities = [row["id"] for row in rows]
        if any(not isinstance(x,str) or not x for x in identities) or len(identities) != len(set(identities)):
            raise ValueError("Missing or duplicated identity")
        result[table] = sorted(rows, key=lambda r:r["id"])
    return result

def require_match(dump_inventory, storage_inventory):
    if normalized(dump_inventory) != normalized(storage_inventory):
        raise ValueError("Database and Storage inventories differ")
