"""
Find likely competitors from a description of your business, using the Google Places API (New).

SETUP
1. https://console.cloud.google.com/ -> enable "Places API (New)" (billing required) -> create an API key.
2. pip install requests python-dotenv
3. Put GOOGLE_PLACES_API_KEY=your_key (or GOOGLE_API_KEY) in .env next to this file, or in backend/.env.
4. Run:  python google_place.py          (self-check without API calls:  python google_place.py --check)
"""

import csv
import os
import re
import sys
from pathlib import Path

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / "backend" / ".env")  # does not override what is already set

API_KEY = (os.environ.get("GOOGLE_PLACES_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
URL = "https://places.googleapis.com/v1/places:searchText"
MAX_TERMS = 5  # one billed request per term

# Fields we want back (the field mask controls what you are billed for)
FIELDS = ",".join([
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.rating",
    "places.userRatingCount",
    "places.websiteUri",
    "places.nationalPhoneNumber",
    "places.googleMapsUri",
    "places.businessStatus",
])

# Words that say nothing about what is sold; the description is split wherever one appears.
FILLER = set("""a about all also am an and are around as at based be been best business by can city company create
deal deals do does firm for from get good has have help helps i in into is it its like located make makes making
manufacture manufactures me mostly my near of offer offers offering on or our own people product products provide
provides providing quality run running sell sells selling service services shop small specialise specialises
specialising specialize specializes specializing startup that the their them they this to top we well who with work
you your""".split())


class PlacesError(RuntimeError):
    pass


def derive_terms(description, location=""):
    """Turn keywords or a sentence into at most MAX_TERMS search phrases."""
    # shortcut: English filler-word splitting, no synonyms or intent; use an AI model if the terms come out poor
    skip = FILLER | set(re.findall(r"\w+", location.lower()))
    terms = []
    for clause in re.split(r"[,.;:!?\n/|()]+", description.lower()):
        phrase = []
        for word in re.findall(r"\w+(?:['&-]\w+)*", clause) + [""]:  # "" flushes the last phrase
            if word and word not in skip:
                phrase.append(word)
                continue
            term = " ".join(phrase[:4])
            if len(term) > 2 and term not in terms:
                terms.append(term)
            phrase = []
    return terms[:MAX_TERMS]


def split_location(text):
    """'orthopedic surgeon in belapur' -> ('orthopedic surgeon', 'belapur'). The place follows the last in/near/at/around."""
    # shortcut: "we specialise in knees" with no place reads "knees" as the place; the search line printed by main() shows it
    m = re.search(r".*\b(?:in|near|at|around)\s+(.+?)(?=[.;!?]|\s+(?:that|which|who|and|we)\b|$)", text, re.I | re.S)
    if not m:
        return text, ""
    return text[:m.start(1)] + text[m.end(1):], m.group(1).strip(" ,")


def search_places(term, location):
    """One Google Maps text search. Raises PlacesError on any API or network failure."""
    try:
        resp = requests.post(URL, timeout=30, headers={
            "Content-Type": "application/json",
            "X-Goog-Api-Key": API_KEY,
            "X-Goog-FieldMask": FIELDS,
        }, json={"textQuery": f"{term} in {location}", "regionCode": "IN", "languageCode": "en", "pageSize": 20})
        data = resp.json()
    except (requests.RequestException, ValueError) as exc:
        raise PlacesError(f"Google Places did not answer properly: {exc}") from exc
    if resp.status_code != 200:
        raise PlacesError(f"API error {resp.status_code}: {(data.get('error') or {}).get('message', resp.text[:200])}")
    return data.get("places", [])


def find_competitors(terms, location, own_firm_name="", top_n=10):
    """Search every term and rank places by how many terms found them, then by review count.
    Returns (rows, error_messages); raises PlacesError only when every search failed."""
    found, errors = {}, []
    for term in terms:
        try:
            places = search_places(term, location)
        except PlacesError as exc:
            errors.append(f"'{term}': {exc}")
            continue
        for p in places:
            name = p.get("displayName", {}).get("text", "")
            # Skip your own firm and permanently closed businesses
            if own_firm_name and own_firm_name.lower() in name.lower():
                continue
            if p.get("businessStatus") == "CLOSED_PERMANENTLY":
                continue
            row = found.setdefault(p.get("id") or f"{name}|{p.get('formattedAddress', '')}", {
                "name": name,
                "matched_terms": [],
                "rating": p.get("rating", ""),
                "reviews": p.get("userRatingCount", 0),
                "address": p.get("formattedAddress", ""),
                "phone": p.get("nationalPhoneNumber", ""),
                "website": p.get("websiteUri", ""),
                "maps_link": p.get("googleMapsUri", ""),
            })
            if term not in row["matched_terms"]:
                row["matched_terms"].append(term)
    if errors and len(errors) == len(terms):
        raise PlacesError(errors[0])
    rows = sorted(found.values(), key=lambda r: (len(r["matched_terms"]), r["reviews"]), reverse=True)[:top_n]
    return [{**r, "matched_terms": "; ".join(r["matched_terms"])} for r in rows], errors


def save_csv(rows, filename="competitors.csv"):
    try:
        with open(filename, "w", newline="", encoding="utf-8-sig") as f:
            writer = csv.DictWriter(f, fieldnames=rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)
    except OSError as exc:  # usually the file is open in Excel
        print(f"\nCould not save {filename}: {exc}")
        return
    print(f"\nSaved to {filename}")


def check():
    assert split_location("orthopedic surgeon in belapur") == ("orthopedic surgeon in ", "belapur")
    assert split_location("bakery in Baner, Pune that sells cakes")[1] == "Baner, Pune"
    assert split_location("orthopedic surgeon")[1] == ""
    assert derive_terms(*split_location("orthopedic surgeon in belapur")) == ["orthopedic surgeon"]
    assert derive_terms("We run a bakery in Baner that sells custom cakes and fresh bread.", "Baner, Pune") == ["bakery", "custom cakes", "fresh bread"]
    assert derive_terms("SEO, web design, seo") == ["seo", "web design"]
    assert derive_terms("we are the best company") == [] == derive_terms("  ")
    print("OK")


def main():
    if "--check" in sys.argv:
        return check()
    if not API_KEY:
        sys.exit("No API key: set GOOGLE_PLACES_API_KEY (or GOOGLE_API_KEY) in .env (see the top of this file).")

    text = input("What do you do, and where? (e.g. orthopedic surgeon in Belapur): ").strip()
    description, location = split_location(text)
    if text and not location:
        location = input("Which area? (e.g. Belapur): ").strip()
    if not location:
        sys.exit("Please enter what you do and the area.")
    terms = derive_terms(description, location)
    if not terms:
        sys.exit("Could not find anything to search for. Name what you do, e.g. 'orthopedic surgeon in Belapur'.")

    print(f"\nSearching for {', '.join(terms)} in {location}...")

    try:
        rows, errors = find_competitors(terms, location)
    except PlacesError as exc:
        sys.exit(str(exc))
    for message in errors:
        print(f"Warning, search skipped - {message}")
    if not rows:
        sys.exit("No results found. Try broader terms or a broader location.")

    print(f"\nTop {len(rows)} likely competitors near {location}\n")
    print("-" * 70)
    for i, r in enumerate(rows, 1):
        print(f"{i}. {r['name']}")
        print(f"   Matched: {r['matched_terms']}")
        print(f"   Rating : {r['rating']} ({r['reviews']} reviews)")
        print(f"   Address: {r['address']}")
        print(f"   Phone  : {r['phone']}")
        print(f"   Website: {r['website']}")
        print(f"   Maps   : {r['maps_link']}")
        print("-" * 70)

    save_csv(rows)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nCancelled.")
