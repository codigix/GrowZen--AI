"""from_google_ideas must pass the business's target areas to discover(), not []."""
from unittest.mock import MagicMock

from app.services import keyword_workspace as kw


def _business(**overrides):
    b = MagicMock()
    b.name = overrides.get("name", "Asha Dental")
    b.primary_category = overrides.get("primary_category", "Dentist")
    b.city = overrides.get("city", "Pune")
    b.area = overrides.get("area", "Hinjewadi")
    b.target_areas = overrides.get("target_areas", ["Hinjewadi", "PCMC"])
    b.services = overrides.get("services", [{"name": "root canal"}])
    b.lat = overrides.get("lat", 18.5)
    b.lon = overrides.get("lon", 73.8)
    b.id = overrides.get("id", 1)
    return b


def _fake_context(seeds):
    return {"seeds": seeds, "services": [], "areas": []}


def test_pune_targeting_passes_pune(monkeypatch):
    captured = {}

    def fake_discover(db, b, seeds, areas):
        captured["areas"] = areas
        return {"keywords": []}

    monkeypatch.setattr("app.services.keywords.discover", fake_discover)
    monkeypatch.setattr("app.services.keywords.context", lambda db, b: _fake_context(["dentist"]))
    monkeypatch.setattr("app.services.keyword_workspace.release_connection", lambda db: None)
    monkeypatch.setattr("app.services.categories.usable_area", lambda name: True)

    b = _business(target_areas=[], area=None, city="Pune")
    kw.from_google_ideas(MagicMock(), b)
    assert "Pune" in captured["areas"]


def test_pune_and_pcmc_passes_both(monkeypatch):
    captured = {}

    def fake_discover(db, b, seeds, areas):
        captured["areas"] = areas
        return {"keywords": []}

    monkeypatch.setattr("app.services.keywords.discover", fake_discover)
    monkeypatch.setattr("app.services.keywords.context", lambda db, b: _fake_context(["dentist"]))
    monkeypatch.setattr("app.services.keyword_workspace.release_connection", lambda db: None)
    monkeypatch.setattr("app.services.categories.usable_area", lambda name: True)

    b = _business(target_areas=["Hinjewadi", "PCMC"], city="Pune")
    kw.from_google_ideas(MagicMock(), b)
    areas = captured["areas"]
    assert "Hinjewadi" in areas and "PCMC" in areas and "Pune" in areas


def test_different_locations_not_mixed(monkeypatch):
    captured_a, captured_b = {}, {}

    call_count = [0]

    def fake_discover(db, b, seeds, areas):
        if call_count[0] == 0:
            captured_a["areas"] = areas
        else:
            captured_b["areas"] = areas
        call_count[0] += 1
        return {"keywords": []}

    monkeypatch.setattr("app.services.keywords.discover", fake_discover)
    monkeypatch.setattr("app.services.keywords.context", lambda db, b: _fake_context(["dentist"]))
    monkeypatch.setattr("app.services.keyword_workspace.release_connection", lambda db: None)
    monkeypatch.setattr("app.services.categories.usable_area", lambda name: True)

    b1 = _business(target_areas=["Hinjewadi"], city="Pune", area="Hinjewadi")
    kw.from_google_ideas(MagicMock(), b1)

    b2 = _business(target_areas=["Andheri"], city="Mumbai", area="Andheri")
    kw.from_google_ideas(MagicMock(), b2)

    assert "Pune" in captured_a["areas"] and "Mumbai" not in captured_a["areas"]
    assert "Mumbai" in captured_b["areas"] and "Pune" not in captured_b["areas"]


def test_missing_location_produces_empty_areas(monkeypatch):
    captured = {}

    def fake_discover(db, b, seeds, areas):
        captured["areas"] = areas
        return {"keywords": []}

    monkeypatch.setattr("app.services.keywords.discover", fake_discover)
    monkeypatch.setattr("app.services.keywords.context", lambda db, b: _fake_context(["dentist"]))
    monkeypatch.setattr("app.services.keyword_workspace.release_connection", lambda db: None)
    monkeypatch.setattr("app.services.categories.usable_area", lambda name: True)

    b = _business(target_areas=[], area=None, city=None)
    kw.from_google_ideas(MagicMock(), b)
    assert captured["areas"] == []


def test_existing_functionality_returns_keywords(monkeypatch):
    def fake_discover(db, b, seeds, areas):
        return {"keywords": [
            {"keyword": "dentist in pune", "volume": 1000, "difficulty": 30, "cpc": 1.5},
            {"keyword": "best dentist pune", "volume": 500},
        ]}

    monkeypatch.setattr("app.services.keywords.discover", fake_discover)
    monkeypatch.setattr("app.services.keywords.context", lambda db, b: _fake_context(["dentist"]))
    monkeypatch.setattr("app.services.keyword_workspace.release_connection", lambda db: None)
    monkeypatch.setattr("app.services.categories.usable_area", lambda name: True)

    b = _business()
    items, err = kw.from_google_ideas(MagicMock(), b)
    assert err is None
    assert len(items) == 2
    assert items[0]["keyword"] == "dentist in pune"
    assert items[0]["kind"] == "google_ideas"
    assert items[0]["volume"] == 1000
