"""Reads a list of customers the way people have it: copied from Excel or Google Sheets, a CSV file, or typed one per line.

The columns may be in any order, with or without a first line of headings. Nothing is saved here (services/review_requests.py does that) and nothing leaves the server."""
import csv
import io
import re
from datetime import date
from typing import Any

from . import countries

MAX_ROWS = 500
EMAIL = re.compile(r"[^@\s,;<>\"()]+@[^@\s,;<>\"()]+\.[^@\s,;<>\"().]+")
_SHORTENED = re.compile(r"\d(?:[.,]\d+)?E\+?\d+", re.I)  # 9.82201E+09
_PHONE = re.compile(r"(?<![\d.])(?:\+|00)?\(?\d[\d\s().\-]{5,18}\d(?!\d)|\d[.,]\d+E\+?\d+", re.I)
_AMOUNT = re.compile(r"(?:rs\.?|inr|₹|\$)?\s*[\d,.]+\s*(?:/-)?", re.I)
_MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec"
_DATE = re.compile(rf"(?<!\d)(?:(?P<y1>\d{{4}})[-/.](?P<m1>\d{{1,2}})[-/.](?P<d1>\d{{1,2}})|(?P<a>\d{{1,2}})[-/.](?P<b>\d{{1,2}})[-/.](?P<y2>\d{{4}}|\d{{2}})"
                   rf"|(?P<d3>\d{{1,2}})(?:st|nd|rd|th)?[\s.-]*(?P<m3>{_MONTHS})[a-z]*\.?,?(?:[\s.-]*(?P<y3>\d{{4}}|\d{{2}}))?)(?!\d)|\b(?P<m4>{_MONTHS})[a-z]*\.?\s+(?P<d4>\d{{1,2}})(?:st|nd|rd|th)?,?\s+(?P<y4>\d{{4}})(?!\d)", re.I)
# What a column is called -> what it holds and how well it fits (the lowest is used). The first pattern that fits decides.
_COLUMN = [
    (r"birth|\bdob\b|anniver", None, 0), (r"e-?mail|ईमेल", "email", 0),
    (r"(?=.*return)(?=.*(?:date|\bon\b|day))", "date", 0), (r"(?=.*(?:deliver|complet|finish|hand ?over|clos|check ?out|\bend))(?=.*(?:date|\bon\b|day))", "date", 1), (r"(?=.*(?:visit|appoint))(?=.*(?:date|\bon\b))", "date", 2),
    (r"(?=.*(?:order|book|start|pick|issue|rent))(?=.*(?:date|\bon\b))", "date", 4), (r"\bdate\b|दिनांक|तारीख|तारिख", "date", 3),
    (r"(?:order|invoice|bill|serial|\bsr|\bs\b|gst|roll|token|\bid).*\b(?:no|id|number)\b|^(?:no|id|#)\.?$|amount|price|total|paid|balance|\brent$|advance|deposit|address|\bcity|\barea", None, 0),
    (r"whats", "phone", 0), (r"mobile|\bmob\b|\bcell|मोबा", "phone", 1), (r"phone|\bph\b|\btel|contact(?!.*(?:name|person))|number|फोन|संपर्क|नंबर", "phone", 2),
    (r"company|business|firm|shop|organi[sz]ation", "name", 3), (r"(?:product|item|service|project|design).*name", "note", 0),
    (r"(?=.*(?:name|person))(?=.*(?:customer|client|guest|patient|contact|full|person))", "name", 0), (r"name|नाव|नाम", "name", 1), (r"customer|client|party|guest|patient|ग्राहक", "name", 2),
    (r"item|product|service|outfit|dress|design|project|work|descri|detail|particular|purchase|order|remark|note", "note", 1)]


