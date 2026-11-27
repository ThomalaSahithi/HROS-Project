import re
ALIASES = {"js":"javascript", "ts":"typescript", "py":"python", "postgres":"postgresql", "postgres sql":"postgresql", "node js":"node.js", "reactjs":"react", "ms excel":"microsoft excel"}
def normalize_skill(value: str) -> str:
    key = re.sub(r"[^a-z0-9+#. ]+", " ", value.lower()).strip()
    key = re.sub(r"\s+", " ", key)
    return ALIASES.get(key, key)