def number(raw: Any, country: str) -> tuple[str | None, str | None]:
    """(the number the way WhatsApp takes it: digits with the country code, what is wrong with it)."""
    text, why = str(raw or "").strip().lstrip("'’").strip(), None
    if _SHORTENED.fullmatch(text):
        return None, "Excel shortened this number: make the column wider and copy it again"
    parts = re.split(r"[/,;|]|\bor\b", re.sub(r"\.0+$", "", text))
    parts += [x for p in parts for x in p.split() if x != p.strip()]  # “Flat 12 9822011223”: the number stands on its own
    for part in parts:
        ok, bad = _one(part.strip(), country)
        if ok:
            return ok, None
        why = why or bad
    return None, why


def _one(part: str, country: str) -> tuple[str | None, str | None]:
    digits, home = re.sub(r"\D", "", part), countries.info(country)
    if len(digits) < 7:
        return None, "The number is too short" if len(digits) > 4 else None
    abroad = part.startswith(("+", "00"))
    if not abroad and home["dial"] and countries.phone_ok(part, country):
        code, n = country, countries.national(part, country)
    else:
        digits = digits[2:] if part.startswith("00") else digits
        code = countries.detect(phone=f"+{digits}")
        if code is None:
            if abroad and 8 <= len(digits) <= 15:
                return digits, None  # a country that is not listed: taken as it was written
            return None, f"The number has {len(countries.national(part, country))} digits instead of {' or '.join(str(x) for x in home['digits'])}" if home["digits"] else "Write the number with its country code, such as +971"
        n = countries.national(f"+{digits}", code)
    if code == "IN" and n[0] not in "6789":
        return None, "This is a landline: WhatsApp needs a mobile number"
    return countries.info(code)["dial"] + n, None


def shown(phone: str | None) -> str | None:
    """The number as people read it."""
    return countries.format_phone(f"+{phone}", countries.detect(phone=f"+{phone}")) if phone else None


def _day(text: str, today: date, month_first: bool) -> tuple[date | None, str]:
    """(the date in the text, the text without it). A day that cannot be an order, years ago or far ahead, is not taken."""
    m = _DATE.search(text)
    if not m:
        return None, text
    g, rest = m.groupdict(), f"{text[:m.start()]} {text[m.end():]}"
    if g["a"]:
        x, y, year = int(g["a"]), int(g["b"]), g["y2"]
        tries = [(y, x), (x, y)] if month_first else [(x, y), (y, x)]
    else:
        k = "1" if g["y1"] else "3" if g["d3"] else "4"
        year = g[f"y{k}"]
        tries = [(int(g[f"d{k}"]), int(g["m1"]) if k == "1" else _MONTHS.split("|").index(g[f"m{k}"].lower()) + 1)]
    years = [int(year) + (2000 if len(year) == 2 else 0)] if year else [today.year - 1, today.year, today.year + 1]
    for d, month in tries:
        found = []
        for y in years:
            try:
                found.append(date(y, month, d))
            except ValueError:
                pass
        if found:
            best = min(found, key=lambda x: abs((x - today).days))
            return (best if -5 * 366 < (best - today).days < 366 else None), rest
    return None, text


def _columns(table: list[list[str]]) -> dict[str, list[int]]:
    """Which column holds what, best first, from the first line of the list. Empty when that line is a customer already."""
    head = table[0]
    if any(EMAIL.search(c) or _DATE.search(c) or _PHONE.search(c) for c in head):
        return {}
    out: dict[str, list[tuple[int, int]]] = {}
    for i, c in enumerate(head):
        below = [r[i] for r in table[1:40] if i < len(r) and r[i]]
        dates = bool(below) and sum(bool(_DATE.search(x)) for x in below) * 2 > len(below)
        title = " ".join(c.lower().split()) + (" date" if dates else "")  # “Return” or “Pickup” with days under it
        kind, rank = next(((k, r) for pattern, k, r in _COLUMN if re.search(pattern, title)), (None, 0))
        if kind and (kind != "note" or not dates):
            out.setdefault(kind, []).append((rank, i))
    return {k: [i for _, i in sorted(v)] for k, v in out.items()} if out.keys() & {"phone", "email"} or len(out) > 1 else {}


def name(text: str) -> str | None:
    """A name the way it is written to a person: not “PRIYA KULKARNI”, not “1. priya kulkarni”."""
    t = " ".join(re.sub(r"^\s*\d{1,3}\s*[.)]\s*", "", text).strip(" \t,;:|/-–—(").split())[:160]
    if not any(ch.isalpha() for ch in t) or _AMOUNT.fullmatch(t):
        return None
    return t.title() if (t.isupper() or t.islower()) and (" " in t or len(t) > 4) else t


def _cells(text: str) -> list[list[str]]:
    lines = [x for x in text.splitlines() if x.strip()]
    sep = "\t" if "\t" in text else ";" if text.count(";") > text.count(",") and text.count(";") >= len(lines) else ","
    try:
        rows = list(csv.reader(io.StringIO("\n".join(text.splitlines())), delimiter=sep, quoting=csv.QUOTE_NONE if text.count('"') % 2 else csv.QUOTE_MINIMAL))
    except csv.Error:
        rows = [x.split(sep) for x in lines]
    return [[" ".join(c.split()) for c in r] for r in rows if any(c.strip() for c in r)]


def _person(cells: list[str], cols: dict[str, list[int]], country: str, today: date, month_first: bool) -> dict[str, Any] | None:
    of = {k: [cells[i] for i in v if i < len(cells) and cells[i]] for k, v in cols.items()}
    taken = {i for v in cols.values() for i in v}
    day = phone = email = why = None
    texts: list[str] = []
    if cols.get("date") and cols["date"][0] < len(cells):  # only the column that says it best: a booking day must not stand in for a return that has not happened
        day = _day(cells[cols["date"][0]], today, month_first)[0]
    for i, c in enumerate(cells):
        if i in cols.get("date", []):
            continue
        if not cols:
            found, c = _day(c, today, month_first)
            day = day or found
        if (m := EMAIL.search(c)) and (i in cols.get("email", [i])):
            email, c = email or m[0].lower(), c.replace(m[0], " ")
        if not cols.get("phone") and (m := _PHONE.search(c)):
            got, bad = number(m[0], country)
            phone, why, c = phone or got, why or bad, c.replace(m[0], " ")
        if (i not in taken or i in cols.get("phone", [])) and (t := name(c)):
            texts.append(t)
    for c in of.get("phone", []):
        if phone is None:
            phone, bad = number(c, country)
            why = why or bad
    who = name(of["name"][0]) if of.get("name") else texts[0] if texts else None
    note = of["note"][0][:200] if of.get("note") else texts[1][:200] if len(texts) > 1 and not cols else None
    if not (phone or email or who or why):
        return None  # a line of totals, or an empty one
    return {"name": who, "phone": phone, "shown": shown(phone), "email": email, "note": note, "served_on": day, "why": None if phone or email else why or "No WhatsApp number or email"}


def read(text: str, country: str, today: date) -> dict[str, Any]:
    """rows: the customers found, each with `why` when it cannot be used; twice: lines that repeat a person (the later day counts); more: lines beyond MAX_ROWS."""
    pairs = [(int(x), int(y)) for x, y in re.findall(r"(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](?:\d{4}|\d{2})(?!\d)", text)]
    month_first = not any(x > 12 for x, _ in pairs) and (country in ("US", "CA") or any(y > 12 for _, y in pairs))
    table = _cells(text)
    cols = _columns(table) if table else {}
    lines = table[1:] if cols else table
    rows: list[dict[str, Any]] = []
    seen: dict[str, dict[str, Any]] = {}
    twice = 0
    for cells in lines[:MAX_ROWS]:
        r = _person(cells, cols, country, today, month_first)
        if r is None:
            continue
        keys = [k for k in (r["phone"], r["email"]) if k]
        if same := next((seen[k] for k in keys if k in seen), None):
            twice += 1
            if r["served_on"] and (same["served_on"] is None or r["served_on"] > same["served_on"]):
                same.update(served_on=r["served_on"], note=r["note"] or same["note"])
            continue
        seen.update(dict.fromkeys(keys, r))
        rows.append(r)
    return {"rows": rows, "twice": twice, "more": max(0, len(lines) - MAX_ROWS)}
